// Model calls with plain fetch, shared by the Cloud Function and the test
// runner. Gemini Flash-Lite for everyday work, Groq gpt-oss-120b as backup.
// Model names can be pinned with env vars; re-check them before Tier 2.

export const GEMINI_MODELS = (process.env.AGENT_GEMINI_MODELS || 'gemini-flash-lite-latest,gemini-3.5-flash-lite').split(',');
export const GROQ_MODELS = (process.env.AGENT_GROQ_MODELS || 'openai/gpt-oss-120b,openai/gpt-oss-20b').split(',');
export const EMBED_MODEL = process.env.AGENT_EMBED_MODEL || 'gemini-embedding-001';
export const DIMS = 768;

const clean = (s) => String(s || '').replace(/\s+/g, '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Busy extends Error {}

// Temperature 0 (2026-12-14): the same question gets the same answer, so a test
// run measures the code, not chance. At 0.2, 7 of 64 set E answers changed
// between runs 23 and 24 for reasons unrelated to the code change.
export async function gemini(key, prompt, { json = true, temperature = 0 } = {}) {
  let last = null;
  for (const model of GEMINI_MODELS) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': clean(key) },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature, ...(json ? { responseMimeType: 'application/json' } : {}) } }),
    });
    if (r.status === 429) { last = new Busy(`gemini ${model} busy`); continue; }
    if (!r.ok) { if (!(last instanceof Busy)) last = new Error(`gemini ${model} ${r.status}`); continue; }
    const d = await r.json();
    const text = (d?.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('').trim();
    const u = d.usageMetadata || {};
    if (text) return { text, model, provider: 'gemini', inTokens: u.promptTokenCount || 0, outTokens: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) };
    last = new Error(`gemini ${model} empty`);
  }
  throw last || new Error('gemini failed');
}

export async function groq(key, prompt, { json = true, temperature = 0 } = {}) {
  let last = null;
  for (const model of GROQ_MODELS) {
    const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${clean(key)}` },
      body: JSON.stringify({ model, temperature, messages: [{ role: 'user', content: prompt }], ...(json ? { response_format: { type: 'json_object' } } : {}) }),
    });
    if (r.status === 429) { last = new Busy(`groq ${model} busy`); continue; }
    if (!r.ok) { if (!(last instanceof Busy)) last = new Error(`groq ${model} ${r.status}`); continue; }
    const d = await r.json();
    const text = String(d?.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    if (text) return { text, model, provider: 'groq', inTokens: d.usage?.prompt_tokens || 0, outTokens: d.usage?.completion_tokens || 0 };
    last = new Error(`groq ${model} empty`);
  }
  throw last || new Error('groq failed');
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
