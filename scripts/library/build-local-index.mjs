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

const OUT = process.env.OUT || 'out/library';
const SHARDS = process.env.SHARDS_DIR || 'out/shards';
const DEST = process.env.DEST || 'agent-functions/data';
const DIMS = 768;
const MODEL = 'embeddinggemma-300m';

const rows = gunzipSync(readFileSync(`${OUT}/passages.jsonl.gz`)).toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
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

// Against Firestore, when a credential is given: 10 documents (10 reads) must hold the
// same vector and servable flag, and the count of non-servable passages (about 85 reads
// by aggregation) must equal the bundle's. Anything else stops the build.
if (process.env.FIREBASE_SA) {
  const { call, PROJECT } = await import('./gcp.mjs');
  const { countAggregate } = await import('./walk.mjs');
  const ROOT = `projects/${PROJECT}/databases/(default)/documents`;
  const pick = Array.from({ length: 10 }, (_, t) => rows[Math.floor(((t + 1) * 104729) % N)]);
  const g = await call('POST', '/documents:batchGet', { documents: pick.map((r) => `${ROOT}/passages/${String(r.id).replace(/[#/]/g, '_')}`), mask: { fieldPaths: ['pid', 'servable', 'embeddingGemma'] } });
  let worst = 1; let servableDiff = 0; let found = 0;
  for (const x of (Array.isArray(g.j) ? g.j : [])) {
    const f = x.found?.fields; if (!f) continue; found += 1;
    const r = pick.find((p) => p.id === f.pid?.stringValue); if (!r) continue;
    const arr = (f.embeddingGemma?.mapValue?.fields?.value?.arrayValue?.values || []).map((v) => Number(v.doubleValue ?? v.integerValue ?? 0));
    const v = vec.get(r.id); let s = 0; for (let j = 0; j < DIMS; j += 1) s += (arr[j] || 0) * v[j];
    worst = Math.min(worst, s);
    if ((f.servable?.booleanValue !== false) !== (r.servable !== false)) servableDiff += 1;
  }
  const nonServable = await countAggregate('passages', { fieldFilter: { field: { fieldPath: 'servable' }, op: 'EQUAL', value: { booleanValue: false } } });
  const bundleFalse = rows.filter((r) => r.servable === false).length;
  const ok = found === 10 && worst > 0.9999 && servableDiff === 0 && nonServable.n === bundleFalse;
  console.log(`FIRESTORE ${JSON.stringify({ sampled: found, worstCosine: +worst.toFixed(6), servableDiff, nonServableInFirestore: nonServable.n, nonServableInBundle: bundleFalse, ok })}`);
  if (!ok) { console.log('stopping: the bundle does not match what Firestore serves'); process.exit(1); }
}

mkdirSync(DEST, { recursive: true });
writeFileSync(`${DEST}/localvec.i8`, Buffer.from(q.buffer));
writeFileSync(`${DEST}/localvec.scale.f32`, Buffer.from(scale.buffer));
// WITH_TEXT=1 (owner, 21 Dec, 4 GB functions): the passage text ships too and a search
// reads nothing. Without it the rows carry only what the vector step filters on, and the
// returned passages' text is read from Firestore (2 GB functions).
const WITH_TEXT = process.env.WITH_TEXT === '1';
const slim = rows.map((r) => JSON.stringify(WITH_TEXT
  ? { id: r.id, paperId: r.paperId, section: r.section, sectionType: r.sectionType, text: r.text, translate: r.translate !== false, servable: r.servable !== false, topic: r.topic || null }
  : { id: r.id, servable: r.servable !== false, topic: r.topic || null }));
writeFileSync(`${DEST}/localvec.rows.jsonl.gz`, gzipSync(slim.join('\n')));
const manifest = { model: MODEL, dims: DIMS, count: N, collection: 'passages', field: 'embeddingGemma', quant: 'int8-row-scale', text: WITH_TEXT, built: new Date().toISOString(), servableFalse: rows.filter((r) => r.servable === false).length };
writeFileSync(`${DEST}/localvec.json`, JSON.stringify(manifest));
console.log(`BUILT ${JSON.stringify(manifest)}`);
