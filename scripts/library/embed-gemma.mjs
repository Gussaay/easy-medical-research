// Embed the library passages with EmbeddingGemma-300M, on this machine, and save
// the vectors next to the passages.
//
// Why a second embedder: gemini-embedding-001 costs a free-tier quota that the
// ledger measures at about 1,000 passages a day per account, so a 26,781-passage
// corpus takes about five days across five keys. EmbeddingGemma-300M is 768
// dimensions like the old model, runs on the CPU of whatever machine this is,
// costs nothing, and the measured rate is 2.1 passages a second on one core
// (2.1 / 4 threads on a four-core runner).
//
// The vectors land in their own checkpoint (`gemma.ids.json` / `gemma.f32`) and in
// their own Firestore field (`embeddingGemma`), never over the old `embedding`
// field. A 768-dimension vector from a different model is accepted by Firestore
// without a word, and a mixed index does not error, it just returns the wrong
// passage with a confident score. The field name and the `embedModel` stamped on
// every document are what make that impossible to do by accident.
//
// Resumable: the checkpoint is the record of what is done. Kill it, run it again,
// it carries on. The kill switch and the embed budget are the same ones the Gemini
// embedder honours, so a run file that stops one stops this.
//
//   OUT=out/library node scripts/library/embed-gemma.mjs
//   GEMMA_MODEL_DIR=/tmp/embeddinggemma-300m   where the ONNX files are (fetched if absent)
//   GEMMA_THREADS=4                            intra-op threads
//   GEMMA_MAXLEN=256                           tokens per passage
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync, createWriteStream, renameSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { gunzipSync } from 'node:zlib';
import { budgetFromEnv } from './v2/budget.mjs';
import { checkStop, Stopped } from './v2/stop.mjs';
import { recordBatch } from './v2/ledger.mjs';
import { parseJsonl, gzipJsonl } from '../../agent-functions/core/jsonl.js';

