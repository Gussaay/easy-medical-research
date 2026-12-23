// How good is the library search? Recall@8, Precision@8, MRR and nDCG for several
// versions of the search, side by side, on the same questions (23 Dec 2026).
//
// No Firestore, no API key, no cost: the release bundle, the in-memory index, local
// Gemma and the deployed search path (core/librarypass.js) on a runner or a laptop.
//
//   DATA=<dir with idx/ papers.json bm25.json.gz>  EMBED_MODEL_DIR=...  [RERANK_MODEL_DIR=...]
//   node scripts/library/retrieval-eval.mjs run      -> OUT_DIR/runs*.json, OUT_DIR/pool*.json (what is not judged yet)
//     SHARD=0/2 and SHARD=1/2 side by side halve the time; question vectors are kept in OUT_DIR
//   node scripts/library/retrieval-eval.mjs score    -> scores from runs.json and the judgments
//
// Judgments: agent/testset/retrieval-judgments.json, { [question id]: { [passage id]: 0|1|2 } }.
// 2 answers the question, 1 is on its subject and useful, 0 is not. The passages judged
// are the pooled top 8 of every version, shown without saying which version found them,
// so recall is recall of the pool and compares versions; it is not recall of the library.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { deserialize } from '../../agent-functions/core/bm25.js';
import { topK, similarityOf } from '../../agent-functions/core/localindex.js';
import { prefilter } from '../../agent-functions/core/prefilter.js';
import { searchPassages } from '../../agent-functions/core/librarypass.js';
import { searchWithFallback } from '../../agent-functions/core/searchfallback.js';
import { resolveMode, floorFor } from '../../agent-functions/core/librarymode.js';
import { summarise } from '../../agent-functions/core/retrievalmetrics.js';
import { loadIndex } from './index-guard.mjs';

const DATA = process.env.DATA || 'out/library';
const OUT = process.env.OUT_DIR || 'out/retrieval';
const JUDGED = process.env.JUDGMENTS || 'agent/testset/retrieval-judgments.json';
const read = (f) => JSON.parse(readFileSync(f, 'utf8'));
const judged = existsSync(JUDGED) ? read(JUDGED).judgments : {};
mkdirSync(OUT, { recursive: true });

const ENGLISH_OFF = [29, 32, 33, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 55, 56, 57, 58, 59, 60].map((n) => `OUT-EN-${n}`);
const every = (list, n) => { const k = list.length / n; return Array.from({ length: Math.min(n, list.length) }, (_, i) => list[Math.floor(i * k)]); };
export function questions() {
  const en = read('agent/ab/papers-floor-questions.json');
  const ar = read('agent/ab/papers-floor-questions-ar.json');
  const th = read('agent/testset/thesis-ftt.json').questions;
  const off = (s) => { const ids = new Set(s.off_corpus || ENGLISH_OFF); return s.out_of_scope.filter((q) => ids.has(q.id)); };
  const pick = (set, list) => list.map((q) => ({ set, id: q.id, question: q.question }));
  // a fixed, evenly spaced sample is judged; every off-corpus question is run
  return [...pick('en', every(en.in_scope, 16)), ...pick('ar', every(ar.in_scope, 12)), ...pick('thesis', every(th, 12)), ...pick('off', [...off(en), ...off(ar)])];
}

/** The versions compared. topic: narrow to one library topic; filterFirst: fit check before the cut. */
const VARIANTS = {
  'live, as the app shows it': { topic: true, filterFirst: false, appFloor: 0.74 }, // the app's own old floor on top
  'live (22 Dec)': { topic: true, filterFirst: false },
  'fit check first': { topic: true, filterFirst: true },
  'fit first, whole library': { topic: false, filterFirst: true },
  'fit first + reranker': { topic: true, filterFirst: true, rerank: true },
  'fit first, whole library + reranker': { topic: false, filterFirst: true, rerank: true },
  'keyword only': { topic: true, filterFirst: true, noVector: true },
};

