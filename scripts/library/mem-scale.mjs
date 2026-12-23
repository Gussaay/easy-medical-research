// How many passages fit in a 4 GB search function, measured (Dr Qusay, 23 Dec 2026: library
// growth beyond the memory limit; text read from Firestore instead of kept in memory).
//
// Parent: for each scale K in SCALES and each mode (text in memory / text-less), starts a
// fresh `node --expose-gc` child that loads the Gemma model (one real embedding), the
// papers, the keyword index and the vector index, all tiled K times from the real
// library in agent-functions/data, then runs 30 searches (vector topK + keyword) and
// reports RSS after GC, peak RSS and ms a search. Then, on the real library: how many of
// each question's candidates (vector pool + keyword pool) are at or above 0.55, the
// lowest floor: the Firestore reads a text-less search needs when it reads only those.
// Reads nothing from Firestore.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const D = new URL('../../agent-functions/data/', import.meta.url);
const ROLE = process.env.ROLE || 'parent';
const mb = () => Math.round(process.memoryUsage().rss / 1048576);

if (ROLE === 'parent') {
  const scales = (process.env.SCALES || '1,3,6,10').split(',').map(Number);
  for (const text of ['1', '0']) {
    for (const K of scales) {
      const r = spawnSync(process.execPath, ['--expose-gc', '--max-old-space-size=12000', fileURLToPath(import.meta.url)], { env: { ...process.env, ROLE: 'child', K: String(K), TEXT: text }, encoding: 'utf8', maxBuffer: 1 << 26 });
      const line = (r.stdout || '').split('\n').find((l) => l.startsWith('SCALE ')) || `SCALE ${JSON.stringify({ K, text: text === '1', failed: r.status, err: (r.stderr || '').slice(-300) })}`;
      console.log(line);
    }
  }
  const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, ROLE: 'reads' }, encoding: 'utf8', maxBuffer: 1 << 26 });
  console.log((r.stdout || '').split('\n').filter((l) => l.startsWith('READS')).join('\n') || r.stderr.slice(-500));
  process.exit(0);
}

const { embedQueryGemma } = await import('../../agent-functions/core/queryembed.js');
const { topK, DIMS } = await import('../../agent-functions/core/localindex.js');
const { deserialize, search } = await import('../../agent-functions/core/bm25.js');
const { keywordTerms } = await import('../../agent-functions/core/query.js').catch(() => ({}));
const kw = (q) => (keywordTerms ? keywordTerms(q) : q.toLowerCase().split(/\s+/));
const gc = () => { if (global.gc) { global.gc(); global.gc(); } };

const base = {
  rows: gunzipSync(readFileSync(new URL('localvec.rows.jsonl.gz', D))).toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)),
};
const vb = readFileSync(new URL('localvec.i8', D));
const sb = readFileSync(new URL('localvec.scale.f32', D));
const N = base.rows.length;

if (ROLE === 'reads') {
  const vecs = new Int8Array(vb.buffer, vb.byteOffset, vb.byteLength);
  const scale = new Float32Array(sb.buffer.slice(sb.byteOffset, sb.byteOffset + sb.byteLength));
  const bm = deserialize(JSON.parse(gunzipSync(readFileSync(new URL('bm25.json.gz', D))).toString('utf8')));
  const byId = new Map(base.rows.map((r, i) => [r.id, i]));
  const qs = [];
  const thesis = JSON.parse(readFileSync('agent/testset/thesis-ftt.json', 'utf8')).questions.map((q) => ({ set: 'thesis', q: q.question }));
  qs.push(...thesis);
  for (const f of ['agent/ab/papers-floor-questions.json', 'agent/ab/papers-floor-questions-ar.json']) {
    const s = JSON.parse(readFileSync(f, 'utf8'));
    qs.push(...s.in_scope.slice(0, 20).map((q) => ({ set: 'in-scope', q: q.question })));
    qs.push(...s.out_of_scope.slice(0, 23).map((q) => ({ set: 'off-corpus', q: q.question })));
  }
  const agg = {};
  for (const { set, q } of qs) {
    const v = Float32Array.from(await embedQueryGemma(q));
    const sim = (i) => { let s = 0; const o = i * DIMS; for (let j = 0; j < DIMS; j += 1) s += v[j] * vecs[o + j]; return s * scale[i]; };
    const vec = topK(v, vecs, scale, 30, (i) => base.rows[i].servable !== false).map(({ i }) => i);
    const key = search(bm, kw(q), 30).map((x) => byId.get(x.id)).filter((i) => i !== undefined);
    const cands = [...new Set([...vec, ...key])];
    const above = cands.filter((i) => sim(i) >= 0.55).length;
    const a = (agg[set] ||= { questions: 0, candidates: 0, above: 0, maxAbove: 0 });
    a.questions += 1; a.candidates += cands.length; a.above += above; a.maxAbove = Math.max(a.maxAbove, above);
  }
  for (const [set, a] of Object.entries(agg)) console.log(`READS ${JSON.stringify({ set, questions: a.questions, candidatesPerSearch: +(a.candidates / a.questions).toFixed(1), readsIfAll: +(a.candidates / a.questions).toFixed(1), readsIfAboveFloorOnly: +(a.above / a.questions).toFixed(1), maxAboveFloor: a.maxAbove })}`);
  process.exit(0);
}

