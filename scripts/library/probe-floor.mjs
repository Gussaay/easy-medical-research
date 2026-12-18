// One question, three calls, timed: what actually stalls the prefiltered floor.
//
//   1. embed three questions in a row, printing the status and the milliseconds
//      each takes, so a rate limit shows up as a 429 with its own name;
//   2. a filtered vector search WITHOUT Query Explain, deadline 60 s;
//   3. the same search WITH explain, which is what the floor runs, deadline 60 s.
//
// It writes nothing. If (2) returns and (3) does not, the cost of the query is
// fine and Query Explain is what hangs on a filtered vector search.
//   OUT=out/library FIREBASE_SA=... GEMINI_API_KEY=... node scripts/library/probe-floor.mjs
import { readFileSync } from 'node:fs';
import { call, fsValue, PROJECT } from './gcp.mjs';
import { prefilter } from '../../agent-functions/core/prefilter.js';

const OUT = process.env.OUT || 'out/library';
const KEYS = String(process.env.GEMINI_API_KEYS || process.env.GEMINI_API_KEY || '').split(',').map((k) => k.trim()).filter(Boolean);
const PAID = String(process.env.GEMINI_PAID_KEY || '').trim();
const MODEL = process.env.EMBED_MODEL || 'gemini-embedding-001';
const papers = JSON.parse(readFileSync(`${OUT}/papers.json`, 'utf8')).papers;
const questions = ['What antibiotic for chest indrawing pneumonia in a child under five?', 'How much amoxicillin per kg for severe pneumonia?', 'What is the WHO first line treatment for pneumonia in children?'];
const now = () => Date.now();

async function embed(text, key, label) {
  const t0 = now();
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:embedContent?key=${key}`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    // the same shape the floor asks for: the index is 768 dimensions, and a
    // 3072-dimension vector is rejected with 400 before any query runs
    body: JSON.stringify({ model: `models/${MODEL}`, content: { parts: [{ text }] }, taskType: 'RETRIEVAL_QUERY', outputDimensionality: Number(process.env.EMBED_DIMS || 768) }),
    signal: AbortSignal.timeout(60000),
  });
  const j = await r.json().catch(() => ({}));
  return { label, status: r.status, ms: now() - t0, vector: j?.embedding?.values || null, error: j?.error?.status || j?.error?.message || null };
}

const embs = [];
for (const q of questions) {
  let e = null;
  for (const key of KEYS) { e = await embed(q, key, 'free'); if (e.vector) break; }
  console.log(`embed (free key): HTTP ${e?.status} in ${e?.ms} ms${e?.error ? ` (${e.error})` : ''}, ${e?.vector ? `${e.vector.length} dims` : 'no vector'}`);
  if (!e?.vector && PAID) {
    e = await embed(q, PAID, 'paid');
    console.log(`embed (paid key): HTTP ${e.status} in ${e.ms} ms${e.error ? ` (${e.error})` : ''}, ${e.vector ? `${e.vector.length} dims` : 'no vector'}`);
  }
  embs.push(e || {});
}
const vector = (embs.find((e) => e.vector) || {}).vector;
if (!vector) { console.log('probe: no query vector, stopping'); process.exit(1); }

const pre = prefilter(questions[0]);
console.log(`probe: prefilter for the first question: ${JSON.stringify(pre)}`);
const filters = [];
if (pre?.servable) filters.push({ fieldFilter: { field: { fieldPath: 'servable' }, op: 'EQUAL', value: { booleanValue: true } } });
if (pre?.topic) filters.push({ fieldFilter: { field: { fieldPath: 'topic' }, op: 'EQUAL', value: { stringValue: pre.topic } } });
const structuredQuery = {
  from: [{ collectionId: 'passages' }],
  ...(filters.length ? { where: filters.length === 1 ? filters[0] : { compositeFilter: { op: 'AND', filters } } } : {}),
  findNearest: { vectorField: { fieldPath: 'embedding' }, queryVector: fsValue({ vector }), distanceMeasure: 'DOT_PRODUCT', limit: 8, distanceResultField: 'similarity' },
};

const run = async (label, body) => {
  const t0 = now();
  const r = await call('POST', '/documents:runQuery', body);
  const docs = (Array.isArray(r.j) ? r.j : []).filter((x) => x.document).length;
  const stats = (Array.isArray(r.j) ? r.j : []).find((x) => x.explainMetrics)?.explainMetrics?.executionStats;
  console.log(`${label}: HTTP ${r.status} in ${now() - t0} ms, ${docs} documents, reads ${stats?.readOperations ?? 'n/a'}`);
  // A rejection names the index it wants and the link that creates it; printing
  // only the status has already cost two runs.
  if (!r.ok) console.log(`${label}: body ${JSON.stringify(r.j).slice(0, 700)}`);
};

// The indexes and their state, before any query: a query can only be rejected by
// an index that is missing or still building.
const IX = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/collectionGroups/passages/indexes`;
const ix = await call('GET', IX);
const rows = (ix.j.indexes || []).map((x) => `${(x.fields || []).map((f) => f.fieldPath + (f.vectorConfig ? '(vector)' : '')).join('+')}:${x.state}`);
console.log(`indexes on passages: ${rows.length ? rows.join(', ') : `none listed (HTTP ${ix.status})`}`);

await run('filtered, no explain', { structuredQuery });
await run('filtered, explain', { structuredQuery, explainOptions: { analyze: true } });
await run('unfiltered, explain (the control that worked in run 44)', { structuredQuery: { ...structuredQuery, where: undefined } , explainOptions: { analyze: true } });