async function run() {
  const { embedQueryGemma } = await import('../../agent-functions/core/queryembed.js');
  const { crossEncoder, rerankAvailable } = await import('../../agent-functions/core/rerank.js');
  const idx = loadIndex(`${DATA}/idx`);
  idx.byId = new Map(idx.rows.map((r, i) => [r.id, i]));
  const papers = Object.fromEntries(read(`${DATA}/papers.json`).papers.map((p) => [p.id, p]));
  const index = deserialize(JSON.parse(gunzipSync(readFileSync(`${DATA}/bm25.json.gz`)).toString('utf8')));
  const lm = resolveMode({});
  const row = (i, similarity) => { const r = idx.rows[i]; return { id: r.id, paperId: r.paperId, section: r.section, sectionType: r.sectionType, text: r.text, similarity }; };
  const use = Object.entries(VARIANTS).filter(([, v]) => !v.rerank || rerankAvailable());
  const [shard, shards] = (process.env.SHARD || '0/1').split('/').map(Number);
  const tag = shards > 1 ? `-${shard}` : '';
  const vf = `${OUT}/vectors${tag}.json`;
  const vectors = existsSync(vf) ? read(vf) : {};
  const runs = []; const pool = [];
  const ms = {};
  for (const q of questions().filter((_, i) => i % shards === shard)) {
    const v = Float32Array.from(vectors[q.question] ||= await embedQueryGemma(q.question));
    const got = {};
    const texts = new Map();
    for (const [name, o] of use) {
      const near = (topic, k) => topK(v, idx.vecs, idx.scale, k, (i) => idx.rows[i].servable !== false && (!topic || idx.rows[i].topic === topic)).map(({ i, similarity }) => row(i, similarity));
      const deps = {
        index, papers,
        getPassages: async (ids) => new Map(ids.filter((id) => idx.byId.has(id)).map((id) => { const i = idx.byId.get(id); return [id, row(i, similarityOf(idx, v, i))]; })),
        vectorSearch: async (_, k) => { if (o.noVector) return []; const topic = o.topic ? prefilter(q.question).topic : null; return (await searchWithFallback({ topic, filtered: async () => near(topic, k), unfiltered: async () => near(null, k) })).docs; },
        ...(o.rerank ? { scorer: crossEncoder } : {}),
      };
      const t = Date.now();
      let { shown } = await searchPassages(q.question, deps, { floor: floorFor(lm, q.question), filterFirst: o.filterFirst });
      if (q.set !== 'off') (ms[name] ||= []).push(Date.now() - t);
      if (o.appFloor) shown = shown.filter((p) => p.similarity >= o.appFloor);
      got[name] = shown.map((p) => p.id);
      for (const p of shown) texts.set(p.id, p);
    }
    runs.push({ ...q, got });
    if (q.set !== 'off') for (const id of [...texts.keys()].sort()) if (judged[q.id]?.[id] === undefined) { const p = texts.get(id); pool.push({ q: q.id, question: q.question, id, title: papers[p.paperId]?.title || '', section: p.section, text: p.text }); }
  }
  const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
  writeFileSync(vf, JSON.stringify(vectors));
  writeFileSync(`${OUT}/runs${tag}.json`, JSON.stringify({ index: idx.manifest.built, passages: idx.rows.length, medianMs: Object.fromEntries(Object.entries(ms).map(([k, a]) => [k, median(a)])), runs }));
  writeFileSync(`${OUT}/pool${tag}.json`, JSON.stringify(pool));
  console.log(`${runs.length} questions, ${pool.length} passages still to judge`);
}

function score() {
  const parts = ['', '-0', '-1', '-2', '-3'].map((t) => `${OUT}/runs${t}.json`).filter(existsSync).map(read);
  const runs = parts.flatMap((p) => p.runs);
  const { passages } = parts[0];
  const medianMs = Object.fromEntries(Object.keys(parts[0].medianMs).map((k) => [k, Math.round(parts.reduce((a, p) => a + p.medianMs[k], 0) / parts.length)]));
  if (new Set(runs.map((r) => r.id)).size !== runs.length) throw new Error('a question appears twice: clear old runs*.json first');
  const names = Object.keys(runs[0].got);
  const round = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(3) : v]));
  const out = {};
  let unjudged = 0;
  for (const name of names) {
    const rows = (set) => runs.filter((r) => r.set !== 'off' && (!set || r.set === set)).map((r) => {
      const rel = judged[r.id] || {};
      for (const id of r.got[name]) if (rel[id] === undefined) unjudged += 1;
      return { got: r.got[name], rel };
    });
    const off = runs.filter((r) => r.set === 'off');
    out[name] = { ...round(summarise(rows())), offCorpusShown: off.filter((r) => r.got[name].length).length, offCorpus: off.length, medianMs: medianMs[name], bySet: Object.fromEntries(['en', 'ar', 'thesis'].map((s) => [s, round(summarise(rows(s)))])) };
  }
  // Is a difference more than chance? Paired bootstrap over questions, 95% interval.
  const base = process.env.BASE || 'fit check first';
  for (const name of names.filter((n) => n !== base)) {
    const one = (r, n, m) => summarise([{ got: r.got[n], rel: judged[r.id] || {} }])[m];
    const able = runs.filter((r) => r.set !== 'off' && Object.values(judged[r.id] || {}).some((g) => g >= 1));
    out[name].against = Object.fromEntries(['recall', 'precision3', 'ndcg'].map((m) => {
      const d = able.map((r) => (one(r, name, m) ?? 0) - (one(r, base, m) ?? 0));
      let seed = 1; const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
      const means = Array.from({ length: 2000 }, () => { let s = 0; for (let i = 0; i < d.length; i += 1) s += d[Math.floor(rnd() * d.length)]; return s / d.length; }).sort((a, b) => a - b);
      return [m, [means[50], d.reduce((a, b) => a + b, 0) / d.length, means[1949]].map((x) => +x.toFixed(3))];
    }));
  }
  const report = { passages, unjudged, variants: out };
  writeFileSync(`${OUT}/scores.json`, JSON.stringify(report, null, 1));
  console.table(Object.fromEntries(Object.entries(out).map(([k, { bySet: _b, questions: _q, against: _a, ...v }]) => [k, v])));
  console.log(`difference from "${base}" (low, mean, high):`);
  console.table(Object.fromEntries(Object.entries(out).filter(([, v]) => v.against).map(([k, v]) => [k, Object.fromEntries(Object.entries(v.against).map(([m, x]) => [m, x.join('  ')]))])));
  for (const s of ['en', 'ar', 'thesis']) console.table(Object.fromEntries(Object.entries(out).map(([k, v]) => [`${s}: ${k}`, v.bySet[s]])));
  if (unjudged) { console.log(`${unjudged} shown passages have no judgment (counted as not relevant): judge ${OUT}/pool.json first`); process.exitCode = 1; }
}

if (process.argv[2] === 'score') score(); else await run();
