// A findNearest query needs a vector index on the field it searches. The app has one on
// `embedding`; nothing has ever searched `embeddingGemma`, so it has none, and every
// question comes back 400 "Missing vector index configuration" until one exists.
//
//   FIREBASE_SA=... node scripts/library/vector-index.mjs            # list and create if missing
//   FIREBASE_SA=... node scripts/library/vector-index.mjs --list     # list only
import { call } from './gcp.mjs';

const PROJECT = process.env.PROJECT || 'easy-medical-research';
const COLLECTIONS = (process.env.COLLECTIONS || 'passages').split(',').map((s) => s.trim()).filter(Boolean);
const FIELDS = (process.env.VECTOR_FIELDS || 'embeddingGemma').split(',').map((s) => s.trim()).filter(Boolean);
const DIMS = Number(process.env.DIMS || 768);
const LIST_ONLY = process.argv.includes('--list');
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/collectionGroups`;

const describe = (idx) => (idx.fields || []).map((f) => f.vectorConfig ? `${f.fieldPath}:vector(${f.vectorConfig.dimension})` : f.fieldPath).join('+') || '(no fields)';

for (const coll of COLLECTIONS) {
  const list = await call('GET', `${BASE}/${coll}/indexes`);
  if (!list.ok) { console.log(`LIST FAILED ${coll}: ${list.status} ${list.msg} ${JSON.stringify(list.j || {}).slice(0, 200)}`); continue; }
  const indexes = list.j.indexes || [];
  console.log(`INDEXLIST ${coll} ${JSON.stringify(indexes.map((i) => ({ name: i.name, state: i.state, fields: describe(i) })))}`);
  for (const field of FIELDS) {
    const has = indexes.some((i) => (i.fields || []).some((f) => f.fieldPath === field && f.vectorConfig));
    if (has) { console.log(`VECTORINDEX ${coll}.${field} present`); continue; }
    if (LIST_ONLY) { console.log(`VECTORINDEX ${coll}.${field} MISSING`); continue; }
    const body = { queryScope: 'COLLECTION', fields: [{ fieldPath: field, vectorConfig: { dimension: DIMS, flat: {} } }] };
    const r = await call('POST', `${BASE}/${coll}/indexes`, body);
    if (!r.ok) { console.log(`CREATE FAILED ${coll}.${field}: ${r.status} ${r.msg} ${JSON.stringify(r.j || {}).slice(0, 300)}`); continue; }
    console.log(`VECTORINDEX ${coll}.${field} creating: ${JSON.stringify({ name: r.j?.name, done: r.j?.done })}`);
  }
}
