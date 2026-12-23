// A local reranker: a small multilingual cross-encoder that reads the question and one
// passage together and scores how well the passage answers it. The vector and keyword
// lists each judge the passage on its own; this is the step that compares the two texts.
//
// NOT used by the deployed search. Measured 23 Dec 2026 on 35 answerable questions
// (scripts/library/retrieval-eval.mjs, mmarco-mMiniLMv2-L12-H384-v1, Apache-2.0): no
// clear gain in ranking (nDCG +0.03, interval -0.02 to +0.08), a worse top 3 (-0.06),
// most of it in Arabic, and about 1.1 s more per search. Kept so that a better model
// can be measured the same way.
//
// No API and no key: ONNX weights beside the function, as with Gemma. A failure keeps
// the fused order (agent.js).
import { existsSync } from 'node:fs';

const MAXLEN = 320; // question + passage tokens; a passage's answer sits early in a chunk
let ready = null;

const dir = () => String(process.env.RERANK_MODEL_DIR || '').replace(/\/+$/, '');
const file = (d) => ['model_quantized.onnx', 'model_quint8_avx2.onnx', 'model.onnx'].map((f) => `${d}/${f}`).find(existsSync) || null;

export const rerankAvailable = () => Boolean(dir() && file(dir()));

async function load() {
  const { AutoTokenizer, env } = await import('@huggingface/transformers');
  const ort = await import('onnxruntime-node');
  const d = dir();
  env.allowRemoteModels = false;
  env.localModelPath = d.replace(/\/[^/]+$/, '');
  const tok = await AutoTokenizer.from_pretrained(d.split('/').pop(), { local_files_only: true });
  const session = await ort.InferenceSession.create(file(d), { executionProviders: ['cpu'], intraOpNumThreads: Number(process.env.RERANK_THREADS || 2) });
  return { tok, session, ort };
}

/** (question, passages) -> one score per passage, higher is better. */
export async function crossEncoder(question, passages) {
  if (!ready) ready = load().catch((e) => { ready = null; throw e; });
  const { tok, session, ort } = await ready;
  const texts = passages.map((p) => `${p.section ? `${p.section}. ` : ''}${p.text}`);
  const enc = tok(texts.map(() => question), { text_pair: texts, padding: true, truncation: true, max_length: MAXLEN });
  const feed = {};
  for (const name of session.inputNames) {
    const t = enc[name];
    const dims = enc.input_ids.dims;
    feed[name] = new ort.Tensor('int64', t ? BigInt64Array.from(t.data, BigInt) : new BigInt64Array(dims[0] * dims[1]), dims);
  }
  const out = await session.run(feed);
  return Array.from(out[session.outputNames[0]].data, Number);
}
