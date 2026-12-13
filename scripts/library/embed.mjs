// Embed the library passages with Gemini Embedding (768 dimensions,
// normalised) and save them next to the passages. Needs GEMINI_API_KEY.
// Costs money on a paid key (about $0.15 per million tokens; the v1 library
// is about 20-30 million tokens), nothing on a free key (slower, rate-limited).
//   OUT=out/library node scripts/library/embed.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const OUT = process.env.OUT || 'out/library';
const KEY = String(process.env.GEMINI_API_KEY || '').replace(/\s+/g, '');
const MODEL = process.env.EMBED_MODEL || 'gemini-embedding-001';
export const DIMS = 768;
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

let tokens = 0;
const BATCH = 100;
for (let i = ids.length; i < rows.length; i += BATCH) {
  const batch = rows.slice(i, i + BATCH);
  const body = { requests: batch.map((r) => ({ model: `models/${MODEL}`, content: { parts: [{ text: r.text }] }, taskType: 'RETRIEVAL_DOCUMENT', title: papers.get(r.paperId)?.title?.slice(0, 300) || undefined, outputDimensionality: DIMS })) };
  let res = null;
  for (let t = 0; Date.now() < DEADLINE; t += 1) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:batchEmbedContents`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': KEY }, body: JSON.stringify(body) });
    if (r.ok) { res = await r.json(); break; }
    const full = await r.text();
    const msg = full.slice(0, 300);
    if (r.status === 429 || r.status >= 500) {
      // Google's reason (quota name and limit, no paper text), first time only
      if (!globalThis.saidWhy) { globalThis.saidWhy = true; const ids = [...full.matchAll(/"quota(?:Metric|Id|Value)":\s*"([^"]+)"/g)].map((m) => m[1]); console.log(`Google says: ${msg.replace(/\s+/g, ' ').replace(/key=[^&\s"]+/g, 'key=…').slice(0, 160)} | quota: ${ids.join(', ') || 'not named'}`); }
      console.log(`wait (${r.status})`);
      await sleep(Math.min(15000 * 2 ** Math.min(t, 6), 15 * 60000, Math.max(0, DEADLINE - Date.now())));
      continue;
    }
    throw new Error(`Embedding failed: ${r.status} ${msg}`);
  }
  if (!res) break; // time is up: keep what we have; the next job carries on
  res.embeddings.forEach((e, k) => { out.set(normalise(e.values), (i + k) * DIMS); ids.push(batch[k].id); });
  tokens += batch.reduce((n, r) => n + Math.round(r.words * 1.33), 0);
  if ((i / BATCH) % 20 === 0) {
    console.log(`embedded ${ids.length}/${rows.length}`);
    writeFileSync(vecPath, Buffer.from(out.buffer, 0, ids.length * DIMS * 4));
    writeFileSync(idsPath, JSON.stringify(ids));
  }
}
writeFileSync(vecPath, Buffer.from(out.buffer, 0, ids.length * DIMS * 4));
writeFileSync(idsPath, JSON.stringify(ids));
console.log(JSON.stringify({ embedded: ids.length, of: rows.length, approxTokensThisRun: tokens, model: MODEL, dims: DIMS }));
if (process.env.GITHUB_OUTPUT) {
  const { appendFileSync } = await import('node:fs');
  appendFileSync(process.env.GITHUB_OUTPUT, `complete=${ids.length >= rows.length}\n`);
}
