// Why did search return nothing after the flip? Print the library document as it stands,
// then ask the vector index on its own field for K passages with a dummy 768-dim vector.
// A findNearest that errors says the index is missing or unreadable; one that returns
// rows says the field is queryable and the emptiness is above this layer.
import { call, fsValue } from './gcp.mjs';

const LIBRARY = process.env.LIBRARY_ID || 'child-core-v1';
const COLL = process.env.COLLECTION || 'passages';
const FIELD = process.env.FIELD || 'embeddingGemma';
const K = Number(process.env.K || 5);

const doc = await call('GET', `/documents/libraries/${LIBRARY}`);
const f = (doc.ok && doc.j && doc.j.fields) || {};
console.log(`LIBDOC ${JSON.stringify(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.stringValue ?? v.integerValue ?? v.booleanValue ?? v.timestampValue ?? Object.keys(v)])))}`);

const vector = Array.from({ length: 768 }, (_, i) => (i === 0 ? 1 : 0));
const r = await call('POST', '/documents:runQuery', {
  structuredQuery: {
    from: [{ collectionId: COLL }],
    findNearest: { vectorField: { fieldPath: FIELD }, queryVector: fsValue({ vector }), distanceMeasure: 'DOT_PRODUCT', limit: K, distanceResultField: 'similarity' },
  },
});
console.log(`VECTOR ok=${r.ok} status=${r.status} msg=${JSON.stringify(r.msg || '')}`);
const rows = (r.ok && Array.isArray(r.j) ? r.j : []).filter((x) => x.document);
console.log(`VECTOR rows=${rows.length} ${JSON.stringify(rows.slice(0, K).map((x) => ({ name: x.document.name.split('/').pop(), sim: x.document.fields?.similarity?.doubleValue })))}`);
