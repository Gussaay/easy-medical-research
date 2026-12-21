// Walking a collection without billing every document twice.
//
// Firestore bills a query for the documents it returns AND for the documents an `offset`
// skips. So the paging this repo used everywhere - `limit 300, offset 0, 300, 600 ...` -
// costs the sum of the offsets, not the number of documents: on 84,827 passages that is
// 12,057,000 reads for one walk, about $3.62, and on 21 Dec 2026 it produced a 188M-read
// day and a $56 bill.
//
// The collection `list` endpoint takes a page token instead of an offset. It bills one
// read per document returned and nothing for the walk itself: the same 84,827 passages
// cost 84,827 reads, 142 times less. Any walk in this repo goes through `walk()` below,
// and any count that does not need the documents goes through the aggregation count,
// which bills about one read per thousand documents.
import { call } from './gcp.mjs';

/** A count, by the aggregation query. Returns { n, path } or { n: null, why }. */
export async function countAggregate(collection, field = null, value = undefined) {
  const base = { from: [{ collectionId: collection }] };
  if (field) base.where = { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: { stringValue: String(value) } } };
  const r = await call('POST', '/documents:runAggregationQuery', {
    structuredAggregationQuery: { structuredQuery: base, aggregations: [{ count: {} }] },
  });
  if (!r.ok) return { n: null, why: `aggregation ${r.status}: ${String(r.msg || '').slice(0, 160)}` };
  // runAggregationQuery answers with one entry per stream and only some carry a result:
  // the first element is usually a readTime with no aggregateFields, so taking [0] finds
  // no count and reports null. Find the entry that actually carries the result.
  const rows = Array.isArray(r.j) ? r.j : [];
  const hit = rows.find((x) => x && x.result) || {};
  const af = hit.result?.aggregateFields;
  const c = Array.isArray(af) ? (af[0]?.count ?? af[0]) : (af?.count ?? af);
  const n = Number(c?.integerValue ?? c?.doubleValue ?? NaN);
  if (!Number.isFinite(n)) return { n: null, why: `aggregation answered ${r.status} without a count: ${JSON.stringify(r.j).slice(0, 200)}` };
  return { n, path: 'aggregation' };
}

/**
 * Every document in a collection, one page at a time, by page token.
 * `onPage(documents)` is awaited for each page; the return is { docs, pages }.
 */
export async function walk(collection, { onPage, pageSize = 300, maxPages = Infinity, label = collection } = {}) {
  let token = null;
  let docs = 0;
  let pages = 0;
  for (;;) {
    const q = new URLSearchParams({ pageSize: String(pageSize) });
    if (token) q.set('pageToken', token);
    const r = await call('GET', `/documents/${collection}?${q.toString()}`);
    if (!r.ok) throw new Error(`list ${label}: ${r.status} ${String(r.msg || '').slice(0, 200)}`);
    const page = r.j?.documents || [];
    docs += page.length;
    pages += 1;
    if (onPage && page.length) await onPage(page);
    token = r.j?.nextPageToken || null;
    if (!token || pages >= maxPages) break;
  }
  return { docs, pages };
}

/** A count by walking, for the rare case where the aggregation is refused and the count is all that is wanted. */
export async function countByWalk(collection) {
  const { docs, pages } = await walk(collection);
  return { n: docs, path: 'walk', pages };
}
