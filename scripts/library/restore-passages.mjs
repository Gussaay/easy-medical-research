// Put the passage text back.
//
// The vector loaders wrote five fields through a commit() with no updateMask, and
// Firestore replaced the whole document: `passages` holds 84,827 vector-only shells with
// no text, no paperId and no section. The text was never lost - it is in the library
// bundle the collection was built from - and the vectors are still in Firestore. This
// writes the two back together, with an explicit field mask so nothing else is touched.
//
//   BUNDLE=out/library FIREBASE_SA=... node scripts/library/restore-passages.mjs --limit 200
//   BUNDLE=out/library FIREBASE_SA=... node scripts/library/restore-passages.mjs
//   ... --verify    read 20 spread across the range back and print what they hold
import { readFileSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { call, commit, docId, PROJECT } from './gcp.mjs';

const BUNDLE = process.env.BUNDLE || 'out/library';
const LIBRARY = process.env.LIBRARY_ID || 'child-core-v1';
const COLL = process.env.COLLECTION || 'passages';
const BATCH = Number(process.env.BATCH || 100);
const LIMIT = Number(process.env.LIMIT || 0);
const OFFSET = Number(process.env.OFFSET || 0);
const VERIFY = process.argv.includes('--verify');
const VECTOR_FIELDS = ['embeddingGemma', 'embedModel', 'embedDims', 'embeddedGemma', 'embeddedGemmaAt'];
const WRITE_FIELDS = ['pid', 'paperId', 'library', 'topic', 'section', 'sectionType', 'text', 'words', 'licence', 'servable', 'translate', 'licenceMode', ...VECTOR_FIELDS];

const path = `${BUNDLE}/passages.jsonl.gz`;
if (!existsSync(path)) { console.log(`no bundle at ${path}`); process.exit(1); }
const rows = gunzipSync(readFileSync(path)).toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
console.log(`bundle ${path}: ${rows.length} rows`);

// `servable` is a cached verdict of servableFor(licence, mode), so the mode has to travel
// with it or the verdict cannot be audited later. The bundle's papers.json records it when
// the build wrote it (child-core-v2 did, child-core-v1 did not); a bundle that never
// carried it gets no field, rather than a mode we invented.
let LICENCE_MODE = null;
try {
  const meta = JSON.parse(readFileSync(`${BUNDLE}/papers.json`, 'utf8'));
  LICENCE_MODE = meta.licenceMode || null;
  console.log(`bundle licenceMode: ${LICENCE_MODE || '(not recorded)'}`);
} catch { console.log('bundle licenceMode: no papers.json to read'); }

const num = (v) => (v?.doubleValue !== undefined ? Number(v.doubleValue) : v?.integerValue !== undefined ? Number(v.integerValue) : null);
function vectorOf(f) {
  const vals = f?.embeddingGemma?.mapValue?.fields?.value?.arrayValue?.values;
  if (!vals || !vals.length) return null;
  const out = new Float32Array(vals.length);
  for (let i = 0; i < vals.length; i += 1) out[i] = num(vals[i]) ?? 0;
  return out;
}

const slice = rows.slice(OFFSET, LIMIT ? OFFSET + LIMIT : undefined);
if (!slice.length) {
  // A shard whose offset lands past the end has nothing to do. Saying so is the whole job:
  // the verify step used to fall over on an empty range and mark a clean run failed.
  console.log(`RESTORE ${JSON.stringify({ collection: COLL, library: LIBRARY, rows: 0, written: 0, withVector: 0, missingDoc: 0, offset: OFFSET, note: 'nothing in this range' })}`);
  process.exit(0);
}
let written = 0, withVector = 0, missingDoc = 0, verified = false;
for (let i = 0; i < slice.length; i += BATCH) {
  const chunkRows = slice.slice(i, i + BATCH);
  const paths = chunkRows.map((r) => `${COLL}/${docId(r.id)}`);
  const names = paths.map((p) => `projects/${PROJECT}/databases/(default)/documents/${p}`);
  const got = await call('POST', '/documents:batchGet', { documents: names, mask: { fieldPaths: VECTOR_FIELDS } });
  if (!got.ok) { console.log(`batchGet failed at ${i}: ${got.status} ${got.msg}`); process.exit(1); }
  const byPath = new Map();
  for (const row of Array.isArray(got.j) ? got.j : []) {
    if (!row.found) continue;
    byPath.set(row.found.name.split('/documents/')[1], row.found.fields || {});
  }
  const writes = [];
  for (let k = 0; k < chunkRows.length; k += 1) {
    const r = chunkRows[k];
    const f = byPath.get(paths[k]);
    if (!f) { missingDoc += 1; continue; }
    const vec = vectorOf(f);
    const data = {
      pid: r.id, paperId: r.paperId, library: LIBRARY,
      topic: r.topic, section: r.section || '', sectionType: r.sectionType || '',
      text: r.text, words: r.words, licence: r.licence || '',
      servable: r.servable !== false, translate: r.translate,
    };
    if (LICENCE_MODE) data.licenceMode = LICENCE_MODE;
    if (vec) {
      data.embeddingGemma = vec;
      data.embedModel = f.embedModel?.stringValue || 'embeddinggemma-300m';
      data.embedDims = num(f.embedDims) ?? vec.length;
      data.embeddedGemma = f.embeddedGemma?.booleanValue ?? true;
      if (f.embeddedGemmaAt?.timestampValue) data.embeddedGemmaAt = new Date(f.embeddedGemmaAt.timestampValue);
      withVector += 1;
    }
    writes.push({ path: paths[k], data });
  }
  if (writes.length) {
    const r = await commit(writes, { mask: WRITE_FIELDS.filter((x) => writes.some((w) => w.data[x] !== undefined)) });
    if (!r.ok) { console.log(`commit failed at ${i}: ${r.status} ${r.msg} ${JSON.stringify(r.j || {}).slice(0, 200)}`); process.exit(1); }
    written += writes.length;
  }
  if (!verified && writes.length) {
    // Read one back before trusting the rest: the last incident was a write that
    // succeeded and dropped what it did not name.
    const back = await call('POST', '/documents:batchGet', { documents: [`projects/${PROJECT}/databases/(default)/documents/${writes[0].path}`] });
    const f = (Array.isArray(back.j) ? back.j : [])[0]?.found?.fields || {};
    const text = f.text?.stringValue || '';
    console.log(`VERIFY-FIRST ${JSON.stringify({ doc: writes[0].path, fields: Object.keys(f).sort(), pid: f.pid?.stringValue ?? null, paperId: f.paperId?.stringValue ?? null, section: f.section?.stringValue ?? null, textChars: text.length, firstLine: text.split('\n')[0].slice(0, 80), hasVector: Boolean(f.embeddingGemma) })}`);
    verified = true;
  }
  if ((i + BATCH) % 2000 < BATCH) console.log(`restored ${written}/${slice.length} (vectors ${withVector}, missing docs ${missingDoc})`);
}
console.log(`RESTORE ${JSON.stringify({ collection: COLL, library: LIBRARY, rows: slice.length, written, withVector, missingDoc, offset: OFFSET })}`);

if (VERIFY) {
  const picks = [];
  for (let k = 0; k < 20; k += 1) picks.push(slice[Math.floor((k + 0.5) * (slice.length / 20))]);
  const names = picks.map((r) => `projects/${PROJECT}/databases/(default)/documents/${COLL}/${docId(r.id)}`);
  const back = await call('POST', '/documents:batchGet', { documents: names });
  const sample = (Array.isArray(back.j) ? back.j : []).map((row) => {
    const f = row.found?.fields || {};
    const text = f.text?.stringValue || '';
    return { doc: row.found?.name?.split('/documents/')[1], pid: f.pid?.stringValue ?? null, paperId: f.paperId?.stringValue ?? null, section: f.section?.stringValue ?? null, textChars: text.length, firstLine: text.split('\n')[0].slice(0, 60), hasVector: Boolean(f.embeddingGemma) };
  });
  const ok = sample.filter((s) => s.textChars > 0 && s.paperId && s.hasVector).length;
  console.log(`SAMPLE ${JSON.stringify({ checked: sample.length, complete: ok })}`);
  for (const s of sample) console.log(`SAMPLE-ROW ${JSON.stringify(s)}`);
  if (ok !== sample.length) { console.log('the sample is not clean: do not call this restored'); process.exitCode = 1; }
}
