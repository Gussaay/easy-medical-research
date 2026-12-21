// What Firestore actually holds in the v2 collections, counted there.
//
// The artifact is a cache; the collection is the record. Run 66 finished with 26,781
// passages and 8,550 vectors in its artifact and then wrote "null" into the ledger
// because its count asked the wrong endpoint, so the one number the work turns on has
// been unreadable all day. This asks the question directly, with the count aggregation
// and the paged fallback the loader uses, and puts both answers in a ledger line.
//
//   FIREBASE_SA=... node scripts/library/count-v2.mjs
import { call, fsValue } from './gcp.mjs';
import { walk } from './walk.mjs';
import { recordBatch } from './v2/ledger.mjs';

const LIBRARY = process.env.LIBRARY_ID || 'child-core-v2';
const COLL = process.env.COLLECTION || 'passages-v2';
const PCOLL = process.env.PAPERS_COLLECTION || 'papers-v2';
const GEMMA = 'embeddinggemma-300m';

/**
 * A count has two ways to be wrong: the request and the reading of the answer. The
 * aggregation is documents:runAggregationQuery with a structuredAggregationQuery
 * wrapper, and `aggregateFields` comes back as an array of field objects. When the
 * aggregation cannot answer, the fallback pages the collection selecting only
 * __name__, which depends on nothing but the plain query API.
 */
async function countWhere(collection, field, value) {
  const base = { from: [{ collectionId: collection }] };
  if (field) base.where = { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: fsValue(value) } };
  const agg = await call('POST', '/documents:runAggregationQuery', {
    structuredAggregationQuery: { structuredQuery: base, aggregations: [{ count: {} }] },
  });
  if (agg.ok) {
    const af = ((Array.isArray(agg.j) ? agg.j : [])[0] || {})?.result?.aggregateFields;
    const c = Array.isArray(af) ? (af[0]?.count ?? af[0]) : (af?.count ?? af);
    const n = Number(c?.integerValue ?? c?.doubleValue ?? NaN);
    if (Number.isFinite(n)) return { n, path: 'aggregation' };
  }
  // A token walk, never an offset: an offset bills every document it skips, which is
  // how one full walk of 84,827 passages came to cost 12 million reads (walk.mjs).
  const { docs: total, pages } = await walk(collection);
  return { n: total, path: 'walk', pages };
}

const held = {
  passages: await countWhere(COLL),
  oldVectors: await countWhere(COLL, 'embedded', true),
  gemmaVectors: await countWhere(COLL, 'embedModel', GEMMA),
  papers: await countWhere(PCOLL),
};
const num = (x) => (x && Number.isFinite(x.n) ? x.n : null);
const line = `${COLL}: ${num(held.passages)} passages (${held.passages.path}), ${num(held.oldVectors)} with a vector (${held.oldVectors.path}), `
  + `${num(held.gemmaVectors)} with ${GEMMA} (${held.gemmaVectors.path}); ${PCOLL}: ${num(held.papers)} papers (${held.papers.path})`;
console.log(line);
recordBatch({ phase: 'count', model: 'firestore', units: 0, unit: 'writes', cap: 1, capUnit: 'count', stopReason: 'complete', library: LIBRARY, note: line });