const OUT = process.env.OUT || 'out/library';
const LIBRARY = process.env.LIBRARY_ID || 'child-core-v2';
const BUDGET = budgetFromEnv('embed');
const MODEL = 'embeddinggemma-300m';
export const DIMS = 768;
const DIR = process.env.GEMMA_MODEL_DIR || '/tmp/embeddinggemma-300m';
// Sharding (owner, 2026-12-20): four runs in parallel, each taking its share of the
// corpus so the library is not half-embedded for ten hours. The split is by a stable
// hash of the passage id, never by position in a list that two runs could read
// differently: two shards can never claim the same id, and a resume recomputes the same
// split because the id is the input.
const SHARD = Number(process.env.GEMMA_SHARD || 0);
const SHARDS = Math.max(1, Number(process.env.GEMMA_SHARDS || 1));
const inShard = (id) => {
  if (SHARDS <= 1) return true;
  let h = 0;
  const str = String(id);
  for (let i = 0; i < str.length; i += 1) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h % SHARDS === SHARD;
};
const THREADS = Math.max(1, Number(process.env.GEMMA_THREADS) || 1);
const MAXLEN = Math.max(16, Number(process.env.GEMMA_MAXLEN) || 256);
const BATCH = Math.max(1, Number(process.env.GEMMA_BATCH) || 64);
const HF = process.env.GEMMA_REPO || 'onnx-community/embeddinggemma-300m-ONNX';
// The ONNX files live under onnx/ in that repo, the tokenizer files at the root. Asking
// for model.onnx at the root returns 404, which is what a machine with no cache sees:
// this only ever worked where the files were already downloaded.
const ONNX_DIR = process.env.GEMMA_ONNX_DIR || 'onnx';
// Which export to run, and it is not a free choice: every number this switch rests on
// (the twenty questions, the floor, the forty-passage check) was measured on the
// quantized export, 309 MB. The fp32 export is 1.2 GB and produces different vectors -
// cosine 0.994 and 0.990 on two passages, close enough to look right and not the same
// model. A run that silently swapped one for the other would move the whole index for a
// reason nobody recorded, so the variant is named here and checked against the
// checkpoint.
const VARIANT = process.env.GEMMA_VARIANT || 'quantized';
const VARIANTS = {
  quantized: { onnx: 'model_quantized.onnx', data: 'model_quantized.onnx_data', minData: 200000000 },
  fp16: { onnx: 'model_fp16.onnx', data: 'model_fp16.onnx_data', minData: 400000000 },
  fp32: { onnx: 'model.onnx', data: 'model.onnx_data', minData: 1000000000 },
};
if (!VARIANTS[VARIANT]) throw new Error(`GEMMA_VARIANT ${VARIANT} is not one of ${Object.keys(VARIANTS).join(', ')}`);
const V = VARIANTS[VARIANT];
const FILES = [
  { name: V.onnx, remote: `${ONNX_DIR}/${V.onnx}`, min: 1000 },
  { name: V.data, remote: `${ONNX_DIR}/${V.data}`, min: V.minData },
  { name: 'tokenizer.json', remote: 'tokenizer.json', min: 1000 },
  { name: 'tokenizer_config.json', remote: 'tokenizer_config.json', min: 1000 },
  { name: 'special_tokens_map.json', remote: 'special_tokens_map.json', min: 10 },
];
// EmbeddingGemma is trained with task prefixes. The document side is this one and
// the query side is in agent-functions/core/queryembed.js; a corpus embedded with
// one prefix and queried with the other is a different model in practice.
//
// The paper's title is part of the input when there is one, because the Gemini
// embedder this replaces sent it too (embed.mjs passes `title` with
// RETRIEVAL_DOCUMENT), and a title is the cheapest context a passage has. That is a
// judgement, not a measurement: it makes the new vectors describe the same text the
// old ones did. GEMMA_USE_TITLE=0 turns it off, and the checkpoint records which
// mode wrote it, so a corpus cannot be half one and half the other.
const USE_TITLE = String(process.env.GEMMA_USE_TITLE ?? '1') !== '0';
const PREFIX = process.env.GEMMA_DOC_PREFIX || 'title: none | text: ';
const titlePrefix = (title) => `title: ${String(title || '').replace(/\s+/g, ' ').trim().slice(0, 300) || 'none'} | text: `;
const CAP = Number(BUDGET.maxPassages) || 0;

const idsPath = `${OUT}/gemma.ids.json`;
const vecPath = `${OUT}/gemma.f32`;
// GEMMA_FETCH_ONLY=1: only put the model files in GEMMA_MODEL_DIR (a job that searches but embeds nothing)
if (process.env.GEMMA_FETCH_ONLY === '1') { await ensureModel(); console.log(`model ready in ${DIR}`); process.exit(0); }
const rows = parseJsonl(gunzipSync(readFileSync(`${OUT}/passages.jsonl.gz`))).filter((r) => inShard(r.id));
if (SHARDS > 1) console.log(`shard ${SHARD} of ${SHARDS}: ${rows.length} passages by id hash`);
// The titles live in papers.json, written by the merge. Without it every passage gets
// the "title: none" prefix, which is what the guideline chunks get and is still valid.
const titles = new Map();
try {
  for (const p of JSON.parse(readFileSync(`${OUT}/papers.json`, 'utf8')).papers || []) titles.set(p.id, p.title || '');
} catch { /* no papers file: titles stay empty */ }
const textOf = (r) => (USE_TITLE && titles.get(r.paperId) ? titlePrefix(titles.get(r.paperId)) : PREFIX) + r.text;
const done = existsSync(idsPath) ? JSON.parse(readFileSync(idsPath, 'utf8')) : { ids: [], model: MODEL, dims: DIMS, maxlen: MAXLEN, prefix: PREFIX, useTitle: USE_TITLE, variant: VARIANT };
if (done.model !== MODEL || done.dims !== DIMS) throw new Error(`${idsPath} holds ${done.model}/${done.dims}, this run is ${MODEL}/${DIMS}: that is a different index, not a resume`);
if (done.maxlen !== MAXLEN || done.prefix !== PREFIX || Boolean(done.useTitle) !== USE_TITLE || (done.variant || 'quantized') !== VARIANT) {
  throw new Error(`${idsPath} was written at maxlen ${done.maxlen}, prefix ${JSON.stringify(done.prefix)}, useTitle ${Boolean(done.useTitle)}, variant ${done.variant || 'quantized'}: a resume must keep all four or every vector in it means something else`);
}
const have = new Set(done.ids);
let vecs = existsSync(vecPath) ? new Float32Array(readFileSync(vecPath).buffer.slice(0)) : new Float32Array(0);

