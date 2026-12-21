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
    const key = (fields) => fields.map((f) => (f.vectorConfig ? `${f.fieldPath}:vector` : f.fieldPath)).sort().join('+');
    const have = new Set(indexes.filter((i) => (i.fields || []).some((f) => f.fieldPath === field && f.vectorConfig)).map((i) => key(i.fields || [])));
    if (LIST_ONLY) { console.log(`VECTORINDEX ${coll}.${field} present shapes: ${[...have].join(' | ') || 'none'}`); continue; }
    // Mirror every index that searches `embedding`, with the field swapped. A plain
    // vector index answers an unfiltered findNearest; the app's search filters on
    // `servable` and sometimes `topic`, and those need the composite forms too, so the
    // exact field list of the working indexes is copied rather than guessed.
    const shapes = [];
    for (const idx of indexes) {
      const fields = idx.fields || [];
      const vec = fields.find((f) => f.vectorConfig);
      if (!vec || vec.fieldPath === field) continue;
      shapes.push(fields.map((f) => (f.vectorConfig ? { fieldPath: field, vectorConfig: { dimension: DIMS, flat: {} } } : f)));
    }
    if (!shapes.some((f) => f.length === 1)) shapes.unshift([{ fieldPath: field, vectorConfig: { dimension: DIMS, flat: {} } }]);
    for (const fields of shapes) {
      const label = fields.map((f) => f.vectorConfig ? `${f.fieldPath}:vector` : f.fieldPath).join('+');
      if (have.has(key(fields))) { console.log(`VECTORINDEX ${coll}.${label} present`); continue; }
      const r = await call('POST', `${BASE}/${coll}/indexes`, { queryScope: 'COLLECTION', fields });
      if (!r.ok) { console.log(`CREATE FAILED ${coll}.${label}: ${r.status} ${r.msg} ${JSON.stringify(r.j || {}).slice(0, 300)}`); continue; }
      console.log(`VECTORINDEX ${coll}.${label} creating: ${String(r.j?.name || '').split('/').pop()}`);
    }
  }
}
