// Is anything in the collection marked not servable? One query per collection, filtered,
// limit 1: the answer is "none" or the first document that is held back. Read-only.
import { call, PROJECT } from './gcp.mjs';

const COLLS = (process.env.COLLECTIONS || 'passages,passages-v2').split(',').map((s) => s.trim()).filter(Boolean);
for (const coll of COLLS) {
  for (const value of [false, true]) {
    const r = await call('POST', '/documents:runQuery', {
      structuredQuery: {
        from: [{ collectionId: coll }],
        where: { fieldFilter: { field: { fieldPath: 'servable' }, op: 'EQUAL', value: { booleanValue: value } } },
        select: { fields: [{ fieldPath: 'pid' }, { fieldPath: 'licence' }] },
        limit: 3,
      },
    });
    if (!r.ok) { console.log(`QUERY FAILED ${coll} servable=${value}: ${r.status} ${r.msg} ${JSON.stringify(r.j || {}).slice(0, 200)}`); continue; }
    const docs = (Array.isArray(r.j) ? r.j : []).filter((x) => x.document);
    console.log(`SERVABLE ${JSON.stringify({ collection: coll, value, found: docs.length, sample: docs.slice(0, 2).map((x) => ({ doc: x.document.name.split('/').pop(), licence: x.document.fields?.licence?.stringValue ?? null })) })}`);
  }
}