/**
 * Fetch the ONNX files once, so the script needs no network after the first run.
 *
 * Loud on purpose: a missing file is a failed run, not something to discover later as a
 * session that will not load. Every file is checked after the fetch by name and size, and
 * the run exits non-zero listing what is missing.
 */
function missingFiles() {
  return FILES.filter((f) => {
    try {
      const st = statSync(`${DIR}/${f.name}`);
      return !(st.isFile() && st.size >= f.min);
    } catch { return true; }
  }).map((f) => `${f.name} (want ${f.remote})`);
}

async function ensureModel() {
  const missing = missingFiles();
  if (!missing.length) return;
  mkdirSync(DIR, { recursive: true });
  for (const f of FILES) {
    if (!missingFiles().some((m) => m.startsWith(f.name))) continue;
    const url = `https://huggingface.co/${HF}/resolve/main/${f.remote}`;
    console.log(`fetching ${f.remote} from ${HF}`);
    let r;
    try {
      r = await fetch(url, { redirect: 'follow' });
    } catch (e) {
      console.error(`model fetch failed for ${f.remote}: ${e.message}`);
      continue;
    }
    if (!r.ok) { console.error(`model fetch failed for ${f.remote}: ${r.status} ${r.statusText} ${url}`); continue; }
    // Streamed to disk: model.onnx_data is 309 MB, and holding it in memory twice is
    // how this dies with exit 137 on a small runner instead of failing politely.
    const tmp = `${DIR}/${f.name}.part`;
    await pipeline(Readable.fromWeb(r.body), createWriteStream(tmp));
    renameSync(tmp, `${DIR}/${f.name}`);
    console.log(`  ${f.name} ${statSync(`${DIR}/${f.name}`).size} bytes`);
  }
  const still = missingFiles();
  if (still.length) {
    console.error(`the model is incomplete in ${DIR}: missing or too small: ${still.join(', ')}`);
    console.error(`set GEMMA_MODEL_DIR to a complete directory, or let the fetch reach https://huggingface.co/${HF}`);
    process.exit(1);
  }
}

await ensureModel();
const { AutoTokenizer, env } = await import('@huggingface/transformers');
const ort = await import('onnxruntime-node');
env.allowRemoteModels = false;
env.localModelPath = DIR.replace(/[^/]+$/, '');
const tok = await AutoTokenizer.from_pretrained(DIR.split('/').filter(Boolean).pop(), { local_files_only: true });
const session = await ort.InferenceSession.create(`${DIR}/${V.onnx}`, { executionProviders: ['cpu'], intraOpNumThreads: THREADS });

/**
 * Token ids for one passage, truncated the way the measured runs truncated.
 *
 * transformers.js truncates the sequence after the special tokens are added, which
 * drops the closing <eos>; the tokenizers library the Python writer used keeps it.
 * On a 256-token passage that is one token of difference at the very end, and it
 * moved the vector by up to 0.011 cosine - small, but it is not the input the
 * scores were measured on. Truncate here instead: first MAXLEN-1 ids, then the
 * sequence's own last id, which is <eos>.
 */
async function idsOf(text) {
  const enc = await tok(text, { padding: false, truncation: false });
  let ids = Array.from(enc.input_ids.data, (x) => Number(x));
  if (ids.length > MAXLEN) ids = [...ids.slice(0, MAXLEN - 1), ids[ids.length - 1]];
  return ids;
}

