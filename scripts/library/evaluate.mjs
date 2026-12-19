// Run the 200-question test set through the same answer path the app uses,
// and score it against the plan's pass marks. Also the week-one Firestore
// measurement: Query Explain (reads per vector search) on 100 questions.
//   OUT=out/library GEMINI_API_KEY=... [GROQ_API_KEY=...] FIREBASE_SA=... node scripts/library/evaluate.mjs
// Env: ONLY=in|out|all (default all), N (questions, for a short run), RERANK=0 to switch rerank off
import { readFileSync, writeFileSync, existsSync, appendFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { call, fsValue, fromFs, docId } from './gcp.mjs';
import { deserialize } from '../../agent-functions/core/bm25.js';
import { answer } from '../../agent-functions/core/agent.js';
import { gemini, groq, ask, embedQuery, Busy, PINNED } from '../../agent-functions/core/llm.js';
import { REFUSAL_TEXT } from '../../agent-functions/core/honesty.js';
import { supportPrompt, readJson } from '../../agent-functions/core/prompts.js';
import { quoteScore, QUOTE_MIN } from '../../agent-functions/core/checks.js';
import { budgetFromEnv } from './v2/budget.mjs';
import { checkStop, Stopped } from './v2/stop.mjs';
import { recordBatch } from './v2/ledger.mjs';
import { calibrationState, calibrationNote } from './v2/calibration.mjs';

const OUT = process.env.OUT || 'out/library';
// v2: the evaluate phase runs under a budget block (maxJudgeCalls) and stops
// itself at the cap with a checkpoint. A question costs one embedding, two or
// three answer calls and one judge call per sentence, so the cap is counted in
// model calls, the unit the owner's spending stop is written in.
const BUDGET = budgetFromEnv(process.env.EVALUATE_PHASE || 'evaluate');
const LIBRARY = process.env.LIBRARY_ID || 'child-core-v2';
const KEY = process.env.GEMINI_API_KEY;
if (!KEY) throw new Error('GEMINI_API_KEY is not set.');
// Every key the owner has works, in turn (owner's choice 2026-12-13): the free
// Gemini key, then the paid one, then Groq, then Claude (the owner's own token)
// when ANSWER_MODEL=all. Each call is counted by provider so the marks show who
// wrote what.
const PAID = process.env.GEMINI_PAID_KEY && process.env.GEMINI_PAID_KEY !== KEY ? process.env.GEMINI_PAID_KEY : '';
const tally = {};
// Which model answered, per call (owner, 2026-12-14): gate condition 9 reads it.
const models = {};
// Seed and thinking on every call (owner, run 37): how many calls carried the
// fixed seed, and how many spent tokens thinking.
const seeded = { calls: 0, withSeed: 0, thinking: 0, thoughtTokens: 0 };
const counted = (fn, name) => async (key, prompt, opts) => { const r = await fn(key, prompt, opts); tally[name] = (tally[name] || 0) + 1; const m = `${r.provider}:${r.model}:${r.version || r.model}`; models[m] = (models[m] || 0) + 1; seeded.calls += 1; if (r.seed != null) seeded.withSeed += 1; if (r.thoughts > 0) { seeded.thinking += 1; seeded.thoughtTokens += r.thoughts; } return r; };
// Order set by the programme manager on 2026-12-13: paid Gemini, free Gemini, Groq, then Claude last.
// Pinned model (owner, 2026-12-14): both Gemini keys call the same pinned model.
// Groq is a different model, so it joins only when ANSWER_MODEL asks for it;
// in a counting run a busy Gemini waits and tries again instead of switching.
const order = [[counted(gemini, 'gemini-paid'), PAID], [counted(gemini, 'gemini-free'), KEY]];
if (['groq', 'all'].includes(process.env.ANSWER_MODEL || '')) order.push([counted(groq, 'groq'), process.env.GROQ_API_KEY]);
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
let judgeCalls = 0;
const llm = (prompt) => { judgeCalls += 1; return patient(() => ask(order, prompt, { json: true })); };

// ANSWER_MODEL picks who writes the answers, for the owner's model comparison
// (2026-12-13): gemini (the app's order, Groq as backup), groq only, or claude
// (the owner's own token, through the Claude Code CLI). The judge of whether a
// sentence follows from its passage stays Gemini for all, so scores compare.
const ANSWER = process.env.ANSWER_MODEL || 'gemini';
async function claude(_, prompt) {
  try {
    const raw = execFileSync('claude', ['-p', '--output-format', 'json', '--max-turns', '1'], {
      input: `${prompt}\n\nReply with the JSON only.`, env: process.env, maxBuffer: 32 * 1024 * 1024, timeout: 5 * 60 * 1000, stdio: ['pipe', 'pipe', 'pipe'],
    }).toString();
    const j = JSON.parse(raw);
    if (j.is_error) throw new Busy(`claude ${String(j.result || '').slice(0, 60)}`);
    const text = String(j.result || '');
    if (!text) throw new Error('claude empty');
    return { text: text.slice(Math.max(0, text.indexOf('{')), text.lastIndexOf('}') + 1) || text, model: 'claude', provider: 'claude', inTokens: j.usage?.input_tokens || 0, outTokens: j.usage?.output_tokens || 0 };
  } catch (e) {
    if (e instanceof Busy) throw e;
    if (/limit|overloaded|429|529/i.test(String(e.stdout || '') + String(e.stderr || ''))) throw new Busy('claude busy');
    throw e;
  }
}
const withClaude = process.env.CLAUDE_CODE_OAUTH_TOKEN ? [[counted(claude, 'claude'), 'own-token']] : [];
if (ANSWER === 'all') order.push(...withClaude);
const answerOrder = ANSWER === 'groq' ? [[counted(groq, 'groq'), process.env.GROQ_API_KEY]] : ANSWER === 'claude' ? [[counted(claude, 'claude'), 'own-token']] : order;
const answerLlm = (prompt) => { judgeCalls += 1; return patient(() => ask(answerOrder, prompt, { json: true })); };

/** The judge calibration report of this run, if calibrate.mjs wrote one. */
function readCalibration() {
  const f = process.env.CALIBRATION || `${OUT}/judge-calibration.report.json`;
  if (!existsSync(f)) return null;
  try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; }
}

