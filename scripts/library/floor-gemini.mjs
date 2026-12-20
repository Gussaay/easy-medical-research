// What gemini-embedding-001 scores on the same twenty questions and the same
// off-topic set that EmbeddingGemma was measured on, against the same 8,000 pool
// chunks - so "is the new model better" has an answer with two numbers in it.
//
// This is the one measurement the switch could not settle locally: the pool's
// Gemini vectors exist only in Firestore, and this box has no credential for that
// project. Everything else about the comparison was already run.
//
// It needs three things and does no writing except its own result file:
//   1. agent/ab/pool-ids.json          the 8,000 chunk ids (committed)
//   2. agent/ab/questions-guideline-20.json   the twenty questions (committed)
//   3. a free Gemini key and a service account that can read the collection
//
//   GEMINI_API_KEY=... FIREBASE_SA=... PROJECT_ID=... COLLECTION=passages-v2 \
//     node scripts/library/floor-gemini.mjs
//
// The output is agent/ab/out/floor-gemini.json: per-question target similarity and
// the best non-target similarity, the off-topic bests, and a floor sweep. Small on
// purpose, so it can be committed to a branch and read without an artifact.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { call, PROJECT } from './gcp.mjs';

const KEY = String(process.env.GEMINI_API_KEY || '').trim();
if (!KEY) { console.log('GEMINI_API_KEY is not set: nothing to measure.'); process.exit(1); }
const MODEL = process.env.FLOOR_MODEL || 'gemini-embedding-001';
const DIMS = 768;
const COLL = process.env.COLLECTION || 'passages-v2';
const BATCH = Number(process.env.CHECK || 200);
const OUT = process.env.OUT_FILE || 'agent/ab/out/floor-gemini.json';
const QFILE = process.env.QFILE || 'agent/ab/questions-guideline-20.json';
const POOLFILE = process.env.POOLFILE || 'agent/ab/pool-ids.json';
const FLOORS = [0.55, 0.6, 0.65, 0.7, 0.74, 0.78, 0.8, 0.82];

// The same off-topic set EmbeddingGemma was measured against, plus the one
// paediatric question that is outside these sources - the near-domain case that no
// floor can separate and the fit filters have to catch.
const OFF_TOPIC = [
  'How do I replace the brake pads on a 2014 Toyota Corolla?',
  'What is the best way to prune a lemon tree in spring?',
  'Which form do I file for freelance income tax in Germany?',
  'How do I set up a mesh Wi-Fi network at home?',
  'What is the offside rule in football?',
  'What is the first-line treatment for adult rheumatoid arthritis?',
  'How do I manage a paediatric patient on dialysis?',
];

const norm = (v) => { let s = 0; for (const x of v) s += x * x; const n = Math.sqrt(s) || 1; return v.map((x) => x / n); };
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i += 1) s += a[i] * b[i]; return s; };

async function embedOne(text) {
  for (let i = 0; i < 3; i += 1) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:embedContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': KEY },
      body: JSON.stringify({ model: `models/${MODEL}`, content: { parts: [{ text }] }, taskType: 'RETRIEVAL_QUERY', outputDimensionality: DIMS }),
    });
    if (r.status === 429) { await new Promise((res) => setTimeout(res, 2000 * (i + 1))); continue; }
    if (!r.ok) throw new Error(`embedding ${r.status} ${await r.text().catch(() => '')}`.slice(0, 300));
    const d = await r.json();
    return norm(d.embedding.values);
  }
  throw new Error('embedding: still refused after three tries');
}

/** The pool's stored vectors, read in batches with a field mask so the answer is vectors and not whole documents. */
async function poolVectors(ids) {
  const out = new Map();
  for (let i = 0; i < ids.length; i += BATCH) {
    const names = ids.slice(i, i + BATCH).map((id) => `projects/${PROJECT}/databases/(default)/documents/${COLL}/${id.replace(/[#/]/g, '_')}`);
    const r = await call('POST', '/documents:batchGet', { documents: names, mask: { fieldPaths: ['pid', 'embedding'] } });
    if (!r.ok) throw new Error(`batchGet ${r.status} ${r.msg}`);
    for (const row of Array.isArray(r.j) ? r.j : []) {
      const f = row.found?.fields || {};
      const pid = f.pid?.stringValue;
      const v = (f.embedding?.mapValue?.fields?.value?.arrayValue?.values || []).map((x) => Number(x.doubleValue ?? x.integerValue));
      if (pid && v.length === DIMS) out.set(pid, v);
    }
    if (i % 2000 === 0) console.log(`read ${out.size} vectors`);
  }
  return out;
}

const qs = JSON.parse(readFileSync(QFILE, 'utf8')).questions;
const ids = JSON.parse(readFileSync(POOLFILE, 'utf8')).ids;
console.log(`${qs.length} questions, ${ids.length} pool ids, ${OFF_TOPIC.length} off-topic`);
const V = await poolVectors(ids);
if (!V.size) { console.log('no vectors came back: either the collection name is wrong or the field is not called embedding'); process.exit(1); }

const per = [];
for (const q of qs) {
  const qv = await embedOne(q.question);
  let best = -1, bestId = '', target = null;
  for (const [pid, v] of V) {
    const s = dot(qv, v);
    if (pid === q.chunk_id) target = s;
    else if (s > best) { best = s; bestId = pid; }
  }
  per.push({ id: q.id, issuer: q.issuer, inPool: target !== null, target, bestOther: best, bestOtherId: bestId });
  console.log(`${q.id} target ${target === null ? 'not in pool' : target.toFixed(3)} best-other ${best.toFixed(3)}`);
}

const off = [];
for (const text of OFF_TOPIC) {
  const qv = await embedOne(text);
  let best = -1;
  for (const v of V.values()) { const s = dot(qv, v); if (s > best) best = s; }
  off.push({ question: text, best });
  console.log(`off-topic best ${best.toFixed(3)} ${text.slice(0, 50)}`);
}

const targets = per.filter((p) => p.target !== null).map((p) => p.target);
const sweep = FLOORS.map((f) => ({ floor: f, targetsKept: targets.filter((t) => t >= f).length, ofTargets: targets.length, offTopicAdmitted: off.filter((o) => o.best >= f).length, ofOffTopic: off.length }));
const result = {
  model: MODEL, collection: COLL, project: PROJECT, at: new Date().toISOString(),
  targets: { n: targets.length, min: Math.min(...targets), max: Math.max(...targets), mean: targets.reduce((a, b) => a + b, 0) / targets.length },
  offTopic: { n: off.length, min: Math.min(...off.map((o) => o.best)), max: Math.max(...off.map((o) => o.best)) },
  perQuestion: per, offTopicQuestions: off, sweep,
  note: 'Same twenty questions, same off-topic set and same 8,000-chunk pool as the EmbeddingGemma measurement, so the two tables are comparable line for line.',
};
mkdirSync(OUT.replace(/\/[^/]+$/, ''), { recursive: true });
writeFileSync(OUT, JSON.stringify(result, null, 1));
console.log(JSON.stringify({ model: MODEL, targets: result.targets, offTopic: result.offTopic }));
console.log(sweep.map((s) => `floor ${s.floor}: targets ${s.targetsKept}/${s.ofTargets}, off-topic ${s.offTopicAdmitted}/${s.ofOffTopic}`).join('\n'));
