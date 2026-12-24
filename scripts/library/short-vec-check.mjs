// Shorter Gemma vectors: does search stay as good, and how much fits in 4 GB? (Offline,
// 23 Dec 2026, after the memory measurement: 4 GB holds ~400,000 passages at 768 numbers.)
// embeddinggemma-300m is trained so its first 512, 256 or 128 numbers, re-normalised, are
// themselves an embedding (Matryoshka). For each length D, on the real library:
//  - overlap of the vector top 8 with the full 768 top 8;
//  - judged hits in the vector top 8 (agent/testset/retrieval-judgments.json, grade >= 1);
//  - the live fitFilter on the 30 nearest: the highest similarity any off-corpus question
//    reaches (per language), so the floor that keeps all 46 off-corpus questions empty;
//    and at that floor, how many thesis and in-scope questions still show passages.
// Then the memory of an int8 index at D, tiled to 1x..12x, with the model and keyword index.
//   LIB=out/library IDX=agent-functions/data node --expose-gc scripts/library/short-vec-check.mjs
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROLE = process.env.ROLE || 'quality';
const LIB = process.env.LIB || 'out/library';
const IDX = process.env.IDX || 'agent-functions/data';
const FULL = 768;
const mb = () => Math.round(process.memoryUsage().rss / 1048576);
const isArabic = (s) => /[\u0600-\u06FF]/.test(s);

function cut(src, n, D) {
  const out = new Float32Array(n * D);
  for (let i = 0; i < n; i += 1) {
    let s = 0;
    for (let j = 0; j < D; j += 1) { const x = src[i * FULL + j]; out[i * D + j] = x; s += x * x; }
    const k = 1 / (Math.sqrt(s) || 1);
    for (let j = 0; j < D; j += 1) out[i * D + j] *= k;
  }
  return out;
}
function nearest(q, M, n, D, k, keep) {
  const best = [];
  for (let i = 0; i < n; i += 1) {
    if (!keep(i)) continue;
    let s = 0; const o = i * D;
    for (let j = 0; j < D; j += 1) s += q[j] * M[o + j];
    if (best.length < k) { best.push({ i, similarity: s }); if (best.length === k) best.sort((a, b) => a.similarity - b.similarity); } else if (s > best[0].similarity) { best[0] = { i, similarity: s }; best.sort((a, b) => a.similarity - b.similarity); }
  }
  return best.sort((a, b) => b.similarity - a.similarity);
}

if (ROLE === 'quality') {
  const { embedQueryGemma } = await import('../../agent-functions/core/queryembed.js');
  const { fitFilter } = await import('../../agent-functions/core/fit.js');
  const rows = gunzipSync(readFileSync(`${IDX}/localvec.rows.jsonl.gz`)).toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const meta = JSON.parse(readFileSync(`${LIB}/gemma.ids.json`, 'utf8'));
  const raw = readFileSync(`${LIB}/gemma.f32`);
  const f32 = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const pos = new Map(meta.ids.map((id, i) => [id, i]));
  const n = rows.length;
  const full = new Float32Array(n * FULL);
  rows.forEach((r, i) => { const p = pos.get(r.id); full.set(f32.subarray(p * FULL, (p + 1) * FULL), i * FULL); });
  const papers = Object.fromEntries(JSON.parse(readFileSync(`${LIB}/papers.json`, 'utf8')).papers.map((p) => [p.id, p]));
  const judg = JSON.parse(readFileSync('agent/testset/retrieval-judgments.json', 'utf8')).judgments;
  const qs = [];
  const offIds = new Set(['OUT-EN-29','OUT-EN-32','OUT-EN-33','OUT-EN-35','OUT-EN-36','OUT-EN-37','OUT-EN-38','OUT-EN-39','OUT-EN-40','OUT-EN-41','OUT-EN-42','OUT-EN-43','OUT-EN-44','OUT-EN-45','OUT-EN-46','OUT-EN-47','OUT-EN-48','OUT-EN-55','OUT-EN-56','OUT-EN-57','OUT-EN-58','OUT-EN-59','OUT-EN-60']);
  for (const f of ['agent/ab/papers-floor-questions.json', 'agent/ab/papers-floor-questions-ar.json']) {
    const s = JSON.parse(readFileSync(f, 'utf8'));
    const off = new Set(s.off_corpus || offIds);
    qs.push(...s.out_of_scope.filter((q) => off.has(q.id)).map((q) => ({ set: 'off', ...q })));
    qs.push(...s.in_scope.map((q) => ({ set: 'in', ...q })));
  }
  qs.push(...[...JSON.parse(readFileSync('agent/testset/thesis-ftt.json', 'utf8')).questions, ...JSON.parse(readFileSync('agent/testset/thesis-ftt-extra.json', 'utf8')).questions].map((q) => ({ set: 'thesis', ...q })));
  const qv = [];
  for (const q of qs) qv.push(Float32Array.from(await embedQueryGemma(q.question)));
  const keep = (i) => rows[i].servable !== false;
  const base = qs.map((q, t) => nearest(qv[t], full, n, FULL, 8, keep).map((x) => rows[x.i].id));
  for (const D of [768, 512, 256, 128]) {
    const M = D === FULL ? full : cut(full, n, D);
    const per = [];
    let overlap = 0; let judgedHits = 0; let judgedHits768 = 0;
    const maxOff = { en: 0, ar: 0 };
    for (let t = 0; t < qs.length; t += 1) {
      const q = qs[t];
      const v = D === FULL ? qv[t] : cut(qv[t], 1, D);
      const top = nearest(v, M, n, D, 30, keep);
      const ids8 = top.slice(0, 8).map((x) => rows[x.i].id);
      overlap += ids8.filter((id) => base[t].includes(id)).length / 8;
      if (judg[q.id]) { judgedHits += ids8.filter((id) => (judg[q.id][id] || 0) >= 1).length; judgedHits768 += base[t].filter((id) => (judg[q.id][id] || 0) >= 1).length; }
      const ps = top.slice(0, 8).map(({ i, similarity }) => ({ ...rows[i], paperId: rows[i].paperId || String(rows[i].id).split('#')[0], similarity }));
      const passing = fitFilter(q.question, ps, papers, -1).shown; // checks other than the floor
      const best = passing.length ? passing[0].similarity : 0;
      if (q.set === 'off') { const l = isArabic(q.question) ? 'ar' : 'en'; maxOff[l] = Math.max(maxOff[l], best); }
      per.push({ set: q.set, ar: isArabic(q.question), sims: passing.map((p) => p.similarity) });
    }
    const floors = D === FULL ? { en: 0.60, ar: 0.55 } : { en: +(maxOff.en + 0.01).toFixed(3), ar: +(maxOff.ar + 0.01).toFixed(3) };
    const count = (set) => per.filter((p) => p.set === set && p.sims.some((s) => s >= (p.ar ? floors.ar : floors.en))).length;
    console.log(`SHORT ${JSON.stringify({ dims: D, overlapTop8With768: +(overlap / qs.length).toFixed(3), judgedHitsTop8: judgedHits, judgedHitsTop8At768: judgedHits768, offCorpusBest: { en: +maxOff.en.toFixed(3), ar: +maxOff.ar.toFixed(3) }, floors, offShown: count('off'), thesisShown: `${count('thesis')}/${per.filter((p) => p.set === 'thesis').length}`, inScopeShown: `${count('in')}/${per.filter((p) => p.set === 'in').length}` })}`);
  }
  // memory children
  for (const D of [768, 256]) for (const K of (process.env.SCALES || '1,3,6,10').split(',').map(Number)) {
    const r = spawnSync(process.execPath, ['--expose-gc', '--max-old-space-size=12000', fileURLToPath(import.meta.url)], { env: { ...process.env, ROLE: 'mem', D: String(D), K: String(K) }, encoding: 'utf8', maxBuffer: 1 << 26 });
    console.log((r.stdout || '').split('\n').find((l) => l.startsWith('MEM ')) || `MEM ${JSON.stringify({ D, K, failed: r.status, err: (r.stderr || '').slice(-300) })}`);
  }
  process.exit(0);
}

