// Write one growth batch into Firestore, a day's share at a time (owner, 22 Dec 2026:
// "batches accumulate, and any batch is written regularly to use the free quota").
//
// The batch (grow.yml's artifact) holds the whole new corpus and every vector in
// corpus order. The new part is every passage whose id is not in the live release's
// vector store. Each day this writes up to CAP documents (default 15,000, the library
// cap under the 20,000 free writes): papers first, then passages, each passage whole
// (text, fields, Gemma vector, embedModel) in one write. Nothing is searched from
// Firestore any more, so a half-written batch changes nothing users see: the batch goes
// live only when the index is rebuilt from it, and the index guard then proves the two
// match.
//
// Progress lives in one document, libraryGrowth/<batch> { next, total, papersDone }
// (1 read and 1 write a run), so a run that stops resumes where it ended.
//   OUT=out/library LIVE_IDS=out/store/gemma.ids.json BATCH=batch-1 CAP=15000 FIREBASE_SA=... node scripts/library/load-grow.mjs
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { call, commit, docId } from './gcp.mjs';
import { passageFields, paperFields } from './v2/schema.mjs';
import { parseJsonl, gzipJsonl } from '../../agent-functions/core/jsonl.js';

const OUT = process.env.OUT || 'out/library';
const BATCH = process.env.BATCH;
// PAID=1 (phase 1, Dr Qusay's yes on the paid tier): no free-tier cap on one run.
const PAID = process.env.PAID === '1';
const CAP = PAID ? Number(process.env.CAP || 1200000) : Math.min(Number(process.env.CAP || 15000), 15000);
const POOL = Math.max(1, Number(process.env.WRITE_POOL) || 1);
const LIBRARY = 'child-core-v1';
const MODEL = 'embeddinggemma-300m';
const DIMS = 768;
if (!BATCH) { console.log('BATCH is not set'); process.exit(1); }

const live = new Set(JSON.parse(readFileSync(process.env.LIVE_IDS, 'utf8')).ids);
const rows = parseJsonl(gunzipSync(readFileSync(`${OUT}/passages.jsonl.gz`)));
const papers = new Map(JSON.parse(readFileSync(`${OUT}/papers.json`, 'utf8')).papers.map((p) => [p.id, p]));
// SHARDS_DIR (phase 1): the vectors are in checkpoint folders (<dir>/*/gemma.ids.json),
// too big for one file; only their ids are read, to prove every new passage has one.
let vecs = null;
let at;
if (process.env.SHARDS_DIR) {
  if (process.env.WITH_VECTORS === '1') { console.log('WITH_VECTORS=1 needs one gemma.f32, not SHARDS_DIR'); process.exit(1); }
  at = new Map();
  for (const d of readdirSync(process.env.SHARDS_DIR)) {
    const f = join(process.env.SHARDS_DIR, d, 'gemma.ids.json');
    if (!existsSync(f)) continue;
    for (const id of JSON.parse(readFileSync(f, 'utf8')).ids) at.set(id, -1);
  }
} else {
  const meta = JSON.parse(readFileSync(`${OUT}/gemma.ids.json`, 'utf8'));
  const vb = readFileSync(`${OUT}/gemma.f32`);
  vecs = new Float32Array(vb.buffer, vb.byteOffset, vb.byteLength / 4);
  at = new Map(meta.ids.map((id, i) => [id, i]));
}

const fresh = rows.map((r, seq) => ({ r, seq })).filter(({ r }) => !live.has(r.id));
const freshPapers = [...new Set(fresh.map(({ r }) => r.paperId))];
const noVec = fresh.filter(({ r }) => !at.has(r.id)).length;
console.log(`BATCH ${JSON.stringify({ batch: BATCH, newPapers: freshPapers.length, newPassages: fresh.length, withoutVector: noVec, cap: CAP })}`);
if (noVec) { console.log('stopping: some new passages have no Gemma vector'); process.exit(1); }

