// Say, on the library document, which field and model its search must use.
//
// The app reads libraries/{id}.embedField and .embedModel. Nothing has ever written
// them for the v1 library, so a search that reads the pointer honestly has nothing to
// read. This writes them once, naming what is already true — the vectors in field
// `embedding` were made by gemini-embedding-001 — and refuses to change a pointer that
// is already set to something else.
//
//   FIREBASE_SA=... node scripts/library/set-pointer.mjs
import { call } from './gcp.mjs';

const LIBRARY = process.env.LIBRARY_ID || 'child-core-v1';
const FIELD = process.env.EMBED_FIELD || 'embedding';
const MODEL = process.env.EMBED_MODEL || 'gemini-embedding-001';

const doc = await call('GET', `/documents/libraries/${LIBRARY}`);
const fields = (doc.ok && doc.j && doc.j.fields) || {};
const current = {
  embedField: fields.embedField?.stringValue || '',
  embedModel: fields.embedModel?.stringValue || '',
  collection: fields.collection?.stringValue || '',
  passages: fields.passages?.integerValue || null,
};
console.log(`libraries/${LIBRARY}: collection ${current.collection}, passages ${current.passages}, embedField ${JSON.stringify(current.embedField)}, embedModel ${JSON.stringify(current.embedModel)}`);

if (current.embedField && current.embedField !== FIELD) {
  console.log(`refusing: the document already names ${current.embedField}; this script only fills a pointer that is absent`);
  process.exit(1);
}
if (current.embedField === FIELD && current.embedModel === MODEL) {
  console.log('nothing to do: the pointer already names this field and model');
  process.exit(0);
}

const r = await call('PATCH', `/documents/libraries/${LIBRARY}?updateMask.fieldPaths=embedField&updateMask.fieldPaths=embedModel&updateMask.fieldPaths=embedFieldAt`, {
  fields: {
    embedField: { stringValue: FIELD },
    embedModel: { stringValue: MODEL },
    embedFieldAt: { timestampValue: new Date().toISOString() },
  },
});
if (!r.ok) { console.log(`write failed: ${r.status} ${r.msg || ''}`); process.exit(1); }
console.log(`libraries/${LIBRARY}.embedField = ${FIELD}, embedModel = ${MODEL}`);
