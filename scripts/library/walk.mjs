// Walking and counting a collection without paying for it twice.
//
// Ported from library-v2 (28c3562e, 4996bd08) to research-agent, with the count parser
// corrected (see countAggregate below).
//
// Firestore bills a query for the documents it returns AND for the documents an `offset`
// skips. The paging this repo used - `limit 300, offset 0, 300, 600 ...` - costs the sum
// of the offsets: on 84,827 passages that is 12,057,000 reads for one walk, about $3.62,
// and on 21 Dec 2026 it produced a 188M-read day and a $56 bill.
//
// Rules, for every script in this repo:
//  - never page with `offset`;
//  - a count goes through countAggregate() (about one read per 1,000 documents);
//  - a walk goes through walk() (one read per document, page token), and only when the
//    documents themselves are needed.
import { call } from './gcp.mjs';

/**
 * Read the count out of a runAggregationQuery answer.
 *
 * The REST answer is an array of { result: { aggregateFields }, readTime }, and
 * `aggregateFields` is a MAP keyed by the aggregation's alias. With no alias Firestore
 * names it `field_1`, so reading `.count` (library-v2, and the old load-batch code) finds
 * nothing and reports null even on a 200. That is why walk-proof run 50756073458 printed
 * count:null. We ask for alias `n` and, if a server ever answers with another key, take
 * the only value there is.
 */
export function readCount(j, alias = 'n') {
  const rows = Array.isArray(j) ? j : [j];
  const hit = rows.find((x) => x && x.result && x.result.aggregateFields);
  if (!hit) return null;
  const af = hit.result.aggregateFields;
  const v = af[alias] ?? (Array.isArray(af) ? af[0] : Object.values(af)[0]);
  const n = Number(v?.integerValue ?? v?.doubleValue ?? NaN);
  return Number.isFinite(n) ? n : null;
}

/** A count by the aggregation query. Returns { n, path } or { n: null, why }. */
export async function countAggregate(collection, where = null) {
  const base = { from: [{ collectionId: collection }] };
  if (where) base.where = where;
  const r = await call('POST', '/documents:runAggregationQuery', {
    structuredAggregationQuery: { structuredQuery: base, aggregations: [{ alias: 'n', count: {} }] },
  });
  if (!r.ok) return { n: null, status: r.status, why: `aggregation ${r.status}: ${String(r.msg || '').slice(0, 160)}` };
  const n = readCount(r.j);
  if (n === null) return { n: null, status: r.status, why: `aggregation answered ${r.status} without a count: ${JSON.stringify(r.j).slice(0, 200)}` };
  return { n, status: r.status, path: 'aggregation' };
}

/**
 * Every document in a collection, one page at a time, by page token (list endpoint:
 * one read per document returned, nothing for the skip). `onPage(documents)` is awaited
 * for each page. Returns { docs, pages }.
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
