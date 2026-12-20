// Embed the library passages with Gemini Embedding (768 dimensions, normalised)
// and save them next to the passages.
//
// v2 (owner, 17 Dec 2026): the embed phase runs under a budget block
// (maxPassages, maxSpendUsd) and stops itself at either cap with a checkpoint;
// agent/library-stop.json is re-read before every batch; one ledger line per
// batch, committed. A free key costs nothing and is the default; a paid key is
// only ever run under a stated maxSpendUsd.
//
// Several keys (owner, 18 Dec 2026): GEMINI_API_KEYS takes a list, and each key
// gets its own worker, its own slice of the passages, its own vector file and its
// own ledger file. Nothing is shared, so one key being refused parks that worker
// and leaves the others running. Keys must be in different projects: Google counts
// the free quota per project, so keys in one project share one quota and gain
// nothing.
//
// Batch size is a quota question, not a preference. The quota is counted in input
// tokens a minute, and a request larger than that quota is refused every time, so
// a batch that is too big waits out the whole deadline and embeds nothing.
// EMBED_BATCH sets the start (30 passages, about 15,000 tokens, is the free
// tier's measured size), a refusal that names a token quota halves it, and once
// the quota is known each worker paces its requests to it instead of backing off
// blindly: sleeping after the quota has come back is the usual way a free run
// wastes hours.
//   OUT=out/library BUDGET=... GEMINI_API_KEYS=k1,k2 node scripts/library/embed.mjs
import { readFileSync, writeFileSync, existsSync, appendFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { budgetFromEnv } from './v2/budget.mjs';
import { checkStop, Stopped } from './v2/stop.mjs';
import { recordBatch, LEDGER_DIR } from './v2/ledger.mjs';

const OUT = process.env.OUT || 'out/library';
const BUDGET = budgetFromEnv('embed');
const MODEL = process.env.EMBED_MODEL || 'gemini-embedding-001';
const LIBRARY = process.env.LIBRARY_ID || 'child-core-v2';
const EMBED_URL = String(process.env.EMBED_URL || 'https://generativelanguage.googleapis.com/v1beta/models').replace(/\/$/, '');
export const DIMS = 768;
// $0.15 per million input tokens, the price the plan uses; a free key is 0.
const PRICE_PER_TOKEN = String(process.env.EMBED_PAID || '') === '1' ? 0.15 / 1e6 : 0;
const KEYS = String(process.env.GEMINI_API_KEYS || process.env.GEMINI_API_KEY || '')
  .split(/[,\s]+/).map((k) => k.trim()).filter(Boolean);
if (!KEYS.length) {
  // the pool is the five free keys and nothing else: no paid key is reached for here
  console.log('No free key is set (LIBRARY_GEMINI_FREE_KEY, _2, _3, _4, _5): nothing embedded, and no paid key is used.');
  process.exit(1);
}
const WORKERS = KEYS.length;

const papers = new Map(JSON.parse(readFileSync(`${OUT}/papers.json`, 'utf8')).papers.map((p) => [p.id, p]));
const rows = gunzipSync(readFileSync(`${OUT}/passages.jsonl.gz`)).toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const rowOf = new Map(rows.map((r, i) => [r.id, i]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DEADLINE = Date.now() + Number(process.env.EMBED_MINUTES || 20) * 60000;
const STARTED = Date.now();
const BATCH_START = Math.max(1, Math.min(100, Number(process.env.EMBED_BATCH) || 30));

export function normalise(v) {
  let s = 0;
  for (const x of v) s += x * x;
  const n = Math.sqrt(s) || 1;
  return v.map((x) => x / n);
}

const workerPath = (k, ext) => `${OUT}/embeddings.w${k}.${ext}`;
const ledgerFile = (k) => `${LEDGER_DIR(LIBRARY)}/ledger.embed-w${k}.jsonl`;

/** A worker's slice of the passages: every WORKERS-th one, so the slices stay even. */
const sliceOf = (k) => rows.map((_, i) => i).filter((i) => i % WORKERS === k);

/** One worker's checkpoint, refusing a resume written for a different number of keys. */
function loadWorker(k) {
  const idsPath = workerPath(k, 'json');
  const vecPath = workerPath(k, 'f32');
  if (!existsSync(idsPath)) return { ids: [], vecs: new Float32Array(0) };
  const saved = JSON.parse(readFileSync(idsPath, 'utf8'));
  if (saved.of !== WORKERS) {
    throw new Error(`${idsPath} was written by ${saved.of} workers and this run has ${WORKERS}: resharding needs a fresh embed, not a resume`);
  }
  const vecs = existsSync(vecPath) ? new Float32Array(readFileSync(vecPath).buffer.slice(0)) : new Float32Array(0);
  return { ids: saved.ids || [], vecs };
}

let embedded = 0;
let spend = 0;
let measuredTokens = 0;
let estimatedTokens = 0;
const perWorker = [];

/** The cap, checked before every batch. A cap reached is a normal stop, not a failure. */
function capReached() {
  if (embedded >= Number(BUDGET.maxPassages)) return `maxPassages ${BUDGET.maxPassages}`;
  if (PRICE_PER_TOKEN > 0 && spend >= Number(BUDGET.maxSpendUsd)) return `maxSpendUsd ${BUDGET.maxSpendUsd}`;
  return '';
}

async function worker(k, key) {
  const { ids, vecs } = loadWorker(k);
  const mine = sliceOf(k);
  const out = new Float32Array(rows.length * DIMS);
  out.set(vecs.slice(0, ids.length * DIMS));
  let batchSize = BATCH_START;
  let quota = 0;
  const window = [];
  const started = { at: Date.now(), passages: 0, tokens: 0, requests: 0 };
  let stopReason = '';
  let at = ids.length;
  const checkpoint = () => {
    writeFileSync(workerPath(k, 'f32'), Buffer.from(out.buffer, 0, at * DIMS * 4));
    writeFileSync(workerPath(k, 'json'), JSON.stringify({ worker: k, of: WORKERS, ids: ids.slice(0, at) }));
  };

  try {
  while (at < mine.length) {
    try { checkStop(); } catch (e) {
      if (e instanceof Stopped) { stopReason = `kill switch: ${e.reason}`; break; }
      throw e;
    }
    const capped = capReached();
    if (capped) { stopReason = `cap reached: ${capped}`; break; }
    const batchRows = mine.slice(at, at + batchSize).map((i) => rows[i]);
    const estTokens = Math.round(batchRows.reduce((n, r) => n + (Number(r.words) || 0), 0) * 1.33);
    if (quota) {
      for (;;) {
        // The pacer can wait a minute at a time, so it re-reads the stop conditions
        // itself. A stop, or a cap reached while it waits, has to end the wait where
        // it is: discovering it once the window has drained is the same bug as a cap
        // that only one loop honours.
        try { checkStop(); } catch (e) {
          if (e instanceof Stopped) { stopReason = `kill switch: ${e.reason}`; break; }
          throw e;
        }
        const cappedWhileWaiting = capReached();
        if (cappedWhileWaiting) { stopReason = `cap reached: ${cappedWhileWaiting}`; break; }
        const now = Date.now();
        while (window.length && now - window[0].t > 60000) window.shift();
        const used = window.reduce((n, w) => n + w.tokens, 0);
        if (used + estTokens <= quota || !window.length) break;
        await sleep(Math.max(1000, 60000 - (now - window[0].t) + 500));
      }
      if (stopReason) break;
    }
    let res = null;
    for (let attempt = 0; Date.now() < DEADLINE; ) {
      // The backoff sleeps here can be 15 s to 15 min, so this loop re-reads the
      // switch too rather than discovering a stop after the retries run out.
      try { checkStop(); } catch (e) {
        if (e instanceof Stopped) { stopReason = `kill switch: ${e.reason}`; break; }
        throw e;
      }
      const body = { requests: batchRows.map((r) => ({ model: `models/${MODEL}`, content: { parts: [{ text: r.text }] }, taskType: 'RETRIEVAL_DOCUMENT', title: papers.get(r.paperId)?.title?.slice(0, 300) || undefined, outputDimensionality: DIMS })) };
      const r = await fetch(`${EMBED_URL}/${MODEL}:batchEmbedContents`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body) });
      started.requests += 1;
      if (r.ok) { res = await r.json(); window.push({ t: Date.now(), tokens: estTokens }); break; }
      const full = await r.text();
      const msg = full.slice(0, 300);
      if (r.status !== 429 && r.status < 500) throw new Error(`Embedding failed: ${r.status} ${msg}`);
      const qv = Number((full.match(/"quotaValue":\s*"(\d+)"/) || [])[1]) || 0;
      const qid = (full.match(/"quotaId":\s*"([^"]+)"/) || [])[1] || '';
      if (!globalThis[`saidWhy${k}`]) {
        globalThis[`saidWhy${k}`] = true;
        console.log(`worker ${k}: Google says ${msg.replace(/\s+/g, ' ').replace(/key=[^&\s"]+/g, 'key=…').slice(0, 140)} | quota: ${qid || 'not named'} ${qv || ''}`);
      }
      if (/per\s*day|PerDay|daily/i.test(full)) { stopReason = 'daily quota exhausted; the next job carries on after the reset'; break; }
      if (r.status === 429 && batchSize > 1 && /token/i.test(full)) {
        const before = batchSize;
        batchSize = Math.max(1, Math.floor(batchSize / 2));
        console.log(`worker ${k}: quota is smaller than the batch: ${before} -> ${batchSize} passages a request`);
        break;
      }
      if (/token/i.test(full) && qv) quota = qv;
      const wait = Math.min(15000 * 2 ** Math.min(attempt, 6), 15 * 60000, Math.max(0, DEADLINE - Date.now()));
      console.log(`worker ${k}: wait ${Math.round(wait / 1000)}s (${r.status})`);
      await sleep(wait);
      attempt += 1;
    }
    if (!res) { stopReason = stopReason || 'job time is up'; break; }
    if (!Array.isArray(res.embeddings) || res.embeddings.length !== batchRows.length) {
      throw new Error(`worker ${k}: the key returned ${res.embeddings?.length ?? 0} vectors for ${batchRows.length} passages`);
    }
    const reported = res.embeddings.reduce((n, e) => n + (Number(e.usageMetadata?.promptTokenCount) || 0), 0) || 0;
    res.embeddings.forEach((e, j) => out.set(normalise(e.values), (at + j) * DIMS));
    ids.push(...batchRows.map((r) => r.id));
    at += batchRows.length;
    embedded += batchRows.length;
    const tokens = reported || estTokens;
    if (reported) measuredTokens += reported; else estimatedTokens += estTokens;
    spend += tokens * PRICE_PER_TOKEN;
    started.passages += batchRows.length;
    started.tokens += tokens;
    checkpoint();
    recordBatch({
      phase: 'embed', model: MODEL, units: batchRows.length, unit: 'passages',
      inputTokens: tokens, costUsd: tokens * PRICE_PER_TOKEN,
      cap: Number(BUDGET.maxPassages), capUnit: 'passages', stopReason: '', library: LIBRARY,
    }, { file: ledgerFile(k) });
    if (at % (batchSize * 10) < batchSize) console.log(`worker ${k}: ${at}/${mine.length}`);
  }
  } catch (e) {
    // one key failing must not lose the other workers' work: record it and let the
    // stitch and the ledger run as usual
    stopReason = `failed: ${String(e?.message || e).slice(0, 160)}`;
    console.log(`worker ${k} failed: ${stopReason}`);
  }
  checkpoint();
  // The closing line of a worker is a summary, not another batch. It used to carry
  // the worker's passage count in `units`, which is the same number the per-batch
  // lines above already hold, so anyone summing the file got exactly double: run 62
  // on 19 Dec wrote 3,600 passages and the ledger read 7,200. Units are 0 here and
  // the totals live in the note, where no total can pick them up.
  recordBatch({
    phase: 'embed', model: MODEL, units: 0, unit: 'passages', inputTokens: 0, costUsd: 0,
    cap: Number(BUDGET.maxPassages), capUnit: 'passages', stopReason: stopReason || (at >= mine.length ? 'complete' : 'paused'),
    note: `worker ${k} summary: ${started.passages} passages in ${started.requests} requests, ${at} of ${mine.length} in its slice`,
    library: LIBRARY,
  }, { file: ledgerFile(k) });
  const minutes = Math.round((Date.now() - started.at) / 6000) / 10;
  perWorker[k] = { worker: k, done: at, of: mine.length, passages: started.passages, requests: started.requests, batch: batchSize, quota, minutes, passagesPerMinute: minutes > 0 ? Math.round((started.passages / minutes) * 10) / 10 : null, stopReason: stopReason || (at >= mine.length ? 'complete' : 'paused') };
  return perWorker[k];
}

/** One vector file and one id list for load and the smoke test, in passage order. */
export function stitch() {
  const vecs = new Float32Array(rows.length * DIMS);
  const done = [];
  for (let k = 0; k < WORKERS; k += 1) {
    const idsPath = workerPath(k, 'json');
    if (!existsSync(idsPath)) continue;
    const saved = JSON.parse(readFileSync(idsPath, 'utf8'));
    if (saved.of !== WORKERS) continue;
    const v = new Float32Array(readFileSync(workerPath(k, 'f32')).buffer.slice(0));
    (saved.ids || []).forEach((id, j) => {
      const row = rowOf.get(id);
      if (row === undefined) return;
      vecs.set(v.subarray(j * DIMS, (j + 1) * DIMS), row * DIMS);
      done.push(row);
    });
  }
  done.sort((a, b) => a - b);
  writeFileSync(`${OUT}/embeddings.f32`, Buffer.from(vecs.buffer, 0, rows.length * DIMS * 4));
  writeFileSync(`${OUT}/embeddings.ids.json`, JSON.stringify(done.map((i) => rows[i].id)));
  return { stitched: done.length, of: rows.length };
}

const stitchedBefore = (() => {
  const p = `${OUT}/embeddings.ids.json`;
  if (!existsSync(p)) return 0;
  try { return JSON.parse(readFileSync(p, 'utf8')).length; } catch { return 0; }
})();
embedded = stitchedBefore;

if (process.argv.includes('--stitch')) {
  const r = stitch();
  console.log(JSON.stringify({ stitch: r }));
  process.exit(0);
}

await Promise.all(KEYS.map((key, k) => worker(k, key)));
const stitched = stitch();
const complete = stitched.stitched >= rows.length;
writeFileSync(`${OUT}/progress.json`, JSON.stringify({
  library: LIBRARY, embedded: stitched.stitched, of: rows.length, complete,
  workers: perWorker, stopReason: complete ? 'complete' : (perWorker.find((p) => p && p.stopReason && p.stopReason !== 'complete')?.stopReason || 'paused'),
  at: new Date().toISOString(),
}, null, 1));
const minutes = Math.round((Date.now() - STARTED) / 6000) / 10;
console.log(JSON.stringify({
  workers: WORKERS, embedded: stitched.stitched, of: rows.length,
  tokensThisRun: measuredTokens + estimatedTokens, measuredTokens, estimatedTokens,
  words: rows.reduce((n, r) => n + (Number(r.words) || 0), 0),
  model: MODEL, dims: DIMS, minutes,
  // the free tier's daily cap may be counted in requests, which run 60 tests, so
  // this is the number that says what a run cost: 1,239 passages is 13 requests at
  // a batch of 100, and 1,239 if the cap counts passages
  requests: perWorker.reduce((n, p) => n + (Number(p?.requests) || 0), 0),
  passagesPerRequest: (() => { const q = perWorker.reduce((n, p) => n + (Number(p?.requests) || 0), 0); return q ? Math.round((stitched.stitched / q) * 10) / 10 : null; })(),
  passagesPerMinute: minutes > 0 ? Math.round(((stitched.stitched - stitchedBefore) / minutes) * 10) / 10 : null,
  perWorker,
  stopReason: complete ? 'complete' : 'paused',
}));
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `complete=${complete}\n`);
