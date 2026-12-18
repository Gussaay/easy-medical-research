// Embed the library passages with Gemini Embedding (768 dimensions, normalised)
// and save them next to the passages. Needs GEMINI_API_KEY.
//
// v2 (owner, 17 Dec 2026): the embed phase runs under a budget block
// (maxPassages, maxSpendUsd) and stops itself at either cap with a checkpoint;
// agent/library-stop.json is re-read before every batch; one ledger line per
// batch, committed. A free key costs nothing and is the default; a paid key is
// only ever run under a stated maxSpendUsd.
//
// Batch size is a quota question, not a preference. The key's quota is counted in
// input tokens a minute, and a request larger than that quota is refused every
// time, so a batch that is too big waits out the whole deadline and embeds
// nothing. EMBED_BATCH sets the start (30 passages, about 15,000 tokens, is the
// free tier's measured size) and a refusal that names a token quota halves it.
//   OUT=out/library BUDGET=... GEMINI_API_KEY=... node scripts/library/embed.mjs
import { readFileSync, writeFileSync, existsSync, appendFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { budgetFromEnv } from './v2/budget.mjs';
import { checkStop, Stopped } from './v2/stop.mjs';
import { recordBatch } from './v2/ledger.mjs';

const OUT = process.env.OUT || 'out/library';
const BUDGET = budgetFromEnv('embed');
const KEY = String(process.env.GEMINI_API_KEY || '').replace(/\s+/g, '');
const MODEL = process.env.EMBED_MODEL || 'gemini-embedding-001';
const LIBRARY = process.env.LIBRARY_ID || 'child-core-v2';
const EMBED_URL = String(process.env.EMBED_URL || 'https://generativelanguage.googleapis.com/v1beta/models').replace(/\/$/, '');
export const DIMS = 768;
// $0.15 per million input tokens, the price the plan uses; a free key is 0.
const PRICE_PER_TOKEN = String(process.env.EMBED_PAID || '') === '1' ? 0.15 / 1e6 : 0;
if (!KEY) { console.log('GEMINI_API_KEY is not set: nothing embedded.'); process.exit(1); }

const papers = new Map(JSON.parse(readFileSync(`${OUT}/papers.json`, 'utf8')).papers.map((p) => [p.id, p]));
const rows = gunzipSync(readFileSync(`${OUT}/passages.jsonl.gz`)).toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const vecPath = `${OUT}/embeddings.f32`;
const idsPath = `${OUT}/embeddings.ids.json`;
const done = existsSync(idsPath) ? JSON.parse(readFileSync(idsPath, 'utf8')) : [];
const vecs = existsSync(vecPath) ? new Float32Array(readFileSync(vecPath).buffer.slice(0)) : new Float32Array(0);
const out = new Float32Array(rows.length * DIMS);
out.set(vecs.slice(0, done.length * DIMS));
const ids = [...done];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// A free key is rate-limited: keep waiting on 429 until this many minutes have
// passed, then save and stop so the next job carries on.
const DEADLINE = Date.now() + Number(process.env.EMBED_MINUTES || 20) * 60000;

export function normalise(v) {
  let s = 0;
  for (const x of v) s += x * x;
  const n = Math.sqrt(s) || 1;
  return v.map((x) => x / n);
}

/** Write the checkpoint: the vectors and their ids, in step. */
function checkpoint() {
  writeFileSync(vecPath, Buffer.from(out.buffer, 0, ids.length * DIMS * 4));
  writeFileSync(idsPath, JSON.stringify(ids));
}

/** The cap, checked before every batch. A cap reached is a normal stop, not a failure. */
function capReached(spend) {
  if (ids.length >= Number(BUDGET.maxPassages)) return `maxPassages ${BUDGET.maxPassages}`;
  if (PRICE_PER_TOKEN > 0 && spend >= Number(BUDGET.maxSpendUsd)) return `maxSpendUsd ${BUDGET.maxSpendUsd}`;
  return '';
}

let tokens = 0;
let measuredTokens = 0;
let estimatedTokens = 0;
let spend = 0;
let batchStart = ids.length;
let stopReason = '';
const STARTED = Date.now();
const startedWith = ids.length;
// 30 passages is about 15,000 tokens, the free tier's measured size; a paid key
// takes the larger batch it can afford. Either way, a refusal that names a token
// quota halves it, because a request over the quota can never pass.
let batchSize = Math.max(1, Math.min(100, Number(process.env.EMBED_BATCH) || 30));
for (let i = ids.length; i < rows.length; ) {
  // the switch and the cap, re-read before the batch starts
  try { checkStop(); } catch (e) {
    if (e instanceof Stopped) { stopReason = `kill switch: ${e.reason}`; break; }
    throw e;
  }
  const capped = capReached(spend);
  if (capped) { stopReason = `cap reached: ${capped}`; break; }
  let res = null;
  let batch = null;
  for (let t = 0; Date.now() < DEADLINE; ) {
    batch = rows.slice(i, i + batchSize);
    const body = { requests: batch.map((r) => ({ model: `models/${MODEL}`, content: { parts: [{ text: r.text }] }, taskType: 'RETRIEVAL_DOCUMENT', title: papers.get(r.paperId)?.title?.slice(0, 300) || undefined, outputDimensionality: DIMS })) };
    const r = await fetch(`${EMBED_URL}/${MODEL}:batchEmbedContents`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': KEY }, body: JSON.stringify(body) });
    if (r.ok) { res = await r.json(); break; }
    const full = await r.text();
    const msg = full.slice(0, 300);
    if (r.status === 429 || r.status >= 500) {
      // Google's reason (quota name and limit, no paper text), first time only
      if (!globalThis.saidWhy) { globalThis.saidWhy = true; const q = [...full.matchAll(/"quota(?:Metric|Id|Value)":\s*"([^"]+)"/g)].map((m) => m[1]); console.log(`Google says: ${msg.replace(/\s+/g, ' ').replace(/key=[^&\s"]+/g, 'key=…').slice(0, 160)} | quota: ${q.join(', ') || 'not named'}`); }
      // A batch bigger than the per-minute token quota is refused however long it
      // waits: halve it and try again at once instead of waiting out the deadline.
      if (r.status === 429 && batchSize > 1 && /token/i.test(full)) {
        const before = batchSize;
        batchSize = Math.max(1, Math.floor(batchSize / 2));
        console.log(`the key's quota is smaller than the batch: ${before} -> ${batchSize} passages a request`);
        continue;
      }
      // A per-day quota does not come back inside this job: stop, checkpoint, and
      // let the next job (or the next run) carry on after the reset. Waiting would
      // spend the whole deadline doing nothing.
      if (r.status === 429 && /per\s*day|PerDay|daily/i.test(full)) {
        stopReason = 'daily quota exhausted; the next job carries on after the reset';
        break;
      }
      console.log(`wait (${r.status})`);
      await sleep(Math.min(15000 * 2 ** Math.min(t, 6), 15 * 60000, Math.max(0, DEADLINE - Date.now())));
      t += 1;
      continue;
    }
    throw new Error(`Embedding failed: ${r.status} ${msg}`);
  }
  if (!res) { stopReason = stopReason || 'job time is up'; break; } // keep what we have; the next job carries on
  if (!Array.isArray(res.embeddings) || res.embeddings.length !== batch.length) {
    throw new Error(`the key returned ${res.embeddings?.length ?? 0} vectors for ${batch.length} passages`);
  }
  // The API's own count when it sends one (EmbedContentResponse.usageMetadata),
  // the word estimate only when it does not: the cost figure is the API's.
  const reported = res.embeddings.reduce((n, e) => n + (Number(e.usageMetadata?.promptTokenCount) || 0), 0)
    || Number(res.usageMetadata?.promptTokenCount) || 0;
  res.embeddings.forEach((e, k) => { out.set(normalise(e.values), (i + k) * DIMS); ids.push(batch[k].id); });
  i += batch.length;
  const batchWords = batch.reduce((n, r) => n + r.words, 0);
  const batchTokens = reported || Math.round(batchWords * 1.33);
  if (reported) measuredTokens += reported; else estimatedTokens += Math.round(batchWords * 1.33);
  tokens += batchTokens;
  spend += batchTokens * PRICE_PER_TOKEN;
  checkpoint();
  // one ledger line per batch, committed, so a kill loses at most one batch
  const line = recordBatch({
    phase: 'embed', model: MODEL, units: batch.length, unit: 'passages',
    inputTokens: batchTokens, costUsd: batchTokens * PRICE_PER_TOKEN,
    cap: Number(BUDGET.maxPassages), capUnit: 'passages', stopReason: '', library: LIBRARY,
  });
  batchStart = ids.length;
  if (line.commit.reason && !globalThis.saidCommit) { globalThis.saidCommit = true; console.log(`ledger not committed: ${line.commit.reason}`); }
  if ((i / batchSize) % 20 === 0) console.log(`embedded ${ids.length}/${rows.length}`);
}
checkpoint();
const complete = ids.length >= rows.length;
const minutes = Math.round((Date.now() - STARTED) / 6000) / 10;
recordBatch({
  phase: 'embed', model: MODEL, units: ids.length - batchStart, unit: 'passages',
  inputTokens: 0, costUsd: 0, cap: Number(BUDGET.maxPassages), capUnit: 'passages',
  stopReason: stopReason || (complete ? 'complete' : 'paused'), library: LIBRARY,
});
writeFileSync(`${OUT}/progress.json`, JSON.stringify({
  library: LIBRARY, embedded: ids.length, of: rows.length, complete: ids.length >= rows.length,
  batch: batchSize, stopReason: stopReason || (complete ? 'complete' : 'paused'), at: new Date().toISOString(),
}, null, 1));
console.log(JSON.stringify({ embedded: ids.length, of: rows.length, tokensThisRun: tokens, measuredTokens, estimatedTokens, words: rows.slice(0, ids.length).reduce((n, r) => n + (Number(r.words) || 0), 0), approxTokensThisRun: tokens, approxSpendUsd: Math.round(spend * 1e6) / 1e6, model: MODEL, dims: DIMS, batch: batchSize, minutes, passagesPerMinute: minutes > 0 ? Math.round(((ids.length - startedWith) / minutes) * 10) / 10 : null, stopReason: stopReason || (complete ? 'complete' : 'paused') }));
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `complete=${complete}\n`);