// Every unit of work in a fixed order: papers, then passages.
const work = [...freshPapers.map((id) => ({ kind: 'paper', id })), ...fresh.map((x) => ({ kind: 'passage', ...x }))];
const STATE = `libraryGrowth/${BATCH}`;
const st = await call('GET', `/documents/${STATE}`);
const next = st.ok ? Number(st.j.fields?.next?.integerValue || 0) : 0;
if (next >= work.length) { console.log(`DONE ${JSON.stringify({ batch: BATCH, written: next, of: work.length, finished: true })}`); process.exit(0); }
const slice = work.slice(next, next + CAP);
console.log(`PLAN ${JSON.stringify({ from: next, writes: slice.length, of: work.length })}`);

const docFor = (w) => {
  if (w.kind === 'paper') {
    const p = papers.get(w.id) || { id: w.id };
    return { path: `papers/${w.id}`, data: { ...p, ...paperFields(p), library: LIBRARY, collection: 'passages', servable: p.servable !== false, writtenAt: new Date(), growthBatch: BATCH } };
  }
  const { r, seq } = w;
  const p = papers.get(r.paperId) || {};
  const k = at.get(r.id);
  if (process.env.WITH_VECTORS === '1' && !(k >= 0)) throw new Error(`no vector for ${r.id}`);
  return {
    path: `passages/${docId(r.id)}`,
    data: {
      ...passageFields(p, r),
      pid: r.id, paperId: r.paperId, library: LIBRARY, seq, topic: r.topic || null, section: r.section || null, sectionType: r.sectionType || null,
      text: r.text, words: r.words || null, licence: r.licence || p.licence || null, servable: r.servable !== false, translate: r.translate !== false,
      // The vector itself stays in the private library release, not in Firestore (owner,
      // 23 Dec: storage under the free 1 GB). WITH_VECTORS=1 writes it as before.
      writtenAt: new Date(), embedded: true, embedModel: MODEL, ...(process.env.WITH_VECTORS === '1' ? { embeddingGemma: vecs.subarray(k * DIMS, (k + 1) * DIMS) } : {}), growthBatch: BATCH,
    },
  };
};

let written = 0;
let failed = false;
const saveState = (n) => commit([{ path: STATE, data: { next: n, total: work.length, papers: freshPapers.length, passages: fresh.length, at: new Date() } }]);
// Chunks of POOL x 100 written side by side; progress is saved after each whole chunk
// (every ~20,000 on a paid run), so a stopped run resumes with at most one chunk again.
const CHUNK = POOL * 100;
const t0 = Date.now();
let lastSave = 0;
for (let c = 0; c < slice.length && !failed; c += CHUNK) {
  const parts = [];
  for (let i = c; i < Math.min(c + CHUNK, slice.length); i += 100) parts.push([i, slice.slice(i, i + 100)]);
  const res = await Promise.all(parts.map(async ([i, part]) => {
    let r;
    for (let t = 0; t < 4; t += 1) {
      r = await commit(part.map(docFor));
      if (r.ok) break;
      await new Promise((ok) => setTimeout(ok, 2000 * 2 ** t));
    }
    if (!r.ok) console.log(`commit failed at ${next + i}: ${r.status} ${r.msg}`);
    return r.ok;
  }));
  if (res.every(Boolean)) written += parts.reduce((n, [, p]) => n + p.length, 0); else failed = true;
  if (PAID && written - lastSave >= 20000) {
    await saveState(next + written);
    lastSave = written;
    console.log(`progress: ${next + written} of ${work.length} in ${Math.round((Date.now() - t0) / 1000)} s`);
  }
}
const done = next + written;
await saveState(done);
console.log(`DONE ${JSON.stringify({ batch: BATCH, written, next: done, of: work.length, finished: done >= work.length })}`);
process.exit(written === slice.length ? 0 : 1);
