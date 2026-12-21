// Put the EmbeddingGemma vectors into Firestore, in their own field, and flip the
// pointer only when the count says the write finished.
//
// The old field is never touched. `embedding` keeps the gemini-embedding-001
// vectors it has, `embeddingGemma` gets the new ones, and `embedModel` on every
// document says which model made the vector beside it. That is the whole guard: a
// 768-dimension vector from a different model is accepted by Firestore without an
// error, so the only defence against a mixed index is a field that says what it is
// and a query path that refuses a mismatch.
//
//   OUT=out/library FIREBASE_SA=... node scripts/library/load-gemma.mjs
//   OUT=out/library FIREBASE_SA=... node scripts/library/load-gemma.mjs --flip
//
// --flip is one commit: libraries/{library}.embedField = embeddingGemma and
// .embedModel = embeddinggemma-300m. It refuses unless the count of documents that
// carry embeddingGemma equals the number of passages in the corpus, so a partial
// write cannot be flipped on.
import { readFileSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { call, commit, docId, fsValue, PROJECT } from './gcp.mjs';
import { budgetFromEnv } from './v2/budget.mjs';
import { checkStop } from './v2/stop.mjs';
import { recordBatch } from './v2/ledger.mjs';
import { verifyKept, guardLine } from './v2/writelock.mjs';

const OUT = process.env.OUT || 'out/library';
const LIBRARY = process.env.LIBRARY_ID || 'child-core-v2';
const BUDGET = budgetFromEnv('loadbatch');
const COLL = process.env.COLLECTION || 'passages-v2';
const MODEL = 'embeddinggemma-300m';
const DIMS = 768;
const BATCH = Number(process.env.BATCH || 200);
const CHECK = 300;
const MAX = Number(BUDGET.maxWrites) || 80000;
const FLIP = process.argv.includes('--flip');

const rows = gunzipSync(readFileSync(`${OUT}/passages.jsonl.gz`)).toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const ids = JSON.parse(readFileSync(`${OUT}/gemma.ids.json`, 'utf8')).ids;
const vecs = new Float32Array(readFileSync(`${OUT}/gemma.f32`).buffer.slice(0));
const at = new Map(ids.map((id, i) => [id, i]));
if (vecs.length !== ids.length * DIMS) throw new Error(`${ids.length} ids but ${vecs.length} floats: the checkpoint is not ${DIMS}-dimensional`);

/** Which of these documents already carry embeddingGemma. Masked, so the answer is a boolean and not 24 MB of vectors. */
async function alreadyDone(paths) {
  const have = new Set();
  for (let i = 0; i < paths.length; i += CHECK) {
    const names = paths.slice(i, i + CHECK).map((p) => `projects/${PROJECT}/databases/(default)/documents/${p}`);
    const r = await call('POST', '/documents:batchGet', { documents: names, mask: { fieldPaths: ['embedModel'] } });
    if (!r.ok) throw new Error(`batchGet ${r.status} ${r.msg}`);
    for (const row of Array.isArray(r.j) ? r.j : []) {
      const f = row.found?.fields || {};
      if (f.embedModel?.stringValue === MODEL) have.add(row.found.name.split('/documents/')[1]);
    }
  }
  return have;
}

/** A count that the ledger can be read against later, by the same rules as the load. */
async function countWhere(collection, field, value) {
  const base = { from: [{ collectionId: collection }] };
  if (field) base.where = { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: fsValue(value) } };
  const agg = await call('POST', '/documents:runAggregationQuery', { structuredAggregationQuery: { structuredQuery: base, aggregations: [{ count: {} }] } });
  if (agg.ok) {
    const af = ((Array.isArray(agg.j) ? agg.j : [])[0] || {})?.result?.aggregateFields;
    const c = Array.isArray(af) ? (af[0]?.count ?? af[0]) : (af?.count ?? af);
    const n = Number(c?.integerValue ?? c?.doubleValue ?? NaN);
    if (Number.isFinite(n)) return { n, path: 'aggregation' };
  }
  let total = 0, offset = 0;
  for (;;) {
    const r = await call('POST', '/documents:runQuery', { structuredQuery: { ...base, select: { fields: [{ fieldPath: '__name__' }] }, limit: 300, offset } });
    if (!r.ok) return { n: null, path: 'paged', why: `${r.status} ${r.msg}` };
    const docs = (Array.isArray(r.j) ? r.j : []).filter((x) => x.document);
    total += docs.length;
    if (docs.length < 300) break;
    offset += 300;
  }
  return { n: total, path: 'paged' };
}

