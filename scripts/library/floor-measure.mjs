// What does the Gemma question vector actually score against the Gemma passage
// vectors? One question in scope, one out of scope, every vector in the collection.
// Nothing here sets a floor: it reports the distribution so a floor can be measured
// against labelled questions rather than guessed.
//
//   FIREBASE_SA=... EMBED_MODEL_DIR=/tmp/embeddinggemma-300m node scripts/library/floor-measure.mjs
import { call, PROJECT } from './gcp.mjs';

const COLL = process.env.COLLECTION || 'passages-v2';
const DIMS = 768;
const THRESHOLDS = [0.74, 0.70, 0.65, 0.60, 0.55];
const QUESTIONS = [
  { label: 'zinc-in-scope', text: process.env.Q1 || 'zinc for acute diarrhoea in children under five' },
  { label: 'off-topic', text: process.env.Q2 || 'quarterly corporate income tax filing deadline for limited companies in Germany' },
];

const { embedQueryGemma } = await import(new URL('../../agent-functions/core/queryembed.js', import.meta.url).href);
const qs = [];
for (const q of QUESTIONS) {
  const v = Float32Array.from(await embedQueryGemma(q.text));
  if (v.length !== DIMS) throw new Error(`${q.label}: ${v.length} dims, expected ${DIMS}`);
  let n2 = 0;
  for (let i = 0; i < v.length; i += 1) n2 += v[i] * v[i];
  qs.push({ ...q, v, norm: Math.sqrt(n2) });
}

const stats = qs.map((q) => ({ label: q.label, n: 0, max: -2, min: 2, sum: 0, counts: Object.fromEntries(THRESHOLDS.map((t) => [t, 0])), top: [] }));

let offset = 0, docs = 0;
for (;;) {
  const r = await call('POST', '/documents:runQuery', {
    structuredQuery: {
      from: [{ collectionId: COLL }],
      select: { fields: [{ fieldPath: 'paperId' }, { fieldPath: 'embeddingGemma' }] },
      limit: 300, offset,
    },
  });
  if (!r.ok) { console.log(`query failed at offset ${offset}: ${r.status} ${r.msg}`); process.exit(1); }
  const rows = (Array.isArray(r.j) ? r.j : []).filter((x) => x.document);
  for (const row of rows) {
    const f = row.document.fields || {};
    const vals = f.embeddingGemma?.mapValue?.fields?.value?.arrayValue?.values;
    if (!vals || vals.length !== DIMS) continue;
    const docId = row.document.name.split('/').pop();
    const paperId = f.paperId?.stringValue || '';
    let n2 = 0;
    const arr = new Float64Array(DIMS);
    for (let i = 0; i < DIMS; i += 1) { const x = vals[i].doubleValue ?? vals[i].integerValue ?? 0; arr[i] = x; n2 += x * x; }
    const norm = Math.sqrt(n2);
    if (!norm) continue;
    docs += 1;
    for (let k = 0; k < qs.length; k += 1) {
      const q = qs[k], s = stats[k];
      let dot = 0;
      for (let i = 0; i < DIMS; i += 1) dot += q.v[i] * arr[i];
      const sim = dot / (q.norm * norm);
      s.n += 1; s.sum += sim;
      if (sim > s.max) s.max = sim;
      if (sim < s.min) s.min = sim;
      for (const t of THRESHOLDS) if (sim >= t) s.counts[t] += 1;
      if (s.top.length < 5 || sim > s.top[s.top.length - 1].sim) {
        s.top.push({ sim: +sim.toFixed(6), docId, paperId });
        s.top.sort((a, b) => b.sim - a.sim);
        if (s.top.length > 5) s.top.pop();
      }
    }
  }
  if (rows.length < 300) break;
  offset += 300;
  if (offset % 3000 === 0) console.log(`scanned ${docs} vectors`);
}

console.log(`scanned ${docs} vectors in ${COLL}`);
for (const s of stats) {
  const pct = Object.fromEntries(THRESHOLDS.map((t) => [t, s.n ? +((100 * s.counts[t]) / s.n).toFixed(3) : null]));
  console.log(`FLOORMEASURE ${JSON.stringify({
    question: s.label, collection: COLL, n: s.n, max: +s.max.toFixed(6), mean: +(s.sum / Math.max(1, s.n)).toFixed(6), min: +s.min.toFixed(6),
    counts: s.counts, percentClearing: pct,
    hiddenBy074That060WouldKeep: s.counts[0.60] - s.counts[0.74],
    hiddenBy074That055WouldKeep: s.counts[0.55] - s.counts[0.74],
    top: s.top,
  })}`);
}

// Titles only, for the top hits, so the best match can be judged without putting any
// passage text in a public log.
const papers = [...new Set(stats.flatMap((s) => s.top.map((t) => t.paperId)).filter(Boolean))];
if (papers.length) {
  const r = await call('POST', '/documents:batchGet', {
    documents: papers.map((p) => `projects/${PROJECT}/databases/(default)/documents/papers-v2/${p}`),
    mask: { fieldPaths: ['title'] },
  });
  if (r.ok) for (const row of Array.isArray(r.j) ? r.j : []) {
    const t = row.found?.fields?.title?.stringValue;
    if (t) console.log(`FLOORTITLE ${JSON.stringify({ paperId: row.found.name.split('/').pop(), title: t.slice(0, 160) })}`);
  }
}
