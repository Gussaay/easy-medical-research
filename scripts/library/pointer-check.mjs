// Prove that searching by the library's own pointer returns exactly what the old
// hard-coded field returned.
//
// The app used to search the field named in code ('embedding'). It now reads
// libraries/{id}.embedField and .embedModel. Same question, same embedder, two
// field names: if the passages and their scores are identical, the pointer changed
// nothing about what a person gets. Any difference is a real difference and this
// exits non-zero.
//
//   FREE_GEMINI=... FIREBASE_SA=... LIBRARY_ID=child-core-v1 node scripts/library/pointer-check.mjs
import { call, fsValue, fromFs } from './gcp.mjs';
import { embedQuery, EMBED_MODEL } from '../../agent-functions/core/llm.js';

const LIBRARY = process.env.LIBRARY_ID || 'child-core-v1';
const QUESTION = process.env.QUESTION || 'What weight-for-age Z-score defines severe acute malnutrition in children under five?';
const K = Number(process.env.K || 10);

const doc = await call('GET', `/documents/libraries/${LIBRARY}`);
const f = (doc.ok && doc.j && doc.j.fields) || {};
const field = f.embedField?.stringValue || '';
const model = f.embedModel?.stringValue || '';
console.log(`pointer: libraries/${LIBRARY} field ${JSON.stringify(field)} model ${JSON.stringify(model)}`);
if (!field || !model) { console.log('STOP: the library document names no field and model, so the app would refuse this search'); process.exit(1); }
if (model !== EMBED_MODEL) { console.log(`STOP: this check embeds with ${EMBED_MODEL}; the pointer names ${model}`); process.exit(1); }

const vector = await embedQuery(process.env.FREE_GEMINI, QUESTION);

async function search(vectorField) {
  const r = await call('POST', '/documents:runQuery', {
    structuredQuery: {
      from: [{ collectionId: 'passages' }],
      findNearest: { vectorField: { fieldPath: vectorField }, queryVector: fsValue({ vector }), distanceMeasure: 'DOT_PRODUCT', limit: K, distanceResultField: 'similarity' },
    },
  });
  if (!r.ok) throw new Error(`vector search on ${vectorField}: ${r.status} ${r.msg}`);
  return (Array.isArray(r.j) ? r.j : []).filter((x) => x.document).map((x) => {
    const d = Object.fromEntries(Object.entries(x.document.fields).map(([k, v]) => [k, fromFs(v)]));
    return { id: d.pid, paperId: d.paperId, similarity: Number(d.similarity) };
  });
}

const byPointer = await search(field);
const byLiteral = await search('embedding');
const show = (label, rows) => {
  console.log(`${label}: ${rows.length} passages`);
  rows.forEach((p, i) => console.log(`  ${String(i + 1).padStart(2)}. ${p.id}  ${p.similarity.toFixed(4)}  ${p.paperId}`));
};
console.log(`question: ${QUESTION}`);
show(`by the pointer's field (${field})`, byPointer);
show('by the field the old code had hard-coded (embedding)', byLiteral);

const key = (rows) => JSON.stringify(rows.map((p) => [p.id, Number(p.similarity.toFixed(6))]));
if (key(byPointer) === key(byLiteral)) {
  console.log(`SAME: the pointer path and the old hard-coded path return the same ${byPointer.length} passages in the same order with the same scores`);
  process.exit(0);
}
console.log('DIFFERENT: the pointer path and the old hard-coded path disagree');
process.exit(1);
