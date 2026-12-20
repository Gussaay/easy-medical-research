// Put the weights the deployment carries into agent-functions/model/.
//
// The corpus was embedded with the quantized export (embed-gemma.mjs, GEMMA_VARIANT
// quantized): model_quantized.onnx + model_quantized.onnx_data, 309 MB. The fp32 export
// is 1.2 GB and produces different vectors, so which file is shipped is part of the
// contract, not a packaging choice.
import { mkdirSync, statSync, createWriteStream, renameSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const DIR = process.env.MODEL_DIR || 'agent-functions/model';
const HF = process.env.GEMMA_REPO || 'onnx-community/embeddinggemma-300m-ONNX';
const FILES = [
  { name: 'model_quantized.onnx', remote: 'onnx/model_quantized.onnx', min: 1000 },
  { name: 'model_quantized.onnx_data', remote: 'onnx/model_quantized.onnx_data', min: 200000000 },
  { name: 'tokenizer.json', remote: 'tokenizer.json', min: 1000 },
  { name: 'tokenizer_config.json', remote: 'tokenizer_config.json', min: 1000 },
  { name: 'special_tokens_map.json', remote: 'special_tokens_map.json', min: 10 },
];
mkdirSync(DIR, { recursive: true });
let total = 0;
for (const f of FILES) {
  const path = `${DIR}/${f.name}`;
  let have = 0;
  try { have = statSync(path).size; } catch { have = 0; }
  if (have >= f.min) { total += have; console.log(`${f.name}: ${have} bytes, already there`); continue; }
  const url = `https://huggingface.co/${HF}/resolve/main/${f.remote}`;
  const r = await fetch(url, { redirect: 'follow' });
  if (!r.ok) { console.log(`${f.name}: ${r.status} ${r.statusText} ${url}`); process.exit(1); }
  await pipeline(Readable.fromWeb(r.body), createWriteStream(`${path}.part`));
  renameSync(`${path}.part`, path);
  const size = statSync(path).size;
  if (size < f.min) { console.log(`${f.name}: ${size} bytes, smaller than ${f.min}`); process.exit(1); }
  total += size;
  console.log(`${f.name}: ${size} bytes`);
}
console.log(`model dir ${DIR}: ${(total / 1e6).toFixed(1)} MB`);