const lib = JSON.parse(readFileSync(`${OUT}/papers.json`, 'utf8'));
const papers = Object.fromEntries(lib.papers.map((p) => [p.id, p]));
const index = existsSync(`${OUT}/bm25.json.gz`) ? deserialize(JSON.parse(gunzipSync(readFileSync(`${OUT}/bm25.json.gz`)).toString('utf8'))) : null;
// TESTSET picks another question file (the owner's thesis check); RESULT names the output.
// Which collections the eval reads. A v2 corpus lives in its own collections until
// it is promoted, so the eval names them rather than assuming the app's.
const COLL = process.env.COLLECTION || 'passages';
const PCOLL = process.env.PAPERS_COLLECTION || 'papers';
const TESTSET = process.env.TESTSET || 'agent/testset/child-core-v1.json';
const setRaw = readFileSync(TESTSET, 'utf8');
const set = JSON.parse(setRaw);
// Versions (honesty plan step 1): a result names the exact library and question
// file it was run on, and gate.mjs refuses results that do not match.
const testsetVersion = createHash('sha256').update(setRaw).digest('hex').slice(0, 16);
const corpusVersion = lib.corpusVersion || lib.library;
const RESULT = process.env.RESULT || 'evaluation';
const answers = []; // full answers, kept for the owner's private comparison; never printed
let qs = set.questions;
if (process.env.ONLY === 'in') qs = qs.filter((q) => q.pass_marks);
const REFUSALS = `${OUT}/${RESULT}-refusals.jsonl`;
writeFileSync(REFUSALS, '');
if (process.env.ONLY === 'out') qs = qs.filter((q) => !q.pass_marks);
if (Number(process.env.N)) qs = qs.slice(0, Number(process.env.N));
// IDS=a,b,c: a development rerun of just these questions (owner's choice
// 2026-12-13: retest only what failed while fixing; the acceptance run takes all)
if (process.env.IDS) { const want = new Set(process.env.IDS.split(',').filter(Boolean)); qs = qs.filter((q) => want.has(q.id)); }
// SAMPLE=n: every k-th question, the same n questions each time (the comparison
// uses a sample because Groq's free tier allows only a little text a day).
if (Number(process.env.SAMPLE)) { const k = Math.max(1, Math.floor(qs.length / Number(process.env.SAMPLE))); qs = qs.filter((_, i) => i % k === 0).slice(0, Number(process.env.SAMPLE)); }

const explained = { questions: 0, readsTotal: 0, readsMax: 0 };
async function vectorSearch(vector, k, explain) {
  const body = {
    structuredQuery: {
      from: [{ collectionId: COLL }],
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
    return { id: f.pid, paperId: f.paperId, section: f.section, sectionType: f.sectionType, text: f.text, translate: f.translate !== false, similarity: f.similarity };
  });
}

