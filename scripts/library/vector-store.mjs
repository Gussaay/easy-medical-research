// Make the library's files durable (owner, 22 Dec 2026: grow the same library over time).
// The bundle (papers.json, passages.jsonl.gz, bm25.json.gz) and the Gemma vectors live in
// run artifacts that expire (the vectors about 3 Jan). This writes every vector in bundle
// order in the checkpoint format (gemma.ids.json + gemma.f32), so the next index build
// can take it as its only "shard", and a growth batch adds its own shard beside it.
// No embedding, no Firestore.
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import { parseJsonl, gzipJsonl } from '../../agent-functions/core/jsonl.js';

const OUT = process.env.OUT || 'out/library';
const SHARDS = process.env.SHARDS_DIR || 'out/shards';
const DEST = process.env.DEST || 'out/store';
const DIMS = 768;
const MODEL = 'embeddinggemma-300m';
const rows = parseJsonl(gunzipSync(readFileSync(`${OUT}/passages.jsonl.gz`)));
const vec = new Map();
let meta0 = null;
const dirs = readdirSync(SHARDS).sort((a, b) => (a[0] === 's' ? 0 : 1) - (b[0] === 's' ? 0 : 1) || a.localeCompare(b)).map((d) => join(SHARDS, d));
for (const d of dirs) {
  if (!existsSync(join(d, 'gemma.ids.json'))) continue;
  const meta = JSON.parse(readFileSync(join(d, 'gemma.ids.json'), 'utf8'));
  if ((meta.model || MODEL) !== MODEL || (meta.dims || DIMS) !== DIMS) throw new Error(`${d}: model ${meta.model}`);
  meta0 = meta0 || meta;
  const buf = readFileSync(join(d, 'gemma.f32'));
  const f = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
  const whole = Math.min(meta.ids.length, Math.floor(f.length / DIMS));
  for (let i = 0; i < whole; i += 1) if (!vec.has(meta.ids[i])) vec.set(meta.ids[i], f.subarray(i * DIMS, (i + 1) * DIMS));
}
const missing = rows.filter((r) => !vec.has(r.id)).length;
console.log(`STORE ${JSON.stringify({ passages: rows.length, withVector: rows.length - missing, missing })}`);
if (missing) process.exit(2);
const out = new Float32Array(rows.length * DIMS);
rows.forEach((r, i) => out.set(vec.get(r.id), i * DIMS));
mkdirSync(DEST, { recursive: true });
writeFileSync(join(DEST, 'gemma.f32'), Buffer.from(out.buffer));
writeFileSync(join(DEST, 'gemma.ids.json'), JSON.stringify({ model: MODEL, dims: DIMS, maxlen: meta0?.maxlen, useTitle: meta0?.useTitle, variant: meta0?.variant, ids: rows.map((r) => r.id) }));
console.log(`STORE written: ${rows.length} vectors, ${(out.byteLength / 1e6).toFixed(0)} MB`);
