// The question vector, from the same model that wrote the corpus vectors.
//
// Why this exists: the library's passage vectors are made by
// scripts/library/embed-gemma.mjs (EmbeddingGemma-300M, 768 dims, normalised). A
// question embedded by a different model - gemini-embedding-001 was the old path -
// produces a vector in a different space, and because both are 768 floats Firestore
// accepts it and the search returns confident nonsense. The model name is therefore
// part of the contract, not an implementation detail.
//
// Verified 20 Dec 2026 against the Python writer's vectors: all twenty questions of
// agent/ab/questions-guideline-20.json come back with cosine 1.000000 to the vectors
// score20.py scored. Same prefix, same truncation, same normalisation, or this is a
// different model in practice.
//
// Cost, measured on one core: 1.4 s to load the model, ~230 ms for a question after
// that. The model is 309 MB of weights; EMBED_MODEL_DIR must hold model.onnx,
// model.onnx_data, tokenizer.json, tokenizer_config.json and special_tokens_map.json.
import { existsSync } from 'node:fs';
import { AutoTokenizer, env } from '@huggingface/transformers';
import * as ort from 'onnxruntime-node';

export const EMBED_MODEL = 'embeddinggemma-300m';
export const DIMS = 768;
const Q_PREFIX = 'task: search result | query: ';
const MAXLEN = 256;
// Read at call time, not at import time: index.js sets EMBED_MODEL_DIR after its imports
// have already run, so a constant captured here would keep the fallback path and look for
// the tokenizer in /tmp while the weights sat next to the function.
const dir = () => process.env.EMBED_MODEL_DIR || '/tmp/embeddinggemma-300m';

let session = null;
let tok = null;
let loading = null;

async function load() {
  if (session) return;
  env.allowRemoteModels = false;
  // DIR is the model directory itself; transformers.js wants its parent and its name.
  const DIR = dir();
  const clean = String(DIR).replace(/\/+$/, '');
  env.localModelPath = clean.replace(/\/[^/]+$/, '');
  const name = clean.split('/').filter(Boolean).pop();
  tok = await AutoTokenizer.from_pretrained(name, { local_files_only: true });
  // The corpus vectors were made by the quantized export (scripts/library/embed-gemma.mjs,
  // GEMMA_VARIANT=quantized). The fp32 export is 1.2 GB and gives different vectors, so
  // the file name is not a detail: model_quantized.onnx when it is there.
  const file = process.env.EMBED_MODEL_ONNX || (existsSync(`${DIR}/model_quantized.onnx`) ? 'model_quantized.onnx' : 'model.onnx');
  session = await ort.InferenceSession.create(`${DIR}/${file}`, {
    executionProviders: ['cpu'],
    intraOpNumThreads: Number(process.env.EMBED_THREADS || 1),
  });
}

/** Load the model now rather than on the first question (a cold start pays it either way). */
export function warm() {
  if (!loading) loading = load();
  return loading;
}

/** One question -> its 768-dimension, normalised query vector. */
export async function embedQueryGemma(text) {
  await warm();
  // Truncate here rather than in the tokenizer: transformers.js drops the closing
  // <eos> when it truncates, the writer keeps it, and a question that long would
  // otherwise reach the model as a slightly different input than the corpus did.
  const enc = await tok(Q_PREFIX + String(text || ''), { padding: false, truncation: false });
  let ids = Array.from(enc.input_ids.data, (x) => Number(x));
  if (ids.length > MAXLEN) ids = [...ids.slice(0, MAXLEN - 1), ids[ids.length - 1]];
  const dims = [1, ids.length];
  const inputIds = new ort.Tensor('int64', BigInt64Array.from(ids, (x) => BigInt(x)), dims);
  const mask = new ort.Tensor('int64', BigInt64Array.from(ids, () => 1n), dims);
  const out = await session.run({ input_ids: inputIds, attention_mask: mask });
  // EmbeddingGemma pools inside the graph and hands back `sentence_embedding`; it is
  // the second output, and it is not normalised.
  const v = out[Object.keys(out)[1]].data;
  let s = 0;
  for (const x of v) s += x * x;
  const n = Math.sqrt(s) || 1;
  // A plain array of numbers, not a Float32Array: Firestore's vector field takes an
  // array, and a typed array fails to serialise ("ArrayValue.values: array expected"),
  // which surfaced as a 500 from the search and a 502 at the MCP door. Every caller
  // downstream - FieldValue.vector, the JSON reply, the similarity maths - wants the
  // array, so the conversion belongs here and nowhere else.
  return Array.from(v, (x) => x / n);
}
