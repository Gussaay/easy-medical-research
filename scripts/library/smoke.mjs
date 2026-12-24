// Library v2: the retrieval smoke test, run on the built artifact alone.
//
// It answers one question about a built library: given a question whose answer is
// in this corpus, does the search put the right paper's passages at the top? It
// does not touch Firestore, so it can be run on a measurement batch without
// loading anything live.
//
// Two checks, both mechanical, so the number is not a judgement:
//  - known answer: for each sampled paper, the question is the paper's title and
//    the first words of its abstract, and the paper must appear in the top 5.
//    This is the retrieval path with a known answer; it is easier than a real
//    clinical question, and it is reported as what it is.
//  - off topic: five questions with nothing in this corpus must not reach the
//    app's closeness floor (0.74). A number here means the search is too loose.
//
// One ledger line, committed. No budget block, no run (build skill 0.1).
//   OUT=out/library BUDGET=... GEMINI_API_KEY=... node scripts/library/smoke.mjs
import { readFileSync, appendFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { budgetFromEnv } from './v2/budget.mjs';
import { checkStop } from './v2/stop.mjs';
import { recordBatch } from './v2/ledger.mjs';
import { parseJsonl, gzipJsonl } from '../../agent-functions/core/jsonl.js';

const OUT = process.env.OUT || 'out/library';
const BUDGET = budgetFromEnv('smoke');
const KEY = String(process.env.GEMINI_API_KEY || '').replace(/\s+/g, '');
const MODEL = process.env.EMBED_MODEL || 'gemini-embedding-001';
const LIBRARY = process.env.LIBRARY_ID || 'child-core-v2';
const EMBED_URL = String(process.env.EMBED_URL || 'https://generativelanguage.googleapis.com/v1beta/models').replace(/\/$/, '');
const DIMS = 768;
const FLOOR = Number(process.env.SMOKE_FLOOR || 0.74);
const TOP = 5;
if (!KEY) { console.log('GEMINI_API_KEY is not set: no smoke test.'); process.exit(1); }

const papers = JSON.parse(readFileSync(`${OUT}/papers.json`, 'utf8')).papers;
const byId = new Map(papers.map((p) => [p.id, p]));
const rows = parseJsonl(gunzipSync(readFileSync(`${OUT}/passages.jsonl.gz`)));
const ids = JSON.parse(readFileSync(`${OUT}/embeddings.ids.json`, 'utf8'));
const vecs = new Float32Array(readFileSync(`${OUT}/embeddings.f32`).buffer.slice(0));
if (ids.length < rows.length) { console.log(`Only ${ids.length} of ${rows.length} passages are embedded: the smoke test needs all of them.`); process.exit(1); }
// An empty library has no known-answer set, and a smoke test that asks nothing
// passes for the wrong reason: run 59's did exactly that on 19 Dec and reported
// success on 0 passages. No questions is a failure, loudly, not a pass.
if (!papers.length || !rows.length) { console.log(`No library to test: ${papers.length} papers, ${rows.length} passages. A smoke test with no known-answer questions proves nothing, so this fails rather than passes.`); process.exit(1); }
const rowOf = new Map(rows.map((r, i) => [r.id, i]));

/** Vectors are normalised at embed time, so the dot product is the cosine. */
function cosine(a, i) {
  let s = 0;
  const off = i * DIMS;
  for (let k = 0; k < DIMS; k += 1) s += a[k] * vecs[off + k];
  return s;
}

async function embedQuery(text) {
  const body = { requests: [{ model: `models/${MODEL}`, content: { parts: [{ text }] }, taskType: 'RETRIEVAL_QUERY', outputDimensionality: DIMS }] };
  for (let t = 0; t < 4; t += 1) {
    const r = await fetch(`${EMBED_URL}/${MODEL}:batchEmbedContents`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': KEY }, body: JSON.stringify(body) });
    if (r.ok) {
      const j = await r.json();
      const v = j.embeddings?.[0]?.values || [];
      const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
      return v.map((x) => x / n);
    }
    const why = (await r.text()).slice(0, 200).replace(/\s+/g, ' ');
    if (r.status === 429 || r.status >= 500) { await new Promise((res) => setTimeout(res, 15000 * 2 ** t)); continue; }
    throw new Error(`query embedding failed: ${r.status} ${why}`);
  }
  throw new Error('query embedding kept being refused (429/5xx)');
}

/** The questions: a spread of papers, question text from the title and another passage. */
const perPaper = new Map();
for (const r of rows) perPaper.set(r.paperId, (perPaper.get(r.paperId) || 0) + 1);
const candidates = papers.filter((p) => perPaper.get(p.id)).map((p) => p.id);
const want = Math.min(Number(BUDGET.maxQuestions) || 20, candidates.length);
const step = Math.max(1, Math.floor(candidates.length / want));
const picked = candidates.filter((_, i) => i % step === 0).slice(0, want);
if (!picked.length) { console.log(`No known-answer questions: ${papers.length} papers and ${rows.length} passages gave ${candidates.length} usable papers. Failing rather than passing on nothing.`); process.exit(1); }

const OFF_TOPIC = [
  'How do I replace the brake pads on a 2014 Toyota Corolla?',
  'What is the best way to prune a lemon tree in spring?',
  'Which form do I file for freelance income tax in Germany?',
  'How do I set up a mesh Wi-Fi network at home?',
  'What is the offside rule in football?',
];

const known = [];
for (const [n, id] of picked.entries()) {
  checkStop();
  const paper = byId.get(id);
  // the title and the abstract, never a passage of the paper, so the question is
  // not a verbatim match against the index
  const abstract = Array.isArray(paper.abstract) ? paper.abstract.join(' ') : String(paper.abstract || '');
  const question = `${paper.title || ''}. ${abstract.split(/\s+/).slice(0, 40).join(' ')}`.trim();
  const q = await embedQuery(question);
  const scored = rows.map((r, i) => ({ paperId: r.paperId, sim: cosine(q, i) })).sort((a, b) => b.sim - a.sim).slice(0, TOP);
  const rank = scored.findIndex((s) => s.paperId === id);
  known.push({ n: n + 1, paperId: id, title: String(paper.title || '').slice(0, 90), hitAt5: rank >= 0, rank: rank < 0 ? null : rank + 1, topSim: +scored[0].sim.toFixed(3), topPaper: scored[0].paperId });
  console.log(`${rank >= 0 ? 'hit ' : 'MISS'} top5 rank=${rank < 0 ? '-' : rank + 1} top=${scored[0].sim.toFixed(3)} ${String(paper.title || '').slice(0, 60)}`);
}

const off = [];
for (const question of OFF_TOPIC) {
  checkStop();
  const q = await embedQuery(question);
  let best = -1;
  for (let i = 0; i < rows.length; i += 1) { const s = cosine(q, i); if (s > best) best = s; }
  off.push({ question, bestSim: +best.toFixed(3), aboveFloor: best >= FLOOR });
  console.log(`off-topic best=${best.toFixed(3)} ${best >= FLOOR ? 'ABOVE the floor' : 'below the floor'} ${question.slice(0, 50)}`);
}

const hits = known.filter((k) => k.hitAt5).length;
const result = {
  library: LIBRARY, at: new Date().toISOString(), papers: papers.length, passages: rows.length,
  knownAnswer: { asked: known.length, hitAt5: hits, rate: known.length ? +(hits / known.length).toFixed(3) : null, questions: known },
  offTopic: { asked: off.length, aboveFloor: off.filter((o) => o.aboveFloor).length, floor: FLOOR, questions: off },
  note: 'Known-answer questions are built from each paper itself, so this is an index and retrieval sanity check, not the clinical test set. The clinical sets live in agent/testset and run through the live agent (evaluate.mjs).',
};
writeFileSync(`${OUT}/smoke.json`, JSON.stringify(result, null, 1));
// The hit rate belongs in the ledger, not only in the job's log: the log is gone in
// ninety days and unreadable without a token, and this is the number the whole
// measurement turns on.
recordBatch({ phase: 'smoke', model: MODEL, units: known.length + off.length, unit: 'questions', inputTokens: 0, costUsd: 0, cap: Number(BUDGET.maxQuestions), capUnit: 'questions', stopReason: '', library: LIBRARY, note: `hitAt5 ${hits} of ${known.length}, off-topic above ${FLOOR}: ${off.filter((o) => o.aboveFloor).length} of ${off.length}` });
console.log(JSON.stringify({ knownAnswer: result.knownAnswer.asked, hitAt5: hits, offTopicAboveFloor: result.offTopic.aboveFloor }));
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `hitAt5=${hits}\n`);