// child: one scale, one mode
const K = Number(process.env.K || 1);
const TEXT = process.env.TEXT === '1';
const out = { K, passages: N * K, text: TEXT };
out.start = mb();
await embedQueryGemma('warm the model');
gc(); out.model = mb();
const papers = JSON.parse(readFileSync(new URL('papers.json', D), 'utf8'));
// The keyword index, tiled K times: every posting list repeated with its doc numbers shifted.
const b0 = deserialize(JSON.parse(gunzipSync(readFileSync(new URL('bm25.json.gz', D))).toString('utf8')));
const total = b0.docs.length;
const docs = new Uint32Array(total * K); const tfs = new Uint16Array(total * K);
const offsets = new Uint32Array(b0.offsets.length);
let at = 0;
for (let t = 0; t + 1 < b0.offsets.length; t += 1) {
  offsets[t] = at;
  const s = b0.offsets[t]; const e = b0.offsets[t + 1];
  for (let k = 0; k < K; k += 1) for (let j = s; j < e; j += 1) { docs[at] = b0.docs[j] + k * N; tfs[at] = b0.tfs[j]; at += 1; }
}
offsets[b0.offsets.length - 1] = at;
const ids = []; for (let k = 0; k < K; k += 1) for (const id of b0.ids) ids.push(k ? `${id}~${k}` : id);
const lens = new Uint32Array(b0.lens.length * K); for (let k = 0; k < K; k += 1) lens.set(b0.lens, k * b0.lens.length);
const bm = { ids, vocab: b0.vocab, lens, offsets, docs, tfs };
gc(); out.keyword = mb();
// The vector index and its rows, tiled K times (text kept or dropped, as the mode says).
const vecs = new Int8Array(vb.byteLength * K); for (let k = 0; k < K; k += 1) vecs.set(new Int8Array(vb.buffer, vb.byteOffset, vb.byteLength), k * vb.byteLength);
const s0 = new Float32Array(sb.buffer.slice(sb.byteOffset, sb.byteOffset + sb.byteLength));
const scale = new Float32Array(N * K); for (let k = 0; k < K; k += 1) scale.set(s0, k * N);
const rows = [];
for (let k = 0; k < K; k += 1) for (const r of base.rows) rows.push(TEXT ? { ...r, id: k ? `${r.id}~${k}` : r.id } : { id: k ? `${r.id}~${k}` : r.id, paperId: r.paperId, section: r.section, sectionType: r.sectionType, translate: r.translate, servable: r.servable, topic: r.topic });
const byId = new Map(rows.map((r, i) => [r.id, i]));
base.rows = null;
gc(); out.vectorIndex = mb();
const Q = ['zinc for acute diarrhoea in children under five', 'fast breathing cut-off for pneumonia in a 2 month old', 'severe acute malnutrition weight for height z-score', 'how is failure to thrive defined in infants', 'ما جرعة الزنك للإسهال عند الأطفال؟', 'علاج سوء التغذية الحاد الوخيم'];
let peak = 0; const t0 = Date.now();
for (let n = 0; n < 30; n += 1) {
  const q = Q[n % Q.length];
  const v = Float32Array.from(await embedQueryGemma(q));
  topK(v, vecs, scale, 30, (i) => rows[i].servable !== false);
  search(bm, kw(q), 30);
  peak = Math.max(peak, mb());
}
out.msPerSearch = Math.round((Date.now() - t0) / 30);
gc(); out.afterSearches = mb(); out.peak = peak;
out.papers = papers.papers?.length; out.byId = byId.size;
console.log(`SCALE ${JSON.stringify(out)}`);