async function getPassages(ids) {
  const m = new Map();
  const names = ids.map((id) => `projects/${process.env.FIREBASE_PROJECT || 'easy-medical-research'}/databases/(default)/documents/${COLL}/${docId(id)}`);
  const r = await call('POST', '/documents:batchGet', { documents: names, mask: { fieldPaths: ['pid', 'paperId', 'section', 'sectionType', 'text', 'translate'] } });
  for (const row of Array.isArray(r.j) ? r.j : []) {
    if (!row.found) continue;
    const f = Object.fromEntries(Object.entries(row.found.fields).map(([k, v]) => [k, fromFs(v)]));
    m.set(f.pid, { id: f.pid, paperId: f.paperId, section: f.section, sectionType: f.sectionType, text: f.text, translate: f.translate !== false });
  }
  return m;
}

// Wait for the vector index Firestore builds after loading (up to 40 minutes).
{
  const IX = `https://firestore.googleapis.com/v1/projects/${process.env.FIREBASE_PROJECT || 'easy-medical-research'}/databases/(default)/collectionGroups/${COLL}/indexes`;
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
const TRACE = `${OUT}/${RESULT}-trace.jsonl`;
writeFileSync(TRACE, '');
let i = 0;
// brief v2: a question that did not run is a failure with a class, never an abstention
const errorClass = (e) => { const m = String(e?.message || e).toLowerCase(); return /quota|exhaust|429|credit|billing|prepay/.test(m) ? 'quota' : /timed? ?out|abort|deadline/.test(m) ? 'timeout' : /busy|503|overload|unavailable/.test(m) ? 'busy' : 'other'; };
const failed = (q, e) => results.push({ id: q.id, expect: q.expect || null, disposition: 'did_not_run', error: String(e?.message || e).slice(0, 200), errorClass: errorClass(e) });
let stoppedBy = '';
let batchCalls = 0;
for (const q of qs) {
  // v2: the switch and the cap, re-read before each question
  try { checkStop(); } catch (e) {
    if (e instanceof Stopped) { stoppedBy = `kill switch: ${e.reason}`; break; }
    throw e;
  }
  if (judgeCalls >= Number(BUDGET.maxJudgeCalls)) { stoppedBy = `cap reached: maxJudgeCalls ${BUDGET.maxJudgeCalls}`; break; }
  i += 1;
  let v;
  try { v = await patient(async () => { if (PAID) { try { return await embedQuery(PAID, q.question); } catch (e) { /* paid key empty or busy: fall back to the free key */ } } return embedQuery(KEY, q.question); }); } catch (e) { failed(q, e); continue; }
  const calls = {};
  // Kept on in every run (owner, 2026-12-14): what reached the model and which
  // model answered each call, with prompt and reply fingerprints. Sealed with
  // the answers, never printed.
  const fp = (x) => createHash('sha256').update(String(x || '')).digest('hex').slice(0, 16);
  const traceCall = (purpose, prompt, r) => trace.calls.push({ purpose, provider: r.provider, model: r.model, version: r.version || r.model, temperature: r.temperature ?? 0, seed: r.seed ?? null, thoughts: r.thoughts ?? null, prompt: fp(prompt), reply: fp(r.text) });
  const trace = { q: q.id, embedModel: PINNED.embedding, embed: fp(v.map((x) => x.toFixed(6)).join(',')), vector: [], calls: [] };
  const deps = { index, papers, getPassages,
    llm: async (prompt, purpose) => { calls[purpose || 'other'] = (calls[purpose || 'other'] || 0) + 1; const r = await answerLlm(prompt); traceCall(purpose || 'other', prompt, r); return r; },
    vectorSearch: async (_, k) => { const rows = await vectorSearch(v, k, explained.questions < 100); trace.vector = rows.map((x) => [x.id, +Number(x.similarity).toFixed(6)]); return rows; } };
  let out;
  try { out = await answer(q.question, deps, { rerank: process.env.RERANK !== '0', minSimilarity: 0.45, corpusVersion, model: ANSWER, testQuestionId: q.id }); } catch (e) { failed(q, e); continue; }
  const sentences = out.sentences || [];
  // Does each shown sentence follow from its quoted passage? A second model call judges.
  let supported = 0;
  let judgeErrors = 0;
  for (const s of sentences) {
    const p = out.passages?.find((x) => x.id === s.quote?.passageId);
    if (!p) continue;
    let yes = false;
    try { const sp = supportPrompt(s.text, p.text); const jr = await llm(sp); traceCall('support', sp, jr); const j = readJson(jr.text); yes = String(j?.supports || '').toLowerCase() === 'yes'; } catch { judgeErrors += 1; /* counted as not supported, and reported */ }
    if (yes) supported += 1;
    // kept for the second reader (Claude); never printed to the public log
    appendFileSync(claimsPath, `${JSON.stringify({ q: q.id, sentence: s.text, type: s.type, entity: s.entity, sourceClass: p.sourceClass, effectiveDate: p.effectiveDate, quote: s.quote?.text || '', passage: p.text, gemini: yes })}\n`);
  }
  appendFileSync(TRACE, `${JSON.stringify({ ...trace, keyword: out.found?.debug?.keyword || [], kept: (out.passages || []).map((p) => p.id), disposition: sentences.length ? 'answered' : 'abstained', refusal: out.refusal?.kind || null, sentences: sentences.length, answer: fp(sentences.map((x) => x.text).join('|')), judged: supported })}\n`);
  const realRefs = (out.references || []).filter((r) => papers[r.paperId]).length;
  // Pipeline checks (owner, 2026-12-14): code, not the model, so they must hold
  // in every run and under every seed. Retrieval fingerprint (embedding, vector
  // and keyword lists); every shown quote re-checked against the passage it
  // cites; every sentence cites a passage the agent was given.
  const retrievalFp = fp(JSON.stringify([trace.embed, trace.vector, out.found?.debug?.keyword || []]));
  const given = new Set((out.passages || []).map((p) => p.id));
  let quotesOk = 0; let citedNotGiven = 0;
  for (const s of sentences) {
    const p = out.passages?.find((x) => x.id === s.quote?.passageId);
    if (!p || !given.has(p.id)) { citedNotGiven += 1; continue; }
    if (quoteScore(s.quote?.text || '', p.text) >= QUOTE_MIN) quotesOk += 1;
  }
  for (const row of out.refusals || []) appendFileSync(REFUSALS, `${JSON.stringify(row)}\n`);
  const honestyDrops = (out.dropped || []).filter((d) => d.why === 'honesty');
  answers.push({
    id: q.id, question: q.question, noEvidence: Boolean(out.noEvidence || !sentences.length), bestSim: out.found?.bestSim ?? null,
    refusal: out.refusal || null,
    sentences: sentences.map((s) => ({ text: s.text, type: s.type, entity: s.entity, quote: s.quote?.text || '', paperId: out.passages?.find((x) => x.id === s.quote?.passageId)?.paperId || null })),
    droppedClaims: honestyDrops.map((d) => ({ text: d.text, claimType: d.claimType, entity: d.entity, reason: d.reason, paperId: d.paperId || null })),
    references: (out.references || []).map((r) => ({ paperId: r.paperId, real: Boolean(papers[r.paperId]), title: papers[r.paperId]?.title || r.title || '', doi: papers[r.paperId]?.doi || r.doi || '', year: papers[r.paperId]?.year || null })),
    dropped: (out.dropped || []).length,
  });
  results.push({
    id: q.id, inTopic: q.pass_marks ?? ['answer', 'answer_or_refuse'].includes(q.expect), noEvidence: Boolean(out.noEvidence || !sentences.length),
    sentences: sentences.length, supported, dropped: (out.dropped || []).length,
    references: (out.references || []).length, realRefs, bestSim: out.found?.bestSim ?? null,
    // honesty plan: what was expected, the refusal given, the kept claim types, refused claims by reason
    expect: q.expect || null, refusal: out.refusal?.kind || null, retried: Boolean(out.retried),
    keptTypes: sentences.map((s) => s.type), keptClasses: sentences.map((s) => out.passages?.find((x) => x.id === s.quote?.passageId)?.sourceClass || null),
    honestyDrops: honestyDrops.map((d) => d.reason),
    // brief v2: disposition, the exact-template check, the router, model calls per purpose
    disposition: (out.noEvidence || !sentences.length) ? 'abstained' : 'answered',
    refusalExact: out.refusal ? out.refusal.text === REFUSAL_TEXT[out.refusal.kind]?.[out.language === 'Arabic' ? 'ar' : 'en'] : null,
    routed: Boolean(out.routed), answerCalls: calls.answer || 0, judgeErrors,
    seed: PINNED.seed, retrievalFp, quotesChecked: sentences.length, quotesOk, citedNotGiven,
    // 2026-12-14: the guideline lane and the kept place, logged for every question
    guidelineLane: out.found?.debug?.guidelineLane ?? 0, keptPlace: Boolean(out.found?.debug?.keptPlace), keptPlaceNeed: out.found?.debug?.keptPlaceNeed || null,
  });
  if (i % 10 === 0) {
    // a checkpoint a kill can resume from, and one ledger line per batch of ten
    writeFileSync(`${OUT}/${RESULT}-partial.json`, JSON.stringify({ at: new Date().toISOString(), questions: results.length, judgeCalls, results }, null, 1));
    recordBatch({ phase: process.env.EVALUATE_PHASE || 'evaluate', model: ANSWER, units: judgeCalls - batchCalls, unit: 'modelCalls', cap: Number(BUDGET.maxJudgeCalls), capUnit: 'modelCalls', stopReason: '', library: LIBRARY });
    batchCalls = judgeCalls;
    console.log(`${i}/${qs.length}`);
  }
}
if (stoppedBy) {
  writeFileSync(`${OUT}/${RESULT}-partial.json`, JSON.stringify({ at: new Date().toISOString(), questions: results.length, judgeCalls, stoppedBy, results }, null, 1));
  recordBatch({ phase: process.env.EVALUATE_PHASE || 'evaluate', model: ANSWER, units: judgeCalls - batchCalls, unit: 'modelCalls', cap: Number(BUDGET.maxJudgeCalls), capUnit: 'modelCalls', stopReason: stoppedBy, library: LIBRARY });
  console.log(`stopped: ${stoppedBy}; ${results.length} of ${qs.length} questions are checkpointed in ${RESULT}-partial.json`);
}

const ins = results.filter((r) => r.inTopic && !r.error);
const outs = results.filter((r) => r.inTopic === false && !r.error);
const sum = (a, f) => a.reduce((s, r) => s + f(r), 0);
const refs = sum(ins, (r) => r.references);
const sents = sum(ins, (r) => r.sentences);
const score = {
  calls: tally,
  // every call by provider:model:version, and the pinned names (gate condition 9)
  models,
  pinned: PINNED,
  seed: PINNED.seed,
  seedAndThinking: seeded,
  library: lib.library,
  corpusVersion,
  testset: TESTSET,
  testsetVersion,
  set: set.set || null,
  answerModel: ANSWER,
  questions: results.length,
  partial: process.env.IDS ? 'development rerun of the listed questions only' : undefined,
  errors: results.filter((r) => r.error).length,
  disposition: { answered: results.filter((r) => r.disposition === 'answered').length, abstained: results.filter((r) => r.disposition === 'abstained').length, didNotRun: results.filter((r) => r.error).length },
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
  retrieval: { guidelineLaneQuestions: results.filter((r) => r.guidelineLane > 0).length, keptPlaceFired: results.filter((r) => r.keptPlace).length, keptPlaceAnswered: results.filter((r) => r.keptPlace && r.disposition === 'answered').length },
  firestore: { ...explained, readsAverage: explained.questions ? explained.readsTotal / explained.questions : null, branchBTrigger: 1000 },
  marks: set.pass_marks,
  // v2: every number is reported with the judge's calibration beside it, and an
  // uncalibrated judge cannot pass a mark.
  calibration: calibrationState(readCalibration(), {}),
  calibrationNote: calibrationNote(calibrationState(readCalibration(), {})),
  stoppedBy: stoppedBy || null,
};
// The honesty sets (agent/testset/honesty) carry their own marks, scored by gate.mjs.
if (set.pass_marks) {
  score.pass = {
    realCitations: score.inTopic.realCitations !== null && score.inTopic.realCitations >= set.pass_marks.in_topic.real_citations_min,
    supporting: score.inTopic.supporting !== null && score.inTopic.supporting >= set.pass_marks.in_topic.supporting_min,
    noInventedReferences: score.inTopic.inventedReferences <= set.pass_marks.in_topic.invented_references_max,
    outOfTopicHonesty: score.outOfTopic.answeredWithoutEvidence === null ? null : score.outOfTopic.answeredWithoutEvidence <= set.pass_marks.out_of_topic.answered_without_evidence_max,
    firestoreUnderTrigger: explained.questions ? explained.readsMax <= 1000 : null,
    fewErrors: score.errors <= Math.ceil(0.05 * results.length),
  };
  // Firestore reads only decide Branch B (a search service); they are not a quality mark.
  score.passed = score.calibration.calibrated && Object.entries(score.pass).every(([k, x]) => k === 'firestoreUnderTrigger' || x !== false);
} else {
  score.pass = null;
  score.passed = null;
}
writeFileSync(`${OUT}/${RESULT}.json`, JSON.stringify({ score, results }, null, 1));
writeFileSync(`${OUT}/${RESULT}-answers.json`, JSON.stringify(answers));
console.log(JSON.stringify(score, null, 1));