async function embedOne(text) {
  const ids = await idsOf(text);
  const d = [1, ids.length];
  const inputIds = new ort.Tensor('int64', BigInt64Array.from(ids, (x) => BigInt(x)), d);
  const mask = new ort.Tensor('int64', BigInt64Array.from(ids, () => 1n), d);
  const out = await session.run({ input_ids: inputIds, attention_mask: mask });
  const v = out[Object.keys(out)[1]].data; // EmbeddingGemma pools in the graph: sentence_embedding
  let s = 0;
  for (const x of v) s += x * x;
  const n = Math.sqrt(s) || 1;
  const o = new Float32Array(DIMS);
  for (let i = 0; i < DIMS; i += 1) o[i] = v[i] / n;
  return o;
}

const todo = rows.filter((r) => !have.has(r.id));
const limit = CAP ? Math.min(todo.length, Math.max(0, CAP - done.ids.length)) : todo.length;
console.log(`${rows.length} passages, ${done.ids.length} already embedded, ${todo.length} to do, this run ${limit}`);

const started = Date.now();
let written = 0;
try {
  // EMBED_MINUTES: stop cleanly before the job's time limit, keeping every whole batch
  const deadline = Number(process.env.EMBED_MINUTES) > 0 ? started + Number(process.env.EMBED_MINUTES) * 60000 : Infinity;
  for (let i = 0; i < limit; i += BATCH) {
    checkStop();
    if (Date.now() > deadline) { console.log(`EMBED_MINUTES reached: ${done.ids.length} of ${rows.length} kept, resume from this checkpoint`); break; }
    const chunk = todo.slice(i, Math.min(i + BATCH, limit));
    const fresh = new Float32Array(chunk.length * DIMS);
    for (let j = 0; j < chunk.length; j += 1) fresh.set(await embedOne(textOf(chunk[j])), j * DIMS);
    // grow the checkpoint: old vectors stay, new ones follow, ids in the same order
    const merged = new Float32Array(vecs.length + fresh.length);
    merged.set(vecs, 0); merged.set(fresh, vecs.length);
    vecs = merged;
    for (const r of chunk) done.ids.push(r.id);
    writeFileSync(vecPath, Buffer.from(vecs.buffer));
    writeFileSync(idsPath, JSON.stringify({ ...done, ids: done.ids, done: done.ids.length, at: new Date().toISOString() }));
    written += chunk.length;
    const rate = written / ((Date.now() - started) / 1000);
    recordBatch({
      phase: 'embedgemma', model: MODEL, units: chunk.length, unit: 'passages', inputTokens: 0, costUsd: 0,
      cap: CAP, capUnit: 'passages', stopReason: '', library: LIBRARY,
      note: `${done.ids.length} of ${rows.length} at ${rate.toFixed(2)}/s, ${THREADS} thread${THREADS === 1 ? '' : 's'}`,
    });
    console.log(`${done.ids.length}/${rows.length} ${rate.toFixed(2)}/s`);
  }
} catch (e) {
  if (!(e instanceof Stopped)) throw e;
  console.log(`stopped by the kill switch: ${e.reason}`);
}

const complete = done.ids.length >= rows.length;
recordBatch({
  phase: 'embedgemma', model: MODEL, units: 0, unit: 'passages', inputTokens: 0, costUsd: 0,
  cap: CAP, capUnit: 'passages', stopReason: complete ? 'complete' : (CAP && done.ids.length >= CAP ? 'cap reached' : 'stopped'), library: LIBRARY,
  note: `${done.ids.length} of ${rows.length} passages embedded with ${MODEL} (${VARIANT}) at maxlen ${MAXLEN}${USE_TITLE ? ', title prefix when a paper has one' : ''}`,
});
console.log(JSON.stringify({ embedded: done.ids.length, of: rows.length, complete, dims: DIMS, model: MODEL }));
if (!complete) process.exitCode = 0;
