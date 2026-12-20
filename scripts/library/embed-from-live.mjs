// Library v2: rebuild the build workspace from the collection.
//
// The collection is the record of what the library holds; the artifact is a cache.
// When the cache is gone - a run that died and whose artifact expired, a fresh
// checkout, a machine that never had it - this reads the library back out of
// Firestore into the files embed, load and the smoke expect:
//
//   papers.json            the papers, from papers-v2
//   passages.jsonl.gz      every passage, in its original corpus order (`seq`)
//   embeddings.ids.json    the embedded passage ids, in the same order
//   embeddings.f32         their vectors, same order
//   embeddings.w<k>.*      one checkpoint per key, as the prefix that key reached
//   progress.json          how far the embed got
//
// The order matters. Each key embeds its own slice of the corpus in corpus order,
// so what a key has embedded is a prefix of its slice; rebuilding in `seq` order
// makes the rebuilt checkpoints true prefixes, and the next embed continues from
// where it stopped instead of re-embedding work that is already paid for. Without
// that, a rebuild in document-id order would scatter each key's work and the next
// run would spend a day's quota embedding passages the library already holds.
//
//   OUT=out/library FIREBASE_SA=... COLLECTION=passages-v2 node scripts/library/embed-from-live.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { call, fromFs, PROJECT } from './gcp.mjs';
import { LIBRARY } from './topic.mjs';

const OUT = process.env.OUT || 'out/library';
const COLL = process.env.COLLECTION || 'passages-v2';
const PCOLL = process.env.PAPERS_COLLECTION || 'papers-v2';
const DIMS = 768;
// The number of keys the corpus was embedded with is recorded by the load step in
// libraries/<library>; a reshard needs a fresh embed (embed.mjs refuses to resume
// checkpoints written for a different number of workers), so guessing is not an
// option. EMBED_WORKERS overrides for a test.
let WORKERS = Number(process.env.EMBED_WORKERS || 0);
const log = (...a) => console.log(...a);
mkdirSync(OUT, { recursive: true });

/** Every document in a collection, paged. The list endpoint orders by document id. */
async function listAll(collection) {
  const out = [];
  let token = '';
  for (;;) {
    const path = `/documents/${collection}?pageSize=300${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`;
    const r = await call('GET', path);
    if (!r.ok) throw new Error(`list ${collection}: ${r.status} ${r.msg}`);
    for (const d of r.j.documents || []) {
      const fields = Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, fromFs(v)]));
      if (fields.library !== LIBRARY) continue;
      out.push(fields);
    }
    token = r.j.nextPageToken || '';
    if (!token) break;
  }
  return out;
}

if (!WORKERS) {
  const libDoc = await call('GET', `/documents/libraries/${LIBRARY}`);
  const lib = libDoc.ok ? Object.fromEntries(Object.entries(libDoc.j.fields || {}).map(([k, v]) => [k, v.integerValue ?? v.stringValue])) : {};
  WORKERS = Number(lib.workers) || 0;
}
if (!WORKERS) { log('libraries/' + LIBRARY + ' does not say how many workers embedded this corpus; pass EMBED_WORKERS.'); process.exit(1); }

const papers = await listAll(PCOLL);
const passages = await listAll(COLL);
if (!passages.length) { log('the collection is empty for this library: nothing to rebuild.'); process.exit(1); }
log(`${papers.length} papers and ${passages.length} passages read back from ${COLL}.`);

// Corpus order, as it was written.
const ordered = passages.slice().sort((a, b) => Number(a.seq) - Number(b.seq));
const gaps = ordered.filter((p, i) => Number(p.seq) !== i).length;
if (gaps) log(`${gaps} passages do not sit at their seq (a partial write?): keeping seq order anyway.`);

const rows = ordered.map((p) => ({
  id: p.pid, paperId: p.paperId, text: p.text, words: p.words, section: p.section, sectionType: p.sectionType,
  topic: p.topic, licence: p.licence, servable: p.servable !== false, translate: p.translate !== false,
}));
writeFileSync(`${OUT}/passages.jsonl.gz`, gzipSync(rows.map((r) => `${JSON.stringify(r)}\n`).join('')));
writeFileSync(`${OUT}/papers.json`, JSON.stringify({ library: LIBRARY, built: new Date().toISOString(), rebuiltFrom: COLL, papers }, null, 0));

// Vectors, in the same order.
const vecs = new Float32Array(rows.length * DIMS);
const ids = [];
ordered.forEach((p, i) => {
  const v = Array.isArray(p.embedding) ? p.embedding : [];
  if (v.length !== DIMS) return;
  vecs.set(Float32Array.from(v), i * DIMS);
  ids.push(p.pid);
});
writeFileSync(`${OUT}/embeddings.f32`, Buffer.from(vecs.buffer, 0, rows.length * DIMS * 4));
writeFileSync(`${OUT}/embeddings.ids.json`, JSON.stringify(ids));

// One checkpoint per key, as the prefix of its slice that the collection holds.
//
// A prefix, not the whole slice: embed.mjs resumes at `ids.length` and treats what
// it is given as done, so a checkpoint that listed a passage without a vector would
// declare the corpus complete with zero vectors in it - a library that looks built
// and answers nothing. The first passage in the slice with no vector ends the
// prefix, which is exactly where that key stopped.
const embeddedSet = new Set(ids);
for (let k = 0; k < WORKERS; k += 1) {
  const mine = ordered.map((_, i) => i).filter((i) => i % WORKERS === k);
  const prefix = [];
  for (const i of mine) {
    if (!embeddedSet.has(ordered[i].pid)) break;
    prefix.push(i);
  }
  writeFileSync(`${OUT}/embeddings.w${k}.json`, JSON.stringify({ worker: k, of: WORKERS, ids: prefix.map((i) => ordered[i].pid) }));
  const mineVecs = new Float32Array(prefix.length * DIMS);
  prefix.forEach((row, j) => mineVecs.set(vecs.subarray(row * DIMS, (row + 1) * DIMS), j * DIMS));
  writeFileSync(`${OUT}/embeddings.w${k}.f32`, Buffer.from(mineVecs.buffer));
  if (prefix.length < mine.length) log(`worker ${k}: ${prefix.length} of ${mine.length} in its slice carry a vector; resuming there.`);
}

const complete = ids.length >= rows.length;
writeFileSync(`${OUT}/progress.json`, JSON.stringify({
  library: LIBRARY, embedded: ids.length, of: rows.length, complete, rebuiltFrom: COLL, at: new Date().toISOString(),
}, null, 1));
log(JSON.stringify({ papers: papers.length, passages: rows.length, embedded: ids.length, complete, workers: WORKERS }));
