// One reading, one model: the request a reading is pinned to, asked once.
//
// What this replaces (Dr Qusay's review, 17 Dec 2026): the app used to walk a
// list of models and then a list of providers inside a single review, so nine
// of ten stored readings were answered by a different model from the one the
// reading was pinned to, and the numbers moved between two readings of the same
// paper. A busy AI is now an error a person can act on, never a quiet
// substitution. A provider rotation is only ever made where a caller asks for
// one, and it is recorded (ai.js, ask()).
//
// No React, no storage, and the network call is passed in, so this can be
// tested on its own.

/** What a busy or out-of-quota AI says: the words the person sees, and what the review waits for. */
export const BUSY = 'The AI is busy. Try again later.';

/** The AI is busy, out of quota, or unreachable for now. Trying again later is the answer. */
export class Busy extends Error {
  constructor(message = BUSY, info = {}) {
    super(message);
    this.name = 'Busy';
    this.busy = true;
    this.retryAfter = Number(info.retryAfter) || 0;
    // Which side failed, so a caller can say "the provider is not answering"
    // instead of calling every busy signal a spent allowance: 5xx and 408 mean
    // the provider is down, 429 means rate-limited, 0 means no reply at all.
    this.status = Number(info.status) || 0;
    this.timeout = Boolean(info.timeout);
  }
}

/** The key was refused: a new key in Settings is the answer, not another model. */
export class KeyRejected extends Error {
  constructor(message) {
    super(message);
    this.name = 'KeyRejected';
    this.rejected = true;
  }
}

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models';
const GROQ = 'https://api.groq.com/openai/v1';

const busyStatus = (status) => status === 429 || status === 408 || status >= 500;
const retryAfter = (res) => Math.min(Number(res?.headers?.get?.('retry-after')) || 0, 120);

/**
 * Ask the one model a reading is pinned to. Returns { text, provider, model }.
 * Throws Busy when it is busy or over quota, KeyRejected when the key is refused,
 * and an ordinary Error for a reply that cannot be used. Never asks a second model.
 */
export async function askPinned({
  provider, model, prompt, geminiKey = '', groqKey = '',
  fetchImpl = globalThis.fetch, temperature = 0, seed = 0, signal,
}) {
  if (!provider || provider === 'none') throw new Error('No AI is chosen in Settings.');
  if (!model) throw new Error('No model is pinned for this reading.');
  if (typeof fetchImpl !== 'function') throw new Error('Could not reach the AI. Check your connection.');
  if (provider === 'gemini') return geminiOnce({ model, prompt, key: geminiKey, fetchImpl, temperature, seed, signal });
  if (provider === 'groq') return groqOnce({ model, prompt, key: groqKey, fetchImpl, temperature, seed, signal });
  // The app's own AI and Claude are answered by the server, which reports the model it used.
  throw new Error(`${provider} is answered by the app's server, not one model here.`);
}

async function geminiOnce({ model, prompt, key, fetchImpl, temperature, seed, signal }) {
  if (!key) throw new KeyRejected('Add your Gemini key in Settings.');
  let res;
  try {
    res = await fetchImpl(`${GEMINI}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature, seed },
      }),
      signal,
    });
  } catch (e) {
    if (e?.name === 'AbortError') throw new Busy('The AI took too long. Try again later.', { timeout: true });
    throw new Busy('Could not reach Gemini. Check your connection, then try again.', {});
  }
  if (res.status === 400 || res.status === 403) {
    throw new KeyRejected('Gemini refused your key. It may have expired or been switched off. Check it in Settings, or make a new one in Google AI Studio.');
  }
  if (busyStatus(res.status)) throw new Busy(BUSY, { retryAfter: retryAfter(res), status: res.status });
  if (res.status === 404) throw new Error(`The model ${model} is not available on this key. Choose another model in Settings.`);
  if (!res.ok) throw new Error(`Gemini error ${res.status}.`);
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') || '';
  if (!text.trim()) throw new Busy('Gemini returned an empty answer. Try again later.');
  return { text: text.trim(), provider: 'gemini', model };
}

async function groqOnce({ model, prompt, key, fetchImpl, temperature, seed, signal }) {
  if (!key) throw new KeyRejected('Add your Groq key in Settings.');
  let res;
  try {
    res = await fetchImpl(`${GROQ}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, temperature, seed, messages: [{ role: 'user', content: prompt }] }),
      signal,
    });
  } catch (e) {
    if (e?.name === 'AbortError') throw new Busy('The AI took too long. Try again later.', { timeout: true });
    throw new Busy('Could not reach Groq. Check your connection, then try again.');
  }
  if (res.status === 401 || res.status === 403) {
    throw new KeyRejected('Groq rejected the key. Check it in Settings (it should start with "gsk_").');
  }
  if (res.status === 413) throw new Error('That is too long for Groq in one go. Try a shorter text, or use Gemini.');
  if (busyStatus(res.status)) throw new Busy(BUSY, { retryAfter: retryAfter(res), status: res.status });
  if (res.status === 404 || res.status === 400) throw new Error(`The model ${model} is not available on this key. Choose another model in Settings.`);
  if (!res.ok) throw new Error(`Groq error ${res.status}.`);
  const data = await res.json();
  const text = String(data?.choices?.[0]?.message?.content || '').replace(/<think[\s\S]*?<\/think>/g, '');
  if (!text.trim()) throw new Busy('Groq returned an empty answer. Try again later.');
  return { text: text.trim(), provider: 'groq', model };
}
