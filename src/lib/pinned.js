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

import { whyRefused } from './whybusy.js';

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
    // The reason in the provider's own terms, and when it ends (whybusy.js).
    if (info.code) this.code = info.code;
    if (info.retryAt) this.retryAt = info.retryAt;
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

export const busyStatus = (status) => status === 429 || status === 408 || status >= 500;

/** What the provider actually said, for a failure that is not a refused key. */
async function bodyText(res) {
  try {
    if (typeof res.text === 'function') return await res.text();
    if (typeof res.json === 'function') return JSON.stringify(await res.json());
  } catch { /* nothing readable */ }
  return '';
}
function sayWhatCame(body) {
  const text = String(body || '').replace(/\s+/g, ' ').trim();
  try {
    const j = JSON.parse(text);
    const m = j?.error?.message || j?.message;
    if (m) return String(m).slice(0, 200);
  } catch { /* not JSON: use it as it is */ }
  return text.slice(0, 200) || 'no reason given';
}

/** The words for a key that really was refused. */
const KEY_REFUSED = 'Gemini refused your key. It may have expired or been switched off. Check it in Settings, or make a new one in Google AI Studio.';
/** Google's own words for a key problem, which is the only 400 that is about the key. */
const KEY_PROBLEM = /API_KEY_INVALID|API key not valid|API key expired|apiKeyInvalid|API key is invalid/i;
/** The refusal as an error that names its reason. */
export async function refusal(provider, res, model = '') {
  const after = Number(res?.headers?.get?.('retry-after')) || 0;
  const why = whyRefused({ provider, model, status: res.status, body: await bodyText(res), retryAfter: after });
  return new Busy(why.message, { retryAfter: retryAfter(res), status: res.status, code: why.code, retryAt: why.retryAt });
}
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

// A model name is not portable between providers: a Groq name sent to Google is a
// 400 "unexpected model name format", not a refused key (Malaz test, 19 Dec 2026).
const GEMINI_MODEL = /^gemini-/;
const GROQ_MODEL = /^[a-z0-9.-]+\/[a-z0-9.-]+$/i;
const FIRST_GEMINI = 'gemini-3.5-flash';
const FIRST_GROQ = 'openai/gpt-oss-120b';

async function geminiOnce({ model, prompt, key, fetchImpl, temperature, seed, signal }) {
  if (!key) throw new KeyRejected('Add your Gemini key in Settings.');
  // The last guard before the request: whatever the plan says, a model Google cannot
  // serve is replaced by one it can.
  if (!GEMINI_MODEL.test(String(model || ''))) model = FIRST_GEMINI;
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
  // A 400 is not a refused key. Google answers 400 for a malformed request, a shape
  // the model does not take, a prompt its filter stopped, and for a bad key - so the
  // body decides, and anything else says what actually came back. Reading every 400
  // as "your key was refused" sent a working key to Settings (owner, 19 Dec 2026).
  if (res.status === 401 || res.status === 403) throw new KeyRejected(KEY_REFUSED);
  if (res.status === 400) {
    const body = await bodyText(res);
    if (KEY_PROBLEM.test(body)) throw new KeyRejected(KEY_REFUSED);
    throw new Error(`Gemini refused the request (400): ${sayWhatCame(body)}`);
  }
  if (busyStatus(res.status)) throw await refusal('gemini', res, model);
  if (res.status === 404) throw new Error(`The model ${model} is not available on this key. Choose another model in Settings.`);
  if (!res.ok) throw new Error(`Gemini error ${res.status}.`);
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') || '';
  if (!text.trim()) throw new Busy('Gemini returned an empty answer. Try again later.');
  return { text: text.trim(), provider: 'gemini', model };
}

async function groqOnce({ model, prompt, key, fetchImpl, temperature, seed, signal }) {
  if (!key) throw new KeyRejected('Add your Groq key in Settings.');
  if (!GROQ_MODEL.test(String(model || '')) || GEMINI_MODEL.test(String(model || ''))) model = FIRST_GROQ;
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
  if (busyStatus(res.status)) throw await refusal('groq', res, model);
  if (res.status === 404) throw new Error(`The model ${model} is not available on this key. Choose another model in Settings.`);
  if (res.status === 400) throw new Error(`Groq refused the request (400): ${sayWhatCame(await bodyText(res))}`);
  if (!res.ok) throw new Error(`Groq error ${res.status}.`);
  const data = await res.json();
  const text = String(data?.choices?.[0]?.message?.content || '').replace(/<think[\s\S]*?<\/think>/g, '');
  if (!text.trim()) throw new Busy('Groq returned an empty answer. Try again later.');
  return { text: text.trim(), provider: 'groq', model };
}
