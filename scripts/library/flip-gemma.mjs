// Count the EmbeddingGemma vectors in a library, and move the pointer only when the
// count is exactly the corpus size. No checkpoint, no writing: this is the check and
// the one commit, and nothing else.
//
//   LIBRARY_ID=child-core-v1 COLLECTION=passages FIREBASE_SA=... node scripts/library/flip-gemma.mjs
//   ... --flip   moves libraries/{library}.embedField to embeddingGemma when, and only when,
//                the count of documents whose embedModel is embeddinggemma-300m equals EXPECTED.
import { call, commit, fsValue, PROJECT } from './gcp.mjs';
import { recordBatch } from './v2/ledger.mjs';

const LIBRARY = process.env.LIBRARY_ID || 'child-core-v1';
const COLL = process.env.COLLECTION || 'passages';
const MODEL = 'embeddinggemma-300m';
const DIMS = 768;
const EXPECTED = Number(process.env.EXPECTED || 84827);
const FLIP = process.argv.includes('--flip');

async function countWhere(collection, field, value) {
  const base = { from: [{ collectionId: collection }] };
  if (field) base.where = { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: fsValue(value) } };
  const agg = await call('POST', '/documents:runAggregationQuery', { structuredAggregationQuery: { structuredQuery: base, aggregations: [{ count: {} }] } });
  if (agg.ok) {
    const af = ((Array.isArray(agg.j) ? agg.j : [])[0] || {})?.result?.aggregateFields;
    const c = Array.isArray(af) ? (af[0]?.count ?? af[0]) : (af?.count ?? af);
    const n = Number(c?.integerValue ?? c?.doubleValue ?? NaN);
    if (Number.isFinite(n)) return { n, path: 'aggregation' };
  }
  let total = 0, offset = 0;
  for (;;) {
    const r = await call('POST', '/documents:runQuery', { structuredQuery: { ...base, select: { fields: [{ fieldPath: '__name__' }] }, limit: 300, offset } });
    if (!r.ok) return { n: null, path: 'paged', why: `${r.status} ${r.msg}` };
    const docs = (Array.isArray(r.j) ? r.j : []).filter((x) => x.document);
    total += docs.length;
    if (docs.length < 300) break;
    offset += 300;
  }
  return { n: total, path: 'paged' };
}

const total = await countWhere(COLL);
const held = await countWhere(COLL, 'embedModel', MODEL);
const gemma = await countWhere(COLL, 'embeddedGemma', true);
console.log(`COUNT ${JSON.stringify({ library: LIBRARY, collection: COLL, expected: EXPECTED, passages: total.n, passagesPath: total.path, carryingModel: held.n, carryingModelPath: held.path, embeddedGemmaFlag: gemma.n })}`);

if (!FLIP) { console.log('no --flip: count only'); process.exit(0); }

if (held.n !== EXPECTED || total.n !== EXPECTED) {
  console.log(`refusing to flip: ${held.n} of ${total.n} passages in ${COLL} carry ${MODEL}; expected ${EXPECTED} of ${EXPECTED}`);
  process.exit(1);
}
const r = await commit([{
  path: `libraries/${LIBRARY}`,
  data: { embedField: 'embeddingGemma', embedModel: MODEL, embedDims: DIMS, embedFlippedAt: new Date() },
}], { mask: 'all' });
if (!r.ok) { console.log(`flip failed: ${r.status} ${r.msg}`); process.exit(1); }
try {
  recordBatch({
    phase: 'flip', model: 'firestore', units: 1, unit: 'pointer', cap: 1, capUnit: 'pointer', stopReason: 'complete', library: LIBRARY,
    note: `libraries/${LIBRARY}.embedField = embeddingGemma, embedModel ${MODEL}, ${held.n} of ${total.n} passages carry it`,
  });
} catch (e) { console.log(`ledger note failed (not fatal): ${e.message}`); }
console.log(`FLIP ${JSON.stringify({ flipped: true, library: LIBRARY, embedField: 'embeddingGemma', embedModel: MODEL, embedDims: DIMS, counted: held.n, passages: total.n })}`);
