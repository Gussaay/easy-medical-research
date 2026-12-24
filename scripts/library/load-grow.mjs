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
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { call, commit, docId } from './gcp.mjs';
import { passageFields, paperFields } from './v2/schema.mjs';
import { parseJsonl, gzipJsonl } from '../../agent-functions/core/jsonl.js';

const OUT = process.env.OUT || 'out/library';
const BATCH = process.env.BATCH;
const CAP = Math.min(Number(process.env.CAP || 15000), 15000);
const LIBRARY = 'child-core-v1';
const MODEL = 'embeddinggemma-300m';
const DIMS = 768;
if (!BATCH) { console.log('BATCH is not set'); process.exit(1); }

const live = new Set(JSON.parse(readFileSync(process.env.LIVE_IDS, 'utf8')).ids);
const rows = parseJsonl(gunzipSync(readFileSync(`${OUT}/passages.jsonl.gz`)));
const papers = new Map(JSON.parse(readFileSync(`${OUT}/papers.json`, 'utf8')).papers.map((p) => [p.id, p]));
const meta = JSON.parse(readFileSync(`${OUT}/gemma.ids.json`, 'utf8'));
const vb = readFileSync(`${OUT}/gemma.f32`);
const vecs = new Float32Array(vb.buffer, vb.byteOffset, vb.byteLength / 4);
const at = new Map(meta.ids.map((id, i) => [id, i]));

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
for (let i = 0; i < slice.length; i += 100) {
  const part = slice.slice(i, i + 100);
  const r = await commit(part.map(docFor));
  if (!r.ok) { console.log(`commit failed at ${next + i}: ${r.status} ${r.msg}`); break; }
  written += part.length;
}
const done = next + written;
await commit([{ path: STATE, data: { next: done, total: work.length, papers: freshPapers.length, passages: fresh.length, at: new Date() } }]);
console.log(`DONE ${JSON.stringify({ batch: BATCH, written, next: done, of: work.length, finished: done >= work.length })}`);
process.exit(written === slice.length ? 0 : 1);
