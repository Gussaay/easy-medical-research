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
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { budgetFromEnv } from './v2/budget.mjs';
import { checkStop, Stopped } from './v2/stop.mjs';
import { recordBatch } from './v2/ledger.mjs';

const OUT = process.env.OUT || 'out/library';
const LIBRARY = process.env.LIBRARY_ID || 'child-core-v2';
const BUDGET = budgetFromEnv('embed');
const MODEL = 'embeddinggemma-300m';
export const DIMS = 768;
const DIR = process.env.GEMMA_MODEL_DIR || '/tmp/embeddinggemma-300m';
const THREADS = Math.max(1, Number(process.env.GEMMA_THREADS) || 1);
const MAXLEN = Math.max(16, Number(process.env.GEMMA_MAXLEN) || 256);
const BATCH = Math.max(1, Number(process.env.GEMMA_BATCH) || 64);
const HF = process.env.GEMMA_REPO || 'onnx-community/embeddinggemma-300m-ONNX';
// EmbeddingGemma is trained with task prefixes. The document side is this one and
// the query side is in agent-functions/core/queryembed.js; a corpus embedded with
// one prefix and queried with the other is a different model in practice.
const PREFIX = process.env.GEMMA_DOC_PREFIX || 'title: none | text: ';
const CAP = Number(BUDGET.maxPassages) || 0;

const idsPath = `${OUT}/gemma.ids.json`;
const vecPath = `${OUT}/gemma.f32`;
const rows = gunzipSync(readFileSync(`${OUT}/passages.jsonl.gz`)).toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const done = existsSync(idsPath) ? JSON.parse(readFileSync(idsPath, 'utf8')) : { ids: [], model: MODEL, dims: DIMS, maxlen: MAXLEN, prefix: PREFIX };
if (done.model !== MODEL || done.dims !== DIMS) throw new Error(`${idsPath} holds ${done.model}/${done.dims}, this run is ${MODEL}/${DIMS}: that is a different index, not a resume`);
if (done.maxlen !== MAXLEN || done.prefix !== PREFIX) throw new Error(`${idsPath} was written at maxlen ${done.maxlen} with prefix ${JSON.stringify(done.prefix)}: a resume must keep both or every vector in it means something else`);
const have = new Set(done.ids);
let vecs = existsSync(vecPath) ? new Float32Array(readFileSync(vecPath).buffer.slice(0)) : new Float32Array(0);

/** Fetch the ONNX files once, so the script needs no network after the first run. */
async function ensureModel() {
  const need = ['model.onnx', 'model.onnx_data', 'tokenizer.json', 'tokenizer_config.json', 'special_tokens_map.json'];
  if (need.every((f) => existsSync(`${DIR}/${f}`))) return;
  mkdirSync(DIR, { recursive: true });
  for (const f of need) {
    if (existsSync(`${DIR}/${f}`)) continue;
    const url = `https://huggingface.co/${HF}/resolve/main/${f}`;
    console.log(`fetching ${f} from ${HF}`);
    const r = await fetch(url, { redirect: 'follow' });
    if (!r.ok) throw new Error(`${f}: ${r.status} ${r.statusText}`);
    const buf = Buffer.from(await r.arrayBuffer());
    writeFileSync(`${DIR}/${f}`, buf);
    console.log(`  ${f} ${buf.length} bytes`);
  }
}

await ensureModel();
const { AutoTokenizer, env } = await import('@huggingface/transformers');
const ort = await import('onnxruntime-node');
env.allowRemoteModels = false;
env.localModelPath = DIR.replace(/[^/]+$/, '');
const tok = await AutoTokenizer.from_pretrained(DIR.split('/').filter(Boolean).pop(), { local_files_only: true });
const session = await ort.InferenceSession.create(`${DIR}/model.onnx`, { executionProviders: ['cpu'], intraOpNumThreads: THREADS });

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
  const enc = await tok(PREFIX + text, { padding: false, truncation: false });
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
  for (let i = 0; i < limit; i += BATCH) {
    checkStop();
    const chunk = todo.slice(i, Math.min(i + BATCH, limit));
    const fresh = new Float32Array(chunk.length * DIMS);
    for (let j = 0; j < chunk.length; j += 1) fresh.set(await embedOne(chunk[j].text), j * DIMS);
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
  note: `${done.ids.length} of ${rows.length} passages embedded with ${MODEL} at maxlen ${MAXLEN}`,
});
console.log(JSON.stringify({ embedded: done.ids.length, of: rows.length, complete, dims: DIMS, model: MODEL }));
if (!complete) process.exitCode = 0;
