// The library's vector search, in the function's own memory (owner, 21 Dec 2026:
// "make it cheaper as possible").
//
// Firestore's findNearest bills one read per 100 index entries a flat index scans:
// about 806 reads a question on 84,827 passages. The same Gemma vectors, shipped with
// the deployment as int8 rows with a per-row scale (scripts/library/build-local-index.mjs),
// are searched here for nothing, and the passage text ships beside them, so a search
// reads no passage documents at all. The build proved the bundle against Firestore
// (vectors, servable flags) and measured the int8 similarity error against exact float.
//
// Pure apart from loading: `topK` takes typed arrays, so it is tested without files.
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { parseJsonl, gzipJsonl } from './jsonl.js';

export const DIMS = 768;

/**
 * The k rows closest to `q` by dot product, as [{ i, similarity }], best first.
 * `keep(i)` decides which rows may be returned (servable, topic).
 */
export function topK(q, vecs, scale, k, keep = () => true) {
  const n = scale.length;
  const best = []; // ascending by similarity, at most k
  for (let i = 0; i < n; i += 1) {
    if (!keep(i)) continue;
    const o = i * DIMS;
    let s = 0;
    for (let j = 0; j < DIMS; j += 1) s += q[j] * vecs[o + j];
    s *= scale[i];
    if (best.length < k) {
      best.push({ i, similarity: s });
      if (best.length === k) best.sort((a, b) => a.similarity - b.similarity);
    } else if (s > best[0].similarity) {
      best[0] = { i, similarity: s };
      for (let t = 0; t + 1 < best.length && best[t].similarity > best[t + 1].similarity; t += 1) [best[t], best[t + 1]] = [best[t + 1], best[t]];
    }
  }
  return best.sort((a, b) => b.similarity - a.similarity);
}

let IDX;
/** The index if the deployment carries one, else null. Loaded once per instance. */
export function localIndex(dir = new URL('../data/', import.meta.url)) {
  if (IDX !== undefined) return IDX;
  const f = (n) => new URL(n, dir);
  if (!existsSync(f('localvec.json'))) { IDX = null; return IDX; }
  const manifest = JSON.parse(readFileSync(f('localvec.json'), 'utf8'));
  const vb = readFileSync(f('localvec.i8'));
  const sb = readFileSync(f('localvec.scale.f32'));
  const vecs = new Int8Array(vb.buffer, vb.byteOffset, vb.byteLength);
  const scale = new Float32Array(sb.buffer.slice(sb.byteOffset, sb.byteOffset + sb.byteLength));
  const rows = parseJsonl(gunzipSync(readFileSync(f('localvec.rows.jsonl.gz'))));
  if (rows.length !== manifest.count || scale.length !== manifest.count || vecs.length !== manifest.count * DIMS) {
    throw new Error(`local index is inconsistent: ${rows.length} rows, ${scale.length} scales, ${vecs.length / DIMS} vectors, manifest ${manifest.count}`);
  }
  const byId = new Map(rows.map((r, i) => [r.id, i]));
  IDX = { manifest, vecs, scale, rows, byId };
  return IDX;
}

/** Does this index answer for this library mode (same collection, field and model)? */
export const servesMode = (idx, lm) => Boolean(idx && lm && idx.manifest.collection === lm.collection && idx.manifest.field === lm.embedField && idx.manifest.model === lm.embedModel);

/** Similarity of `q` to one row, for passages found by keyword. */
export function similarityOf(idx, q, i) {
  const o = i * DIMS;
  let s = 0;
  for (let j = 0; j < DIMS; j += 1) s += q[j] * idx.vecs[o + j];
  return s * idx.scale[i];
}
