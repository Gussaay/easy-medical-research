// Load the embedded library into Firestore: papers/{pmcid}, passages/{id}
// with a 768-dimension vector, the vector indexes, and libraries/{name}.
// Stops after MAX_WRITES (default 19,000, inside Firestore's free 20,000
// writes a day). The owner chose one load on 2026-12-12 (MAX_WRITES high).
//   OUT=out/library FIREBASE_SA=... node scripts/library/load.mjs
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { call, commit, docId, PROJECT } from './gcp.mjs';
import { LIBRARY, TOPIC_TARGETS } from './topic.mjs';

const OUT = process.env.OUT || 'out/library';
const MAX = Number(process.env.MAX_WRITES) || 19000;
const DIMS = 768;
const papers = JSON.parse(readFileSync(`${OUT}/papers.json`, 'utf8')).papers;
const rows = gunzipSync(readFileSync(`${OUT}/passages.jsonl.gz`)).toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const ids = JSON.parse(readFileSync(`${OUT}/embeddings.ids.json`, 'utf8'));
const vecs = new Float32Array(readFileSync(`${OUT}/embeddings.f32`).buffer.slice(0));
const at = new Map(ids.map((id, i) => [id, i]));
if (ids.length < rows.length && !process.env.ALLOW_PARTIAL) {
  console.log(`Only ${ids.length} of ${rows.length} passages are embedded yet; finish the embeddings first.`);
  process.exit(1);
}

// 1. Vector indexes (flat: Firestore's exact nearest-neighbour search)
const IX = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/collectionGroups/passages/indexes`;
for (const fields of [
  [{ fieldPath: 'embedding', vectorConfig: { dimension: DIMS, flat: {} } }],
  [{ fieldPath: 'topic', order: 'ASCENDING' }, { fieldPath: 'embedding', vectorConfig: { dimension: DIMS, flat: {} } }],
]) {
  const r = await call('POST', IX, { queryScope: 'COLLECTION', fields });
  console.log('vector index', fields.map((f) => f.fieldPath).join('+'), r.ok ? 'creating' : r.status === 409 ? 'already there' : `${r.status} ${r.msg}`);
  // Without the index every search fails, so stop here instead of letting the tests wait for hours.
  if (!r.ok && r.status !== 409) { console.log('The account cannot create the vector index (it needs the Cloud Datastore Index Admin role).'); process.exitCode = 1; }
}
if (process.exitCode) process.exit(1);

// 2. Where the last run stopped
const lib = await call('GET', `/documents/libraries/${LIBRARY}`);
const from = lib.ok ? Number(lib.j.fields?.loaded?.integerValue || 0) : 0;
console.log(`starting at write ${from}`);

// ONLY_PAPERS=a,b: write just these papers and their passages (papers added to a loaded library)
const ONLY = process.env.ONLY_PAPERS ? new Set(process.env.ONLY_PAPERS.split(',').filter(Boolean)) : null;
const writes = [
  ...papers.filter((p) => !ONLY || ONLY.has(p.id)).map((p) => ({ path: `papers/${p.id}`, data: { ...p, library: LIBRARY } })),
  ...rows.filter((r) => at.has(r.id) && (!ONLY || ONLY.has(r.paperId))).map((r) => {
    const i = at.get(r.id);
    return { path: `passages/${docId(r.id)}`, data: { pid: r.id, paperId: r.paperId, library: LIBRARY, topic: r.topic, section: r.section, sectionType: r.sectionType, text: r.text, words: r.words, licence: r.licence, translate: r.translate, embedding: vecs.subarray(i * DIMS, (i + 1) * DIMS) } };
  }),
];
let n = ONLY ? 0 : from;
const stop = Math.min(writes.length, from + MAX);
while (n < stop) {
  const chunk = writes.slice(n, Math.min(n + 200, stop));
  const r = await commit(chunk);
  if (!r.ok) { console.log(`commit failed at ${n}: ${r.status} ${r.msg}`); break; }
  n += chunk.length;
  if (n % 2000 < 200) console.log(`loaded ${n}/${writes.length}`);
}
const loaded = ONLY ? from + n : n; const total = ONLY ? from + writes.length : writes.length;
await commit([{ path: `libraries/${LIBRARY}`, data: { library: LIBRARY, topics: Object.keys(TOPIC_TARGETS), papers: papers.length, passages: rows.length, embedded: ids.length, loaded, total, complete: loaded >= total, at: new Date() } }]);
console.log(JSON.stringify({ loaded: n, total: writes.length, complete: n >= writes.length }));
