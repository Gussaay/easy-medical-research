// The in-memory index must be the library Firestore serves, in both directions, or it
// must not ship (owner, 21 Dec 2026: "the index is a copy and copies go stale; the build
// fails if it differs", and "a passage edited or removed in Firestore must leave the
// index, and the other way round").
//
// Run by every index build (build-local-index.mjs) and again by every go-live before the
// deploy, so an index built from old files cannot reach the function.
//
// What it proves, and what it costs (aggregation counts bill about 1 read per 1,000
// documents counted, at least 1 each):
//  1. Totals: documents in `passages` == rows in the index (~85 reads). A passage added
//     to Firestore and not to the index, or removed from Firestore and not from the
//     index, changes this number.
//  2. Gemma totals: documents with embedModel == embeddinggemma-300m == rows (~85 reads).
//  3. Servable: documents with servable == false == the index's (~1-85 reads).
//  4. Per paper, both directions: for every paper the index holds, its passage count in
//     Firestore equals the index's (one aggregation per paper, ~3,650 reads). An add in
//     one paper and a removal in another cancel out in (1) but not here. The papers
//     Firestore holds that the index does not are caught by (1) together with (4): if
//     every index paper matches and the totals match, nothing else is there.
//  5. Content: SAMPLE documents (default 100, 1 read each) spread over the index: same
//     vector (cosine > 0.999 to the int8 row), same servable flag, same topic and, when
//     the index carries text, the same text. This is the check for an edited passage; it
//     is a sample, not every passage (all 84,827 would be 84,827 reads, above a day's
//     free tier).
// Total about 3,900 reads a run. Nothing is written.
import { readFileSync, existsSync, readdirSync, statSync, openSync, readSync, closeSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import { call, PROJECT, docId } from './gcp.mjs';
import { countAggregate } from './walk.mjs';
import { parseJsonl } from '../../agent-functions/core/jsonl.js';

const DIMS = 768;
const eq = (field, value) => ({ fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value } });

/**
 * The durable vectors in `dir`, or null: either one store (gemma.ids.json + gemma.f32 or
 * gemma.f32.gz) or, past 2 GiB (phase 1, 25 Dec 2026), checkpoint folders each holding
 * gemma.ids.json + gemma.f32, read one vector at a time. -> { get(id) -> Float32Array | undefined }
 */
export function loadVectorStore(dir) {
  if (!dir) return null;
  if (existsSync(join(dir, 'gemma.ids.json'))) {
    const ids = JSON.parse(readFileSync(join(dir, 'gemma.ids.json'), 'utf8')).ids;
    const raw = existsSync(join(dir, 'gemma.f32')) ? readFileSync(join(dir, 'gemma.f32')) : gunzipSync(readFileSync(join(dir, 'gemma.f32.gz')));
    const vec = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
    const whole = Math.min(ids.length, Math.floor(vec.length / DIMS)); // a checkpoint may hold fewer vectors than ids
    const pos = new Map(ids.slice(0, whole).map((id, i) => [id, i]));
    return { get: (id) => { const at = pos.get(id); return at === undefined ? undefined : vec.subarray(at * DIMS, (at + 1) * DIMS); } };
  }
  const where = new Map();
  for (const d of readdirSync(dir).sort()) {
    const idsFile = join(dir, d, 'gemma.ids.json');
    const f32 = join(dir, d, 'gemma.f32');
    if (!existsSync(idsFile) || !existsSync(f32)) continue;
    const ids = JSON.parse(readFileSync(idsFile, 'utf8')).ids;
    const whole = Math.min(ids.length, Math.floor(statSync(f32).size / (DIMS * 4)));
    for (let i = 0; i < whole; i += 1) if (!where.has(ids[i])) where.set(ids[i], [f32, i]);
  }
  if (!where.size) throw new Error(`no vector store in ${dir}`);
  return {
    get: (id) => {
      const w = where.get(id);
      if (!w) return undefined;
      const buf = Buffer.alloc(DIMS * 4);
      const fd = openSync(w[0], 'r');
      try { readSync(fd, buf, 0, buf.length, w[1] * DIMS * 4); } finally { closeSync(fd); }
      return new Float32Array(buf.buffer, buf.byteOffset, DIMS);
    },
  };
}