// ROLE=mem: model + keyword index + int8 index at D dims with the text kept, tiled K times.
// Unlike mem-scale.mjs, every tile gets its own copy of the text, as a real library would.
const { embedQueryGemma } = await import('../../agent-functions/core/queryembed.js');
const { deserialize, search } = await import('../../agent-functions/core/bm25.js');
const { keywordTerms } = await import('../../agent-functions/core/query.js');
const gc = () => { if (global.gc) { global.gc(); global.gc(); } };
const D = Number(process.env.D); const K = Number(process.env.K);
await embedQueryGemma('warm');
const papers = JSON.parse(readFileSync(`${LIB}/papers.json`, 'utf8'));
const b0 = deserialize(JSON.parse(gunzipSync(readFileSync(`${IDX}/bm25.json.gz`)).toString('utf8')));
const N = b0.lens.length;
const total = b0.docs.length;
const docs = new Uint32Array(total * K); const tfs = new Uint16Array(total * K); const offsets = new Uint32Array(b0.offsets.length);
let at = 0;
for (let t = 0; t + 1 < b0.offsets.length; t += 1) { offsets[t] = at; for (let k = 0; k < K; k += 1) for (let j = b0.offsets[t]; j < b0.offsets[t + 1]; j += 1) { docs[at] = b0.docs[j] + k * N; tfs[at] = b0.tfs[j]; at += 1; } }
offsets[b0.offsets.length - 1] = at;
const ids = []; for (let k = 0; k < K; k += 1) for (const id of b0.ids) ids.push(`${id}~${k}`);
const lens = new Uint32Array(N * K); for (let k = 0; k < K; k += 1) lens.set(b0.lens, k * N);
const bm = { ids, vocab: b0.vocab, lens, offsets, docs, tfs };
let rows = gunzipSync(readFileSync(`${IDX}/localvec.rows.jsonl.gz`)).toString('utf8').split('\n').filter(Boolean);
const n = rows.length;
const tiled = [];
for (let k = 0; k < K; k += 1) for (const l of rows) { const r = JSON.parse(l); r.id = `${r.id}~${k}`; tiled.push(r); }
rows = null;
const vecs = new Int8Array(n * K * D); for (let i = 0; i < vecs.length; i += 1) vecs[i] = (i * 2654435761 >>> 24) - 128;
const scale = new Float32Array(n * K).fill(1 / 127);
const byId = new Map(tiled.map((r, i) => [r.id, i]));
gc();
const loaded = mb();
let peak = loaded; const t0 = Date.now();
for (let s = 0; s < 20; s += 1) {
  const q = Float32Array.from((await embedQueryGemma(['zinc for diarrhoea', 'failure to thrive in infants', 'علاج سوء التغذية'][s % 3])).slice(0, D));
  nearest(q, vecs, n * K, D, 30, (i) => tiled[i].servable !== false);
  search(bm, keywordTerms('zinc for diarrhoea'), 30);
  peak = Math.max(peak, mb());
}
console.log(`MEM ${JSON.stringify({ dims: D, K, passages: n * K, loadedMB: loaded, peakMB: peak, msPerSearch: Math.round((Date.now() - t0) / 20), papers: papers.papers.length, byId: byId.size })}`);
