// One walk of the new kind, and the metric before and after it, so the fix is proved by
// the bill rather than by the code. Reads only what the walk needs.
import { walk } from './walk.mjs';
import { call } from './gcp.mjs';

const COLL = process.env.COLLECTION || 'passages';
const t0 = Date.now();
let withText = 0;
const { docs, pages } = await walk(COLL, {
  onPage: (page) => {
    for (const d of page) {
      const f = d.fields || {};
      if (f.text?.stringValue) withText += 1;
    }
  },
});
const ms = Date.now() - t0;
console.log(`WALK ${JSON.stringify({ collection: COLL, documents: docs, pages, withText, ms })}`);

// The same collection's count by aggregation, for comparison: this should be about one
// read per thousand documents.
const r = await call('POST', '/documents:runAggregationQuery', {
  structuredAggregationQuery: { structuredQuery: { from: [{ collectionId: COLL }] }, aggregations: [{ count: {} }] },
});
const af = ((Array.isArray(r.j) ? r.j : [])[0] || {})?.result?.aggregateFields;
const c = Array.isArray(af) ? (af[0]?.count ?? af[0]) : (af?.count ?? af);
console.log(`AGGREGATE ${JSON.stringify({ ok: r.ok, status: r.status, count: c?.integerValue ?? c?.doubleValue ?? null, why: r.ok ? '' : String(r.msg || '').slice(0, 200) })}`);