/** The index files in `dir`, as the function loads them. */
export function loadIndex(dir) {
  const f = (n) => join(dir, n);
  if (!existsSync(f('localvec.json'))) throw new Error(`no index in ${dir}`);
  const manifest = JSON.parse(readFileSync(f('localvec.json'), 'utf8'));
  const vb = readFileSync(f('localvec.i8'));
  const sb = readFileSync(f('localvec.scale.f32'));
  const vecs = new Int8Array(vb.buffer, vb.byteOffset, vb.byteLength);
  const scale = new Float32Array(sb.buffer.slice(sb.byteOffset, sb.byteOffset + sb.byteLength));
  const rows = parseJsonl(gunzipSync(readFileSync(f('localvec.rows.jsonl.gz'))));
  return { manifest, vecs, scale, rows };
}

export const paperOf = (r) => r.paperId || String(r.id).split('#')[0];

/** Run every check. Returns { ok, checks: [{ name, ok, ... }] }. */
export async function guard(idx, { sample = Number(process.env.GUARD_SAMPLE || 100), concurrency = 16, log = console.log } = {}) {
  const { manifest, rows, vecs, scale } = idx;
  const checks = [];
  const add = (c) => { checks.push(c); log(`GUARD ${JSON.stringify(c)}`); return c.ok; };
  const N = rows.length;
  add({ name: 'files agree', ok: N === manifest.count && scale.length === N && vecs.length === N * DIMS, rows: N, manifest: manifest.count });

  const total = await countAggregate('passages');
  add({ name: 'total passages', ok: total.n === N, firestore: total.n, index: N, why: total.why });
  const gemma = await countAggregate('passages', eq('embedModel', { stringValue: manifest.model }));
  add({ name: `passages on ${manifest.model}`, ok: gemma.n === N, firestore: gemma.n, index: N, why: gemma.why });
  const idxFalse = rows.filter((r) => r.servable === false).length;
  const nonServable = await countAggregate('passages', eq('servable', { booleanValue: false }));
  add({ name: 'not servable', ok: nonServable.n === idxFalse, firestore: nonServable.n, index: idxFalse, why: nonServable.why });

  // Per paper, both directions.
  const perPaper = new Map();
  for (const r of rows) perPaper.set(paperOf(r), (perPaper.get(paperOf(r)) || 0) + 1);
  // Every paper up to 5,000; past that (phase 1, 46k papers: one read each, above a day's
  // free reads) an even sample of GUARD_PAPERS (default 1,000). The totals above still
  // cover every passage; the sample is what catches an add and a removal that cancel out.
  const allPapers = [...perPaper.keys()].sort();
  const PAPERS = Number(process.env.GUARD_PAPERS || (allPapers.length <= 5000 ? allPapers.length : 1000));
  const papers = PAPERS >= allPapers.length ? allPapers : Array.from({ length: PAPERS }, (_, t) => allPapers[Math.floor(((t + 0.5) * allPapers.length) / PAPERS)]);
  const diff = [];
  let failed = 0;
  for (let i = 0; i < papers.length; i += concurrency) {
    const part = papers.slice(i, i + concurrency);
    const got = await Promise.all(part.map((p) => countAggregate('passages', eq('paperId', { stringValue: p }))));
    got.forEach((g, k) => {
      if (g.n === null) failed += 1;
      else if (g.n !== perPaper.get(part[k])) diff.push({ paper: part[k], firestore: g.n, index: perPaper.get(part[k]) });
    });
  }
  add({ name: 'per paper', ok: failed === 0 && diff.length === 0, papers: papers.length, ofPapers: allPapers.length, differ: diff.length, unanswered: failed, first: diff.slice(0, 5) });

  // Content sample, spread evenly over the index.
  const S = Math.min(sample, N);
  const pick = Array.from({ length: S }, (_, t) => Math.floor(((t + 0.5) * N) / S));
  const ROOT = `projects/${PROJECT}/databases/(default)/documents`;
  const fields = ['pid', 'servable', 'topic', 'embeddingGemma', ...(manifest.text ? ['text'] : [])];
  // Where the true vectors come from. Firestore held them until 23 Dec; once they are
  // removed there (owner, storage plan) the durable store is the private release
  // (gemma.ids.json + gemma.f32, bundle order), passed as GUARD_VECTORS=<dir>. When both
  // exist, both must agree with the index. With neither, the check fails.
  const store = loadVectorStore(process.env.GUARD_VECTORS);
  let fromStore = 0; let fromFirestore = 0;
  let found = 0; let worst = 1; const bad = [];
  for (let i = 0; i < pick.length; i += 50) {
    const part = pick.slice(i, i + 50);
    const g = await call('POST', '/documents:batchGet', { documents: part.map((k) => `${ROOT}/passages/${docId(rows[k].id)}`), mask: { fieldPaths: fields } });
    for (const x of (Array.isArray(g.j) ? g.j : [])) {
      const f = x.found?.fields;
      if (!f) { if (x.missing) bad.push({ id: x.missing.split('/').pop(), why: 'missing in Firestore' }); continue; }
      const k = part.find((kk) => rows[kk].id === f.pid?.stringValue);
      if (k === undefined) continue;
      found += 1;
      const r = rows[k];
      const why = [];
      const truths = [];
      const fsArr = (f.embeddingGemma?.mapValue?.fields?.value?.arrayValue?.values || []).map((v) => Number(v.doubleValue ?? v.integerValue ?? 0));
      if (fsArr.length) { truths.push(['firestore', fsArr]); fromFirestore += 1; }
      if (store) {
        const v = store.get(r.id);
        if (v === undefined) why.push('not in the vector store');
        else { truths.push(['store', v]); fromStore += 1; }
      }
      if (!truths.length) why.push('no true vector (none in Firestore, no GUARD_VECTORS)');
      for (const [where, arr] of truths) {
        let s = 0; let n2 = 0; let a2 = 0;
        for (let j = 0; j < DIMS; j += 1) { const q = vecs[k * DIMS + j] * scale[k]; s += (arr[j] || 0) * q; n2 += q * q; a2 += (arr[j] || 0) ** 2; }
        const cos = s / ((Math.sqrt(n2) * Math.sqrt(a2)) || 1);
        worst = Math.min(worst, cos);
        if (!(cos > 0.999)) why.push(`vector (${where}) ${cos.toFixed(4)}`);
      }
      if ((f.servable?.booleanValue !== false) !== (r.servable !== false)) why.push('servable');
      if ((f.topic?.stringValue || null) !== (r.topic || null)) why.push('topic');
      if (manifest.text && (f.text?.stringValue || '') !== (r.text || '')) why.push('text');
      if (why.length) bad.push({ id: r.id, why: why.join(', ') });
    }
  }
  add({ name: 'content sample', ok: found === S && bad.length === 0, sampled: S, found, vectorsFrom: { store: fromStore, firestore: fromFirestore }, worstCosine: +worst.toFixed(5), differ: bad.length, first: bad.slice(0, 5) });
  return { ok: checks.every((c) => c.ok), checks };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv[2] || 'agent-functions/data';
  const r = await guard(loadIndex(dir));
  console.log(r.ok ? 'GUARD PASSED: the index is the library Firestore serves' : 'GUARD FAILED: this index must not ship');
  process.exit(r.ok ? 0 : 1);
}
