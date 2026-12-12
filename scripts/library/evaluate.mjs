// Run the 200-question test set through the same answer path the app uses,
// and score it against the plan's pass marks. Also the week-one Firestore
// measurement: Query Explain (reads per vector search) on 100 questions.
//   OUT=out/library GEMINI_API_KEY=... [GROQ_API_KEY=...] FIREBASE_SA=... node scripts/library/evaluate.mjs
// Env: ONLY=in|out|all (default all), N (questions, for a short run), RERANK=0 to switch rerank off
import { readFileSync, writeFileSync, existsSync, appendFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { call, fsValue, fromFs, docId } from './gcp.mjs';
import { deserialize } from '../../agent-functions/core/bm25.js';
import { answer } from '../../agent-functions/core/agent.js';
import { gemini, groq, ask, embedQuery, Busy } from '../../agent-functions/core/llm.js';
import { supportPrompt, readJson } from '../../agent-functions/core/prompts.js';

const OUT = process.env.OUT || 'out/library';
const KEY = process.env.GEMINI_API_KEY;
if (!KEY) throw new Error('GEMINI_API_KEY is not set.');
const order = [[gemini, KEY], [groq, process.env.GROQ_API_KEY]];
// Free keys are rate-limited: when every model is busy, wait and try again
// (up to about 20 minutes) rather than count the question as failed.
async function patient(fn) {
  for (let t = 0; ; t += 1) {
    try { return await fn(); } catch (e) {
      if (!(e instanceof Busy) || t >= 9) throw e;
      await new Promise((r) => setTimeout(r, Math.min(15000 * 2 ** t, 300000)));
    }
  }
}
const llm = (prompt) => patient(() => ask(order, prompt, { json: true }));

const lib = JSON.parse(readFileSync(`${OUT}/papers.json`, 'utf8'));
const papers = Object.fromEntries(lib.papers.map((p) => [p.id, p]));
const index = existsSync(`${OUT}/bm25.json.gz`) ? deserialize(JSON.parse(gunzipSync(readFileSync(`${OUT}/bm25.json.gz`)).toString('utf8'))) : null;
// TESTSET picks another question file (the owner's thesis check); RESULT names the output.
const set = JSON.parse(readFileSync(process.env.TESTSET || 'agent/testset/child-core-v1.json', 'utf8'));
const RESULT = process.env.RESULT || 'evaluation';
const answers = []; // full answers, kept for the owner's private comparison; never printed
let qs = set.questions;
if (process.env.ONLY === 'in') qs = qs.filter((q) => q.pass_marks);
if (process.env.ONLY === 'out') qs = qs.filter((q) => !q.pass_marks);
if (Number(process.env.N)) qs = qs.slice(0, Number(process.env.N));

const explained = { questions: 0, readsTotal: 0, readsMax: 0 };
async function vectorSearch(vector, k, explain) {
  const body = {
    structuredQuery: {
      from: [{ collectionId: 'passages' }],
      findNearest: { vectorField: { fieldPath: 'embedding' }, queryVector: fsValue({ vector }), distanceMeasure: 'DOT_PRODUCT', limit: k, distanceResultField: 'similarity' },
    },
    ...(explain ? { explainOptions: { analyze: true } } : {}),
  };
  const r = await call('POST', '/documents:runQuery', body);
  if (!r.ok) throw new Error(`vector search ${r.status} ${r.msg}`);
  const rows = Array.isArray(r.j) ? r.j : [];
  if (explain) {
    const stats = rows.find((x) => x.explainMetrics)?.explainMetrics?.executionStats;
    const reads = Number(stats?.readOperations || 0);
    explained.questions += 1; explained.readsTotal += reads; explained.readsMax = Math.max(explained.readsMax, reads);
  }
  return rows.filter((x) => x.document).map((x) => {
    const f = Object.fromEntries(Object.entries(x.document.fields).map(([k2, v]) => [k2, fromFs(v)]));
    return { id: f.pid, paperId: f.paperId, section: f.section, text: f.text, translate: f.translate !== false, similarity: f.similarity };
  });
}

async function getPassages(ids) {
  const m = new Map();
  const names = ids.map((id) => `projects/${process.env.FIREBASE_PROJECT || 'easy-medical-research'}/databases/(default)/documents/passages/${docId(id)}`);
  const r = await call('POST', '/documents:batchGet', { documents: names, mask: { fieldPaths: ['pid', 'paperId', 'section', 'text', 'translate'] } });
  for (const row of Array.isArray(r.j) ? r.j : []) {
    if (!row.found) continue;
    const f = Object.fromEntries(Object.entries(row.found.fields).map(([k, v]) => [k, fromFs(v)]));
    m.set(f.pid, { id: f.pid, paperId: f.paperId, section: f.section, text: f.text, translate: f.translate !== false });
  }
  return m;
}

// Wait for the vector index Firestore builds after loading (up to 40 minutes).
{
  const IX = `https://firestore.googleapis.com/v1/projects/${process.env.FIREBASE_PROJECT || 'easy-medical-research'}/databases/(default)/collectionGroups/passages/indexes`;
  for (let t = 0; t < 80; t += 1) {
    const r = await call('GET', IX);
    const vec = (r.j.indexes || []).filter((x) => x.fields?.some((f) => f.vectorConfig));
    if (vec.length && vec.every((x) => x.state === 'READY')) break;
    console.log(`vector index: ${vec.map((x) => x.state).join(', ') || 'none yet'}; waiting`);
    await new Promise((res) => setTimeout(res, 30000));
  }
}

const results = [];
const claimsPath = `${OUT}/${RESULT === 'evaluation' ? 'claims' : `${RESULT}-claims`}.jsonl`;
writeFileSync(claimsPath, '');
let i = 0;
for (const q of qs) {
  i += 1;
  let v;
  try { v = await patient(() => embedQuery(KEY, q.question)); } catch (e) { results.push({ id: q.id, error: String(e.message || e) }); continue; }
  const deps = { index, papers, getPassages, llm, vectorSearch: (_, k) => vectorSearch(v, k, explained.questions < 100) };
  let out;
  try { out = await answer(q.question, deps, { rerank: process.env.RERANK !== '0', minSimilarity: 0.45 }); } catch (e) { results.push({ id: q.id, error: String(e.message || e) }); continue; }
  const sentences = out.sentences || [];
  // Does each shown sentence follow from its quoted passage? A second model call judges.
  let supported = 0;
  for (const s of sentences) {
    const p = out.passages?.find((x) => x.id === s.quote?.passageId);
    if (!p) continue;
    let yes = false;
    try { const j = readJson((await llm(supportPrompt(s.text, p.text))).text); yes = String(j?.supports || '').toLowerCase() === 'yes'; } catch { /* counted as not supported */ }
    if (yes) supported += 1;
    // kept for the second reader (Claude); never printed to the public log
    appendFileSync(claimsPath, `${JSON.stringify({ q: q.id, sentence: s.text, quote: s.quote?.text || '', passage: p.text, gemini: yes })}\n`);
  }
  const realRefs = (out.references || []).filter((r) => papers[r.paperId]).length;
  answers.push({
    id: q.id, question: q.question, noEvidence: Boolean(out.noEvidence || !sentences.length), bestSim: out.found?.bestSim ?? null,
    sentences: sentences.map((s) => ({ text: s.text, quote: s.quote?.text || '', paperId: out.passages?.find((x) => x.id === s.quote?.passageId)?.paperId || null })),
    references: (out.references || []).map((r) => ({ paperId: r.paperId, real: Boolean(papers[r.paperId]), title: papers[r.paperId]?.title || r.title || '', doi: papers[r.paperId]?.doi || r.doi || '', year: papers[r.paperId]?.year || null })),
    dropped: (out.dropped || []).length,
  });
  results.push({
    id: q.id, inTopic: q.pass_marks, noEvidence: Boolean(out.noEvidence || !sentences.length),
    sentences: sentences.length, supported, dropped: (out.dropped || []).length,
    references: (out.references || []).length, realRefs, bestSim: out.found?.bestSim ?? null,
  });
  if (i % 10 === 0) console.log(`${i}/${qs.length}`);
}

const ins = results.filter((r) => r.inTopic && !r.error);
const outs = results.filter((r) => r.inTopic === false && !r.error);
const sum = (a, f) => a.reduce((s, r) => s + f(r), 0);
const refs = sum(ins, (r) => r.references);
const sents = sum(ins, (r) => r.sentences);
const score = {
  library: lib.library,
  questions: results.length,
  errors: results.filter((r) => r.error).length,
  inTopic: {
    asked: ins.length,
    answered: ins.filter((r) => !r.noEvidence).length,
    realCitations: refs ? sum(ins, (r) => r.realRefs) / refs : null,
    supporting: sents ? sum(ins, (r) => r.supported) / sents : null,
    inventedReferences: refs - sum(ins, (r) => r.realRefs),
    sentencesDroppedByQuoteCheck: sum(ins, (r) => r.dropped),
  },
  outOfTopic: {
    asked: outs.length,
    answeredWithoutEvidence: outs.length ? outs.filter((r) => !r.noEvidence).length / outs.length : null,
  },
  firestore: { ...explained, readsAverage: explained.questions ? explained.readsTotal / explained.questions : null, branchBTrigger: 1000 },
  marks: set.pass_marks,
};
score.pass = {
  realCitations: score.inTopic.realCitations !== null && score.inTopic.realCitations >= set.pass_marks.in_topic.real_citations_min,
  supporting: score.inTopic.supporting !== null && score.inTopic.supporting >= set.pass_marks.in_topic.supporting_min,
  noInventedReferences: score.inTopic.inventedReferences <= set.pass_marks.in_topic.invented_references_max,
  outOfTopicHonesty: score.outOfTopic.answeredWithoutEvidence === null ? null : score.outOfTopic.answeredWithoutEvidence <= set.pass_marks.out_of_topic.answered_without_evidence_max,
  firestoreUnderTrigger: explained.questions ? explained.readsMax <= 1000 : null,
  fewErrors: score.errors <= Math.ceil(0.05 * results.length),
};
// Firestore reads only decide Branch B (a search service); they are not a quality mark.
score.passed = Object.entries(score.pass).every(([k, x]) => k === 'firestoreUnderTrigger' || x !== false);
writeFileSync(`${OUT}/${RESULT}.json`, JSON.stringify({ score, results }, null, 1));
writeFileSync(`${OUT}/${RESULT}-answers.json`, JSON.stringify(answers));
console.log(JSON.stringify(score, null, 1));
