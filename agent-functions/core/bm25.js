// Keyword search inside the Cloud Function, for the v1 library (~2,500
// papers, tens of thousands of passages). The index is built once with the
// library and loaded into memory when a function instance starts.
import { terms } from './text.js';

const K1 = 1.2;
const B = 0.75;

/**
 * passages: [{ id, text, section? }] -> compact index object.
 *
 * Two passes over the passages (count, then fill typed arrays) instead of one pass into
 * a Map of JS arrays: the same index, but a 1.2M-passage library (phase 1, 24 Dec 2026)
 * would need several GB of JS arrays the one-pass way. The output is identical: vocab
 * sorted, each term's postings in passage order.
 */
export function buildIndex(passages) {
  const ids = new Array(passages.length);
  const lens = new Uint32Array(passages.length);
  const df = new Map();
  const termsOf = (p) => terms(`${p.section || ''} ${p.text}`);
  for (let doc = 0; doc < passages.length; doc += 1) {
    const p = passages[doc];
    ids[doc] = p.id;
    const ts = termsOf(p);
    lens[doc] = ts.length;
    for (const t of new Set(ts)) df.set(t, (df.get(t) || 0) + 1);
  }
  const vocab = [...df.keys()].sort();
  const at = new Map();
  const offsets = new Uint32Array(vocab.length + 1);
  let total = 0;
  vocab.forEach((t, i) => { offsets[i] = total; at.set(t, i); total += df.get(t); });
  offsets[vocab.length] = total;
  df.clear();
  const cursor = offsets.slice(0, vocab.length);
  const docs = new Uint32Array(total);
  const tfs = new Uint16Array(total);
  for (let doc = 0; doc < passages.length; doc += 1) {
    const tf = new Map();
    for (const t of termsOf(passages[doc])) tf.set(t, (tf.get(t) || 0) + 1);
    for (const [t, c] of tf) {
      const i = at.get(t);
      const j = cursor[i]++;
      docs[j] = doc;
      tfs[j] = Math.min(c, 65535);
    }
  }
  return { ids, lens, vocab, offsets, docs, tfs };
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

/**
 * The index as one file, for libraries too big for one JSON string (V8 stops near 512 MB;
 * a 1.2M-passage index is over 1 GB as base64). Binary layout: "BM25BIN2", a uint32 header
 * length, a JSON header (array lengths), ids and vocab as newline-joined UTF-8, then the
 * raw lens, offsets, docs and tfs arrays. The file keeps its old name (bm25.json.gz) so no
 * workflow changes; readIndexFile takes either form.
 */
const MAGIC = Buffer.from('BM25BIN2');
export function serializeBinary(ix) {
  const ids = Buffer.from(ix.ids.join('\n'), 'utf8');
  const vocab = Buffer.from(ix.vocab.join('\n'), 'utf8');
  const raw = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
  const parts = [ids, vocab, raw(ix.lens), raw(ix.offsets), raw(ix.docs), raw(ix.tfs)];
  const header = Buffer.from(JSON.stringify({ v: 2, n: ix.ids.length, terms: ix.vocab.length, bytes: parts.map((b) => b.byteLength) }), 'utf8');
  const len = Buffer.alloc(4);
  len.writeUInt32LE(header.byteLength);
  return Buffer.concat([MAGIC, len, header, ...parts]);
}

export function deserializeBinary(buf) {
  if (!buf.subarray(0, 8).equals(MAGIC)) throw new Error('not a binary keyword index');
  const hl = buf.readUInt32LE(8);
  const h = JSON.parse(buf.toString('utf8', 12, 12 + hl));
  let at = 12 + hl;
  const take = (n) => { const b = buf.subarray(at, at + n); at += n; return b; };
  const [bi, bv, bl, bo, bd, bt] = h.bytes;
  const ids = h.n ? take(bi).toString('utf8').split('\n') : (take(bi), []);
  const vocab = h.terms ? take(bv).toString('utf8').split('\n') : (take(bv), []);
  const typed = (b, Type) => { const c = new Uint8Array(b.byteLength); c.set(b); return new Type(c.buffer); };
  return { ids, vocab, lens: typed(take(bl), Uint32Array), offsets: typed(take(bo), Uint32Array), docs: typed(take(bd), Uint32Array), tfs: typed(take(bt), Uint16Array) };
}

/**
 * The bytes to gzip into bm25.json.gz: the old JSON form while it fits (so a function
 * built from older code still reads it), the binary form past 300k passages.
 */
export function serializeIndex(ix) {
  return ix.ids.length > 300000 ? serializeBinary(ix) : Buffer.from(serialize(ix), 'utf8');
}

/** Read an index file written in either form (gzip of JSON, or gzip of the binary layout). */
export function readIndexBuffer(gunzipped) {
  return gunzipped.subarray(0, 8).equals(MAGIC) ? deserializeBinary(gunzipped) : deserialize(JSON.parse(gunzipped.toString('utf8')));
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
