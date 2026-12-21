// Where should the noise gate sit? Every question, every threshold.
//
// The floor is applied after retrieval: the pool is capped, retrieve keeps at most
// LIMITS.keep, and the floor decides which of those are shown. So a threshold changes
// what is shown, never what is fetched. This measures both, and times it.
//
//   FIREBASE_SA=... EMBED_MODEL_DIR=... node scripts/library/floor-sweep.mjs
import { readFileSync } from 'node:fs';
import { call, fsValue, PROJECT } from './gcp.mjs';
import { fitFilter } from '../../agent-functions/core/fit.js';

const COLL = process.env.COLLECTION || 'passages';
const FIELD = process.env.EMBED_FIELD || 'embeddingGemma';
const POOL = Number(process.env.POOL || 30);
const KEEP = Number(process.env.KEEP || 8);
const THRESHOLDS = (process.env.THRESHOLDS || '0.60,0.55,0.50,0.45,0.40').split(',').map(Number);
const QFILE = process.env.QFILE || 'agent/ab/papers-floor-questions.json';
const { embedQueryGemma } = await import(new URL('../../agent-functions/core/queryembed.js', import.meta.url).href);

const spec = JSON.parse(readFileSync(QFILE, 'utf8'));

// Declared before measuring: the questions whose subject is not child health at all.
// The question file carries its own list, so a set in another language declares its
// negatives in the file rather than in this script. The English set's list is the
// fallback, for the files written before this was a field.
const ENGLISH_OFF_CORPUS = ['OUT-EN-29','OUT-EN-32','OUT-EN-33','OUT-EN-35','OUT-EN-36','OUT-EN-37','OUT-EN-38','OUT-EN-39','OUT-EN-40','OUT-EN-41','OUT-EN-42','OUT-EN-43','OUT-EN-44','OUT-EN-45','OUT-EN-46','OUT-EN-47','OUT-EN-48','OUT-EN-55','OUT-EN-56','OUT-EN-57','OUT-EN-58','OUT-EN-59','OUT-EN-60'];
const OFF_CORPUS = new Set(spec.off_corpus || ENGLISH_OFF_CORPUS);
const questions = [...spec.in_scope.map((q) => ({ ...q, scope: 'in' })), ...spec.out_of_scope.map((q) => ({ ...q, scope: 'out' }))];
console.log(`questions ${questions.length} (in ${spec.in_scope.length}, out ${spec.out_of_scope.length}), off-corpus declared ${OFF_CORPUS.size}`);

async function nearest(question) {
  const v = Float32Array.from(await embedQueryGemma(question));
  const t0 = Date.now();
  const r = await call('POST', '/documents:runQuery', {
    structuredQuery: { from: [{ collectionId: COLL }], findNearest: { vectorField: { fieldPath: FIELD }, queryVector: fsValue({ vector: Array.from(v) }), distanceMeasure: 'DOT_PRODUCT', distanceResultField: 'score', limit: POOL } },
  });
  if (!r.ok) throw new Error(`findNearest ${r.status} ${r.msg}`);
  const rows = (Array.isArray(r.j) ? r.j : []).filter((x) => x.document);
  const ids = rows.map((x) => x.document.name.split('/').pop());
  const got = await call('POST', '/documents:batchGet', { documents: ids.map((id) => `projects/${PROJECT}/databases/(default)/documents/${COLL}/${id}`), mask: { fieldPaths: ['pid', 'paperId', 'section', 'sectionType', 'text', 'servable'] } });
  const byName = new Map();
  for (const row of Array.isArray(got.j) ? got.j : []) {
    if (!row.found) continue;
    const f = row.found.fields || {};
    byName.set(row.found.name.split('/documents/')[1], { id: f.pid?.stringValue || '', paperId: f.paperId?.stringValue || '', section: f.section?.stringValue || '', sectionType: f.sectionType?.stringValue || '', text: f.text?.stringValue || '', servable: f.servable?.booleanValue !== false });
  }
  const ms = Date.now() - t0;
  const list = rows.map((x) => { const id = x.document.name.split('/').pop(); const p = byName.get(`${COLL}/${id}`) || {}; return { ...p, id: p.id || id, similarity: x.document.fields?.score?.doubleValue ?? null }; }).filter((p) => p.text);
  return { list, ms, fetched: rows.length };
}

const rows = [];
for (const q of questions) {
  const { list, ms, fetched } = await nearest(q.question);
  const kept = list.slice(0, KEEP);
  const best = list.length ? Math.max(...list.map((p) => p.similarity || 0)) : null;
  const at = {};
  for (const t of THRESHOLDS) at[t] = fitFilter(q.question, kept, {}, t).shown.length;
  rows.push({ id: q.id, scope: q.scope, off: OFF_CORPUS.has(q.id), best: best === null ? null : +best.toFixed(3), fetched, kept: kept.length, ms, at });
  console.log(`SWEEP ${JSON.stringify(rows[rows.length - 1])}`);
}

console.log('--- summary ---');
for (const t of THRESHOLDS) {
  const inZero = rows.filter((r) => r.scope === 'in' && r.at[t] === 0);
  const offAny = rows.filter((r) => r.off && r.at[t] > 0);
  const nearAny = rows.filter((r) => r.scope === 'out' && !r.off && r.at[t] > 0);
  console.log(`THRESHOLD ${JSON.stringify({ threshold: t, in_scope_returning_nothing: inZero.length, of_in: rows.filter((r) => r.scope === 'in').length, off_corpus_returning_anything: offAny.length, of_off: OFF_CORPUS.size, off_corpus_ids: offAny.map((r) => r.id), near_topic_returning_anything: nearAny.length })}`);
}
const avgMs = rows.reduce((n, r) => n + r.ms, 0) / rows.length;
const maxFetched = Math.max(...rows.map((r) => r.fetched));
const maxKept = Math.max(...rows.map((r) => r.kept));
console.log(`COST ${JSON.stringify({ questions: rows.length, pool_cap: POOL, keep_cap: KEEP, max_fetched: maxFetched, max_kept: maxKept, avg_retrieval_ms: Math.round(avgMs) })}`);
