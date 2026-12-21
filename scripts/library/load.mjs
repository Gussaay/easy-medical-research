// Load the embedded library into Firestore: papers/{pmcid}, passages/{id} with a
// 768-dimension vector and `servable`, the vector indexes, and libraries/{name}.
//
// v2 (owner, 17 Dec 2026): the load runs under a budget block (maxWrites), stops
// itself at the cap, re-reads agent/library-stop.json before every batch, and
// writes one ledger line per batch. The vector indexes carry the metadata the
// retrieval prefilter uses (`servable`, and `topic`+`servable`), so a search reads
// a bounded slice of the collection instead of the whole of it.
//   OUT=out/library BUDGET=... FIREBASE_SA=... node scripts/library/load.mjs
import { readFileSync, appendFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { call, commit, docId, verifyKept, guardLine, PROJECT } from './gcp.mjs';
import { LIBRARY, TOPICS } from './topic.mjs';
import { budgetFromEnv } from './v2/budget.mjs';
import { checkStop, Stopped } from './v2/stop.mjs';
import { recordBatch } from './v2/ledger.mjs';

const OUT = process.env.OUT || 'out/library';
// The collections this load writes. A v2 corpus goes into its own collections so
// nothing the app serves changes until the app is pointed at them: `passages` and
// `papers` are what the released app reads, and a load into them is a live change
// (docs/STATE.md). COLLECTION=passages-v2 PAPERS_COLLECTION=papers-v2 is the
// versioned load; the defaults keep the old behaviour for a deliberate promotion.
const COLL = process.env.COLLECTION || 'passages';
const PCOLL = process.env.PAPERS_COLLECTION || 'papers';
const BUDGET = budgetFromEnv('load');
const MAX = Number(BUDGET.maxWrites);
const DIMS = 768;
const BATCH = 200;
const papers = JSON.parse(readFileSync(`${OUT}/papers.json`, 'utf8')).papers;
const rows = gunzipSync(readFileSync(`${OUT}/passages.jsonl.gz`)).toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const ids = JSON.parse(readFileSync(`${OUT}/embeddings.ids.json`, 'utf8'));
const vecs = new Float32Array(readFileSync(`${OUT}/embeddings.f32`).buffer.slice(0));
const at = new Map(ids.map((id, i) => [id, i]));
if (ids.length < rows.length && !process.env.ALLOW_PARTIAL) {
  console.log(`Only ${ids.length} of ${rows.length} passages are embedded yet; finish the embeddings first.`);
  process.exit(1);
}

// 1. Vector indexes: the plain one, and the two the prefilter needs.
//    A filtered vector search needs the filtered field as a prefix of the index.
const IX = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/collectionGroups/${COLL}/indexes`;
const VECTOR = { fieldPath: 'embedding', vectorConfig: { dimension: DIMS, flat: {} } };
// A filtered vector search needs the filtered field as a prefix of the index.
//  topic+embedding             the cost prefilter, usable on a corpus that has no servable field yet
//  servable+embedding          the licence switch (open mode)
//  topic+servable+embedding    both filters on a switched corpus
for (const fields of [
  [VECTOR],
  [{ fieldPath: 'topic', order: 'ASCENDING' }, VECTOR],
  [{ fieldPath: 'servable', order: 'ASCENDING' }, VECTOR],
  [{ fieldPath: 'topic', order: 'ASCENDING' }, { fieldPath: 'servable', order: 'ASCENDING' }, VECTOR],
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
  ...papers.filter((p) => !ONLY || ONLY.has(p.id)).map((p) => ({ path: `${PCOLL}/${p.id}`, data: { ...p, library: LIBRARY } })),
  ...rows.filter((r) => at.has(r.id) && (!ONLY || ONLY.has(r.paperId))).map((r) => {
    const i = at.get(r.id);
    return { path: `${COLL}/${docId(r.id)}`, data: { pid: r.id, paperId: r.paperId, library: LIBRARY, topic: r.topic, section: r.section, sectionType: r.sectionType, text: r.text, words: r.words, licence: r.licence, servable: r.servable !== false, translate: r.translate, embedding: vecs.subarray(i * DIMS, (i + 1) * DIMS) } };
  }),
];
let n = ONLY ? 0 : from;
const cap = ONLY ? writes.length : Math.min(writes.length, from + MAX);
let stopReason = '';
let guarded = false;
while (n < cap) {
  try { checkStop(); } catch (e) {
    if (e instanceof Stopped) { stopReason = `kill switch: ${e.reason}`; break; }
    throw e;
  }
  const chunk = writes.slice(n, Math.min(n + BATCH, cap));
  const r = await commit(chunk);
  if (!r.ok) { console.log(`commit failed at ${n}: ${r.status} ${r.msg}`); stopReason = 'commit failed'; break; }
  n += chunk.length;
  // One document read back after the first batch: the corpus fields this write did not
  // name have to still be there. Damage becomes one batch instead of a collection.
  if (!guarded) {
    const g = await verifyKept(chunk[0].path, ['pid', 'paperId', 'text']);
    console.log(guardLine(g));
    if (!g.ok) { stopReason = 'write lost fields'; process.exitCode = 1; break; }
    guarded = true;
  }
  // one ledger line per batch, committed
  recordBatch({ phase: 'load', model: 'firestore', units: chunk.length, unit: 'writes', cap: MAX, capUnit: 'writes', stopReason: '', library: LIBRARY });
  if (n % 2000 < BATCH) console.log(`loaded ${n}/${writes.length}`);
}
const atCap = !ONLY && from + MAX < writes.length && n >= cap;
if (atCap && !stopReason) stopReason = `cap reached: maxWrites ${MAX}`;
const loaded = ONLY ? from + n : n;
const total = ONLY ? from + writes.length : writes.length;
const complete = loaded >= total;
await commit([{ path: `libraries/${LIBRARY}`, data: { library: LIBRARY, collection: COLL, papersCollection: PCOLL, topics: TOPICS, papers: papers.length, passages: rows.length, embedded: ids.length, loaded, total, complete, stopReason, at: new Date() } }]);
recordBatch({ phase: 'load', model: 'firestore', units: 0, unit: 'writes', cap: MAX, capUnit: 'writes', stopReason: stopReason || (complete ? 'complete' : 'paused'), library: LIBRARY });
console.log(JSON.stringify({ loaded: n, total: writes.length, complete, stopReason: stopReason || (complete ? 'complete' : 'paused') }));
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `complete=${complete}\n`);
if (atCap) console.log('The write cap is reached: a normal stop. The next run carries on from the checkpoint.');
