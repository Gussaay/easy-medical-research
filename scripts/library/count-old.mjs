// What the OLD collections hold, next to the new ones.
//
// The library was told 3,288 papers on 15 December; the v2 collection holds 1,067.
// This counts both sets in Firestore rather than inferring from an artifact, so the
// question "did we lose papers, or did the new pipeline not catch up?" has an answer.
//
//   FIREBASE_SA=... node scripts/library/count-old.mjs
import { call, fsValue } from './gcp.mjs';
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
  let total = 0, offset = 0, pages = 0, lastStatus = 0;
  for (;;) {
    const r = await call('POST', '/documents:runQuery', {
      structuredQuery: { ...base, select: { fields: [{ fieldPath: '__name__' }] }, limit: 300, offset },
    });
    lastStatus = r.status;
    if (!r.ok) return { n: null, path: 'paged', status: r.status, msg: (r.msg || '').slice(0, 200) };
    const docs = (Array.isArray(r.j) ? r.j : []).filter((x) => x.document);
    total += docs.length;
    pages += 1;
    if (docs.length < 300 || pages >= 300) break;
    offset += 300;
  }
  return { n: total, path: 'paged', status: lastStatus, pages };
}


/**
 * How many documents carry a vector in a named field.
 *
 * A vector field cannot be asked about with an equality filter, and the old passages
 * keep theirs in `embedding` rather than in the v2 `embedded` flag, so this asks the
 * unary filter IS_NOT_NULL on that field: present and not null. Paged for the same
 * reason as everything else here, because the aggregation has not answered all day.
 */
async function countHasField(collection, field) {
  const base = {
    from: [{ collectionId: collection }],
    where: { unaryFilter: { field: { fieldPath: field }, op: 'IS_NOT_NULL' } },
  };
  let total = 0, offset = 0, pages = 0, lastStatus = 0;
  for (;;) {
    const r = await call('POST', '/documents:runQuery', {
      structuredQuery: { ...base, select: { fields: [{ fieldPath: '__name__' }] }, limit: 300, offset },
    });
    lastStatus = r.status;
    if (!r.ok) return { n: null, path: 'paged', status: r.status, msg: (r.msg || '').slice(0, 200) };
    const docs = (Array.isArray(r.j) ? r.j : []).filter((x) => x.document);
    total += docs.length;
    pages += 1;
    if (docs.length < 300 || pages >= 400) break;
    offset += 300;
  }
  return { n: total, path: 'paged', status: lastStatus, pages };
}

const oldPapers = await countWhere('papers');
const oldPassages = await countWhere('passages');
const oldVectors = await countHasField('passages', 'embedding');
const v2 = {
  passages: await countWhere(COLL),
  oldVectors: await countWhere(COLL, 'embedded', true),
  gemmaVectors: await countWhere(COLL, 'embedModel', GEMMA),
  papers: await countWhere(PCOLL),
};
const num = (x) => (x && Number.isFinite(x.n) ? x.n : null);
const line = `old papers: ${num(oldPapers)} (${oldPapers.path}); old passages: ${num(oldPassages)} (${oldPassages.path}), ${num(oldVectors)} carrying field embedding (${oldVectors.path})`
  + ` || ${COLL}: ${num(v2.passages)} passages (${v2.passages.path}), ${num(v2.oldVectors)} with a vector (${v2.oldVectors.path}), ${num(v2.gemmaVectors)} with ${GEMMA} (${v2.gemmaVectors.path}); ${PCOLL}: ${num(v2.papers)} papers (${v2.papers.path})`;
console.log(line);
recordBatch({ phase: 'count', model: 'firestore', units: 0, unit: 'writes', cap: 1, capUnit: 'count', stopReason: 'complete', library: LIBRARY, note: line });
