// Keyword search inside the Cloud Function, for the v1 library (~2,500
// papers, tens of thousands of passages). The index is built once with the
// library and loaded into memory when a function instance starts.
import { terms } from './text.js';

const K1 = 1.2;
const B = 0.75;

/** passages: [{ id, text, section? }] -> compact index object. */
export function buildIndex(passages) {
  const ids = [];
  const lens = [];
  const post = new Map(); // term -> [doc, tf, doc, tf, ...]
  passages.forEach((p, doc) => {
    ids.push(p.id);
    const ts = terms(`${p.section || ''} ${p.text}`);
    lens.push(ts.length);
    const tf = new Map();
    for (const t of ts) tf.set(t, (tf.get(t) || 0) + 1);
    for (const [t, c] of tf) {
      let a = post.get(t);
      if (!a) { a = []; post.set(t, a); }
      a.push(doc, Math.min(c, 65535));
    }
  });
  const vocab = [...post.keys()].sort();
  const offsets = new Uint32Array(vocab.length + 1);
  let total = 0;
  vocab.forEach((t, i) => { offsets[i] = total; total += post.get(t).length / 2; });
  offsets[vocab.length] = total;
  const docs = new Uint32Array(total);
  const tfs = new Uint16Array(total);
  vocab.forEach((t, i) => {
    const a = post.get(t);
    for (let j = 0; j < a.length; j += 2) { docs[offsets[i] + j / 2] = a[j]; tfs[offsets[i] + j / 2] = a[j + 1]; }
  });
  return { ids, lens: Uint32Array.from(lens), vocab, offsets, docs, tfs };
}

const b64 = (arr) => Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength).toString('base64');
function fromB64(s, Type) {
  const buf = Buffer.from(s, 'base64');
  const copy = new Uint8Array(buf.byteLength);
  copy.set(buf);
  return new Type(copy.buffer);
}

export function serialize(ix) {
  return JSON.stringify({ v: 1, ids: ix.ids, vocab: ix.vocab, lens: b64(ix.lens), offsets: b64(ix.offsets), docs: b64(ix.docs), tfs: b64(ix.tfs) });
}

export function deserialize(json) {
  const o = typeof json === 'string' ? JSON.parse(json) : json;
  return { ids: o.ids, vocab: o.vocab, lens: fromB64(o.lens, Uint32Array), offsets: fromB64(o.offsets, Uint32Array), docs: fromB64(o.docs, Uint32Array), tfs: fromB64(o.tfs, Uint16Array) };
}

function prepare(ix) {
  if (ix._term) return ix;
  ix._term = new Map(ix.vocab.map((t, i) => [t, i]));
  let sum = 0;
  for (const l of ix.lens) sum += l;
  ix._avg = ix.lens.length ? sum / ix.lens.length : 1;
  return ix;
}

/** BM25 over query terms (already English keyword terms). -> [{ id, score }] best first. */
export function search(ix, queryTerms, k = 20) {
  prepare(ix);
  const N = ix.ids.length;
  const scores = new Map();
  for (const t of new Set(queryTerms)) {
    const i = ix._term.get(t);
    if (i === undefined) continue;
    const from = ix.offsets[i];
    const to = ix.offsets[i + 1];
    const df = to - from;
    const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
    for (let j = from; j < to; j += 1) {
      const d = ix.docs[j];
      const tf = ix.tfs[j];
      const s = idf * ((tf * (K1 + 1)) / (tf + K1 * (1 - B + (B * ix.lens[d]) / ix._avg)));
      scores.set(d, (scores.get(d) || 0) + s);
    }
  }
  return [...scores].sort((a, b) => b[1] - a[1]).slice(0, k).map(([d, score]) => ({ id: ix.ids[d], score }));
}