const before = {
  passages: await countWhere(COLL),
  oldVectors: await countWhere(COLL, 'embedded', true),
  newVectors: await countWhere(COLL, 'embedModel', MODEL),
};
console.log(`before: ${before.passages.n} passages, ${before.oldVectors.n} with the old vector, ${before.newVectors.n} with ${MODEL}`);

if (!FLIP) {
  const paths = ids.map((id) => `${COLL}/${docId(id)}`);
  const done = await alreadyDone(paths);
  let written = 0;
  let guarded = false;
  for (let i = 0; i < ids.length; i += BATCH) {
    checkStop();
    const chunk = [];
    for (let j = i; j < Math.min(i + BATCH, ids.length); j += 1) {
      const path = paths[j];
      if (done.has(path)) continue;
      const k = at.get(ids[j]);
      chunk.push({
        path,
        data: {
          embedModel: MODEL, embedDims: DIMS, embeddedGemma: true, embeddedGemmaAt: new Date(),
          embeddingGemma: vecs.subarray(k * DIMS, (k + 1) * DIMS),
        },
      });
    }
    if (!chunk.length) continue;
    if (written >= MAX) { console.log(`stop at maxWrites ${MAX}`); break; }
    const r = await commit(chunk, { mask: ['embedModel', 'embedDims', 'embeddedGemma', 'embeddedGemmaAt', 'embeddingGemma'] });
    if (!r.ok) { console.log(`commit failed at ${i}: ${r.status} ${r.msg}`); process.exitCode = 1; break; }
    written += chunk.length;
    // Read one document back before trusting the write path. A write without an updateMask
    // replaces the whole document, and Firestore answers 200 while the text disappears.
    if (!guarded) {
      const g = await verifyKept(chunk[0].path, ['pid', 'paperId', 'text', 'servable'], call);
      console.log(guardLine(g));
      if (!g.ok) { console.log('stopping: the write lost fields, so the rest of the corpus would too'); process.exitCode = 1; break; }
      guarded = true;
    }
    recordBatch({ phase: 'loadgemma', model: 'firestore', units: chunk.length, unit: 'vectors', cap: MAX, capUnit: 'writes', stopReason: '', library: LIBRARY, note: `field embeddingGemma, model ${MODEL}` });
    if (written % 2000 < BATCH) console.log(`wrote ${written} vectors`);
  }
  const after = await countWhere(COLL, 'embedModel', MODEL);
  recordBatch({
    phase: 'loadgemma', model: 'firestore', units: 0, unit: 'writes', cap: MAX, capUnit: 'writes', stopReason: 'complete', library: LIBRARY,
    note: `before ${before.passages.n} passages / ${before.oldVectors.n} old vectors / ${before.newVectors.n} ${MODEL}; wrote ${written}; after ${after.n} ${MODEL} (${after.path}) of ${rows.length} in the corpus`,
  });
  console.log(JSON.stringify({ wrote: written, after: after.n, corpus: rows.length, complete: after.n === rows.length }));
  process.exit(0);
}

// --flip: the pointer moves, once, and only on a count that matches the corpus.
const held = await countWhere(COLL, 'embedModel', MODEL);
if (held.n === null || held.n < rows.length) {
  console.log(`refusing to flip: ${held.n} of ${rows.length} passages carry ${MODEL} (${held.path})`);
  process.exit(1);
}
const r = await commit([{
  path: `libraries/${LIBRARY}`,
  data: { embedField: 'embeddingGemma', embedModel: MODEL, embedDims: DIMS, embedFlippedAt: new Date() },
}], { mask: 'all' });
if (!r.ok) { console.log(`flip failed: ${r.status} ${r.msg}`); process.exit(1); }
recordBatch({
  phase: 'flip', model: 'firestore', units: 1, unit: 'pointer', cap: 1, capUnit: 'pointer', stopReason: 'complete', library: LIBRARY,
  note: `libraries/${LIBRARY}.embedField = embeddingGemma, embedModel ${MODEL}, ${held.n} of ${rows.length} passages carry it`,
});
console.log(JSON.stringify({ flipped: true, embedField: 'embeddingGemma', embedModel: MODEL, counted: held.n }));
