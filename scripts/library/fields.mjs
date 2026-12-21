// What do the passage documents actually look like? A search result is grouped by
// `paperId` and needs `text`, so a document without them can never be shown. This prints
// the fields of the first few documents, whether a '#'-id document and its '_' twin both
// exist, and how many documents the collection holds.
//
//   FIREBASE_SA=... node scripts/library/fields.mjs
import { call, fsValue, PROJECT } from './gcp.mjs';

const COLL = process.env.COLLECTION || 'passages';
const show = (name, f) => `FIELDS ${JSON.stringify({ doc: name, fields: Object.keys(f || {}).sort(), paperId: f?.paperId?.stringValue ?? null, pid: f?.pid?.stringValue ?? null, textChars: (f?.text?.stringValue || '').length })}`;

// 1. Named documents, or a known pair: the bundle id uses '#', the vector writer used '_'.
const named = (process.env.DOCS || '').split(',').map((x) => x.trim()).filter(Boolean);
const pair = (named.length ? named : ['PMC10017086#1', 'PMC10017086_1']).map((id) => `projects/${PROJECT}/databases/(default)/documents/${COLL}/${id}`);
const got = await call('POST', '/documents:batchGet', { documents: pair });
if (got.ok) for (const row of Array.isArray(got.j) ? got.j : []) {
  const name = row.found?.name?.split('/documents/')[1] || (row.missing ? `(missing) ${String(row.missing).split('/documents/')[1]}` : '?');
  console.log(show(name, row.found?.fields || {}));
}

// 2. How many documents in total.
async function count() {
  const agg = await call('POST', '/documents:runAggregationQuery', { structuredAggregationQuery: { structuredQuery: { from: [{ collectionId: COLL }] }, aggregations: [{ count: {} }] } });
  if (agg.ok) {
    const af = ((Array.isArray(agg.j) ? agg.j : [])[0] || {})?.result?.aggregateFields;
    const c = Array.isArray(af) ? (af[0]?.count ?? af[0]) : (af?.count ?? af);
    const n = Number(c?.integerValue ?? c?.doubleValue ?? NaN);
    if (Number.isFinite(n)) return { n, path: 'aggregation' };
  }
  let total = 0, offset = 0;
  for (;;) {
    const r = await call('POST', '/documents:runQuery', { structuredQuery: { from: [{ collectionId: COLL }], select: { fields: [{ fieldPath: '__name__' }] }, limit: 300, offset } });
    if (!r.ok) return { n: null, path: 'paged', why: `${r.status} ${r.msg}` };
    const docs = (Array.isArray(r.j) ? r.j : []).filter((x) => x.document);
    total += docs.length;
    if (docs.length < 300) break;
    offset += 300;
  }
  return { n: total, path: 'paged' };
}
const total = process.env.SKIP_COUNT ? { n: null, path: 'skipped' } : await count();
const withModel = await call('POST', '/documents:runAggregationQuery', { structuredAggregationQuery: { structuredQuery: { from: [{ collectionId: COLL }], where: { fieldFilter: { field: { fieldPath: 'embedModel' }, op: 'EQUAL', value: fsValue('embeddinggemma-300m') } } }, aggregations: [{ count: {} }] } });
let modelN = null;
if (withModel.ok) {
  const af = ((Array.isArray(withModel.j) ? withModel.j : [])[0] || {})?.result?.aggregateFields;
  const c = Array.isArray(af) ? (af[0]?.count ?? af[0]) : (af?.count ?? af);
  modelN = Number(c?.integerValue ?? c?.doubleValue ?? NaN);
}
console.log(`COUNT ${JSON.stringify({ collection: COLL, documents: total.n, path: total.path, carryingGemmaModel: Number.isFinite(modelN) ? modelN : null })}`);
