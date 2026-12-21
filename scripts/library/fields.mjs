// What fields do the passage documents actually carry? The app groups results by
// `paperId`, so a document without one is dropped before it can be shown.
//
//   FIREBASE_SA=... node scripts/library/fields.mjs
import { call, PROJECT } from './gcp.mjs';

const COLL = process.env.COLLECTION || 'passages';
const r = await call('POST', '/documents:runQuery', {
  structuredQuery: { from: [{ collectionId: COLL }], select: { fields: [{ fieldPath: '__name__' }] }, limit: 3 },
});
if (!r.ok) { console.log(`query failed: ${r.status} ${r.msg} ${JSON.stringify(r.j || {}).slice(0, 200)}`); process.exit(1); }
const names = (Array.isArray(r.j) ? r.j : []).filter((x) => x.document).map((x) => x.document.name);
const got = await call('POST', '/documents:batchGet', { documents: names });
if (!got.ok) { console.log(`batchGet failed: ${got.status} ${got.msg}`); process.exit(1); }
for (const row of Array.isArray(got.j) ? got.j : []) {
  const f = row.found?.fields || {};
  console.log(`FIELDS ${JSON.stringify({ doc: row.found?.name?.split('/').pop(), fields: Object.keys(f).sort(), paperId: f.paperId?.stringValue ?? null, pid: f.pid?.stringValue ?? null, hasText: Boolean(f.text?.stringValue), textChars: (f.text?.stringValue || '').length })}`);
}
console.log(`collection ${COLL} project ${PROJECT}`);
