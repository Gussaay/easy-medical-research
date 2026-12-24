// Build the in-memory Gemma index the agent functions search instead of Firestore's
// vector index (owner, 21 Dec 2026: "make it cheaper as possible").
//
// Why: a Firestore findNearest on a flat index bills one read per 100 index entries it
// scans, so every question cost about 806 reads on 84,827 passages and the free tier
// covered about 55 searches a day. The same vectors searched in the function's memory
// cost nothing; the passage text ships with them, so a search needs no document reads.
//
// Inputs (CI downloads them): out/library/passages.jsonl.gz + papers.json (the deployed
// bundle) and the Gemma checkpoints that were loaded into Firestore (out/shards/*/
// gemma.ids.json + gemma.f32). Nothing is embedded or read from Firestore here.
//
// Output (agent-functions/data/): localvec.i8 (N x 768 int8), localvec.scale.f32 (N),
// localvec.rows.jsonl.gz (row i = the passage behind vector i), localvec.json (manifest).
// int8 with a per-row scale: the similarity error is measured below and printed.
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { parseJsonl, gzipJsonl } from '../../agent-functions/core/jsonl.js';

const OUT = process.env.OUT || 'out/library';
const SHARDS = process.env.SHARDS_DIR || 'out/shards';
const DEST = process.env.DEST || 'agent-functions/data';
const DIMS = 768;
const MODEL = 'embeddinggemma-300m';

const rows = parseJsonl(gunzipSync(readFileSync(`${OUT}/passages.jsonl.gz`)));
console.log(`bundle: ${rows.length} passages`);

