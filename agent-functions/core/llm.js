// Model calls with plain fetch, shared by the Cloud Function and the test
// runner. Gemini Flash-Lite for everyday work, Groq gpt-oss-120b as backup.
//
// One pinned model per provider (owner, 2026-12-14): "a medical system that
// silently changes the model when the first is busy, and nobody knows who
// answered, is not auditable." No moving alias such as -latest, and no second
// model of the same provider when the first is busy: a busy model waits and
// tries again. Every reply carries the model and the version that answered.
// Changing a pinned name is a change to the launch gate (gate.mjs, condition 9).
export const GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const GROQ_MODEL = 'openai/gpt-oss-120b';
export const EMBED_MODEL = 'gemini-embedding-001';
// Fixed seeds (owner, 2026-12-14): without one, Google draws a random seed for
// every request. Run 37 showed one seed fixes one draw, not the right answer, so
// a counting run asks every question under three fixed seeds and the gate counts
// the majority (gate.mjs). The app uses the first. AGENT_SEED picks one of the
// three for a run; any other value stops the run rather than drift.
export const SEEDS = [20261214, 20261215, 20261216];
const askedSeed = process.env.AGENT_SEED ? Number(process.env.AGENT_SEED) : SEEDS[0];
if (!SEEDS.includes(askedSeed)) throw new Error(`AGENT_SEED ${process.env.AGENT_SEED} is not one of the fixed seeds ${SEEDS.join(', ')}`);
export const SEED = askedSeed;
export const PINNED = { gemini: GEMINI_MODEL, groq: GROQ_MODEL, embedding: EMBED_MODEL, temperature: 0, seed: SEED, seeds: SEEDS };
export const DIMS = 768;

const clean = (s) => String(s || '').replace(/\s+/g, '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Busy extends Error {}

// Temperature 0 (2026-12-14): the same question gets the same answer, so a test
// run measures the code, not chance. At 0.2, 7 of 64 set E answers changed
// between runs 23 and 24 for reasons unrelated to the code change.
export async function gemini(key, prompt, { json = true, temperature = 0 } = {}) {
  const model = GEMINI_MODEL;
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': clean(key) },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature, seed: SEED, ...(json ? { responseMimeType: 'application/json' } : {}) } }),
  });
  if (r.status === 429 || r.status === 503) throw new Busy(`gemini ${model} busy`);
  if (!r.ok) throw new Error(`gemini ${model} ${r.status}`);
  const d = await r.json();
  const text = (d?.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('').trim();
  const u = d.usageMetadata || {};
  if (!text) throw new Error(`gemini ${model} empty`);
  // version: what Google says answered (modelVersion), recorded with every call
  // thoughts: tokens the model spent thinking, recorded to see whether fix 3 (thinking off) applies
  return { text, model, version: d.modelVersion || model, temperature, seed: SEED, thoughts: u.thoughtsTokenCount || 0, provider: 'gemini', inTokens: u.promptTokenCount || 0, outTokens: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) };
}

export async function groq(key, prompt, { json = true, temperature = 0 } = {}) {
  const model = GROQ_MODEL;
  const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${clean(key)}` },
    body: JSON.stringify({ model, temperature, seed: SEED, messages: [{ role: 'user', content: prompt }], ...(json ? { response_format: { type: 'json_object' } } : {}) }),
  });
  if (r.status === 429 || r.status === 503) throw new Busy(`groq ${model} busy`);
  if (!r.ok) throw new Error(`groq ${model} ${r.status}`);
  const d = await r.json();
  const text = String(d?.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  if (!text) throw new Error(`groq ${model} empty`);
  return { text, model, version: d.model || model, temperature, seed: SEED, provider: 'groq', inTokens: d.usage?.prompt_tokens || 0, outTokens: d.usage?.completion_tokens || 0 };
}

/** Try providers in order; a busy free tier waits briefly once, then the next provider takes over. */
export async function ask(order, prompt, opts) {
  let last = null;
  for (const [fn, key] of order) {
    if (!key) continue;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try { return await fn(key, prompt, opts); } catch (e) {
        last = e;
        if (e instanceof Busy && attempt === 0) { await sleep(2500); continue; }
        break;
      }
    }
  }
  throw last || new Error('No AI key is set.');
}

export function normalise(v) {
  let s = 0;
  for (const x of v) s += x * x;
  const n = Math.sqrt(s) || 1;
  return v.map((x) => x / n);
}

/** One question -> its 768-dimension, normalised query vector. */
export async function embedQuery(key, text) {
  for (let i = 0; i < 3; i += 1) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${EMBED_MODEL}:embedContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': clean(key) },
      body: JSON.stringify({ model: `models/${EMBED_MODEL}`, content: { parts: [{ text }] }, taskType: 'RETRIEVAL_QUERY', outputDimensionality: DIMS }),
    });
    if (r.status === 429) { await sleep(2000 * (i + 1)); continue; }
    if (!r.ok) throw new Error(`embedding ${r.status}`);
    const d = await r.json();
    return normalise(d.embedding.values);
  }
  throw new Busy('embedding busy');
}