// Every vector the checkpoints hold, by passage id.
const vec = new Map();
// The four shards that were loaded into Firestore first; a later partial checkpoint only fills gaps.
const dirs = existsSync(SHARDS) ? readdirSync(SHARDS).sort((a, b) => (a[0] === 's' ? 0 : 1) - (b[0] === 's' ? 0 : 1) || a.localeCompare(b)).map((d) => join(SHARDS, d)) : [];
for (const d of dirs) {
  if (!existsSync(join(d, 'gemma.ids.json'))) continue;
  const meta = JSON.parse(readFileSync(join(d, 'gemma.ids.json'), 'utf8'));
  if ((meta.model || MODEL) !== MODEL || (meta.dims || DIMS) !== DIMS) throw new Error(`${d}: model ${meta.model} dims ${meta.dims}`);
  const buf = readFileSync(join(d, 'gemma.f32'));
  const f = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
  // A cancelled run can leave more ids than complete vectors: only whole rows count.
  const whole = Math.min(meta.ids.length, Math.floor(f.length / DIMS));
  let added = 0;
  for (let i = 0; i < whole; i += 1) { const id = meta.ids[i]; if (!vec.has(id)) { vec.set(id, f.subarray(i * DIMS, (i + 1) * DIMS)); added += 1; } }
  console.log(`checkpoint ${d}: ${whole} whole vectors of ${meta.ids.length} ids, ${added} new (maxlen ${meta.maxlen}, useTitle ${meta.useTitle}, variant ${meta.variant || 'quantized'})`);
}
const missing = rows.filter((r) => !vec.has(r.id)).map((r) => r.id);
console.log(`COVERAGE ${JSON.stringify({ passages: rows.length, withVector: rows.length - missing.length, missing: missing.length })}`);
if (missing.length) {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/missing-ids.json`, JSON.stringify(missing));
  console.log(`missing ids written to ${OUT}/missing-ids.json (first: ${missing.slice(0, 5).join(', ')})`);
  process.exit(2);
}

// Quantise: per-row scale = max |x| / 127.
const N = rows.length;
const q = new Int8Array(N * DIMS);
const scale = new Float32Array(N);
let maxNormErr = 0;
rows.forEach((r, i) => {
  const v = vec.get(r.id);
  let m = 0; let n2 = 0;
  for (let j = 0; j < DIMS; j += 1) { m = Math.max(m, Math.abs(v[j])); n2 += v[j] * v[j]; }
  maxNormErr = Math.max(maxNormErr, Math.abs(Math.sqrt(n2) - 1));
  const s = m / 127 || 1;
  scale[i] = s;
  for (let j = 0; j < DIMS; j += 1) q[i * DIMS + j] = Math.round(v[j] / s);
});
console.log(`vectors are unit length within ${maxNormErr.toExponential(2)} (DOT_PRODUCT = cosine)`);

// Self-check: 40 nearby query vectors as queries, int8 ranking vs exact float ranking.
const exact = (qv) => rows.map((r, i) => { const v = vec.get(r.id); let s = 0; for (let j = 0; j < DIMS; j += 1) s += qv[j] * v[j]; return [i, s]; });
const approx = (qv) => { const out = new Array(N); for (let i = 0; i < N; i += 1) { let s = 0; const o = i * DIMS; for (let j = 0; j < DIMS; j += 1) s += qv[j] * q[o + j]; out[i] = [i, s * scale[i]]; } return out; };
let overlap = 0; let maxErr = 0; const K = 30; const T = 40;
for (let t = 0; t < T; t += 1) {
  const src = vec.get(rows[Math.floor((t * 7919) % N)].id);
  const qv = Float32Array.from(src, (x, j) => x + (((j * 31 + t) % 17) - 8) * 0.004); // a nearby, not identical, query
  const e = exact(qv).sort((a, b) => b[1] - a[1]).slice(0, K);
  const a = approx(qv);
  const top = a.slice().sort((x, y) => y[1] - x[1]).slice(0, K);
  const es = new Set(e.map((x) => x[0]));
  overlap += top.filter((x) => es.has(x[0])).length;
  for (const [i, s] of e) maxErr = Math.max(maxErr, Math.abs(a[i][1] - s));
}
console.log(`SELFCHECK ${JSON.stringify({ queries: T, topK: K, recallAtK: +(overlap / (T * K)).toFixed(4), maxSimilarityError: +maxErr.toFixed(5) })}`);

mkdirSync(DEST, { recursive: true });
writeFileSync(`${DEST}/localvec.i8`, Buffer.from(q.buffer));
writeFileSync(`${DEST}/localvec.scale.f32`, Buffer.from(scale.buffer));
// Text by default (owner, 21 Dec, 4 GB functions); WITH_TEXT=0 for a 2 GB function: the passage text ships too and a search
// reads nothing. Without it the rows carry only what the vector step filters on, and the
// returned passages' text is read from Firestore (2 GB functions).
const WITH_TEXT = process.env.WITH_TEXT !== '0';
const slim = rows.map((r) => JSON.stringify(WITH_TEXT
  ? { id: r.id, paperId: r.paperId, section: r.section, sectionType: r.sectionType, text: r.text, translate: r.translate !== false, servable: r.servable !== false, topic: r.topic || null }
  : { id: r.id, servable: r.servable !== false, topic: r.topic || null }));
writeFileSync(`${DEST}/localvec.rows.jsonl.gz`, gzipJsonl(slim));
const manifest = { ...(process.env.OFFLINE === '1' ? { offline: true } : {}), model: MODEL, dims: DIMS, count: N, collection: 'passages', field: 'embeddingGemma', quant: 'int8-row-scale', text: WITH_TEXT, built: new Date().toISOString(), servableFalse: rows.filter((r) => r.servable === false).length };
writeFileSync(`${DEST}/localvec.json`, JSON.stringify(manifest));
console.log(`BUILT ${JSON.stringify(manifest)}`);

// The guard (owner, 21 Dec): the index must be the library Firestore serves, both ways,
// or the build fails and nothing is uploaded. See index-guard.mjs for what it checks.
if (process.env.OFFLINE === '1') {
  // A growth batch's trial index, before its passages are in Firestore: never deployed
  // (the go-live guard would refuse it anyway), only searched by offline-check.mjs.
  console.log('OFFLINE build: no guard, not for deploy');
} else if (process.env.FIREBASE_SA) {
  const { guard, loadIndex } = await import('./index-guard.mjs');
  const g = await guard(loadIndex(DEST));
  if (!g.ok) { console.log('GUARD FAILED: the index does not match Firestore, not uploading it'); process.exit(1); }
  console.log('GUARD PASSED');
} else if (process.env.CI) {
  console.log('GUARD FAILED: no Firestore credential, so the index cannot be proved'); process.exit(1);
}
