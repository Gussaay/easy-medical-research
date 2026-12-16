// The AI behind sign-in, so no key ever ships inside the app or the APK.
//
// aiShared  The app's own Groq and Gemini keys, for everyone signed in, up to
//           a daily allowance (config/ai, see aiCore.js). Researchers who add
//           their own key in Settings call Google or Groq straight from their
//           device instead, and do not touch this allowance.
// aiClaude  Claude, on the owner's own Anthropic API key. Managers (super user
//           and admins) may call it (owner, 2026-12-15).
//
// The keys are Firebase secrets that only these functions can read.
// One-time setup, from the project folder (the project must be on the Blaze
// plan, which has a free allowance for functions):
//   firebase functions:secrets:set GROQ_API_KEY       (console.groq.com/keys)
//   firebase functions:secrets:set GEMINI_API_KEY     (aistudio.google.com/apikey)
//   firebase functions:secrets:set ANTHROPIC_API_KEY  (platform.claude.com, optional)
//   firebase deploy --only functions
// After that, every merge to main deploys them again (deploy.yml).
//
// Both take { prompt } and return { text, provider, model, quota? }.
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { logger } from 'firebase-functions';
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import Anthropic from '@anthropic-ai/sdk';
import { CLAUDE_MAX_PROMPT_CHARS, aiConfig, isManager, isStaff, mayUseAi, quotaCheck, sharedOrder, today } from './aiCore.js';

initializeApp();
const db = getFirestore();

const GROQ_API_KEY = defineSecret('GROQ_API_KEY');
const GEMINI_API_KEY = defineSecret('GEMINI_API_KEY');
const ANTHROPIC_API_KEY = defineSecret('ANTHROPIC_API_KEY');
// The app's paid Gemini key, for managers only (owner, 2026-12-15). "not-set" until there is one.
const GEMINI_PAID_API_KEY = defineSecret('GEMINI_PAID_API_KEY');

// Each free-tier model has its own daily allowance, so the next one takes
// over when one runs out. Pin one with GROQ_MODEL=... or GEMINI_MODEL=... in
// functions/.env
const GROQ_MODELS = process.env.GROQ_MODEL
  ? [process.env.GROQ_MODEL]
  : ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'openai/gpt-oss-20b'];
const GEMINI_MODELS = process.env.GEMINI_MODEL
  ? [process.env.GEMINI_MODEL]
  : ['gemini-3.5-flash', 'gemini-flash-latest', 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest'];
const CLAUDE_MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-5';

// A key pasted into the secrets prompt can carry a stray space or line break.
const clean = (s) => String(s || '').replace(/\s+/g, '');

class TooLong extends Error {}

// One model gets this long before the next one is tried, and the whole request
// stops trying new models after TOTAL_MS, so a stuck provider never keeps the
// researcher waiting for minutes.
const PER_MODEL_MS = 45000;
const TOTAL_MS = 120000;
const timeLeft = (start) => TOTAL_MS - (Date.now() - start);
async function post(url, init, start) {
  const left = Math.min(PER_MODEL_MS, timeLeft(start));
  if (left < 5000) throw new Error('out of time');
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(left) });
  } catch (e) {
    throw new Error(e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'timed out' : String(e?.message || e));
  }
}

async function askGroq(prompt, start = Date.now()) {
  const key = clean(GROQ_API_KEY.value());
  if (!key) throw new Error('No Groq key is set.');
  let last = null;
  for (const model of GROQ_MODELS) {
    let res;
    try {
      res = await post('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({ model, temperature: 0.4, messages: [{ role: 'user', content: prompt }] }),
      }, start);
    } catch (e) { last = new Error(`Groq ${model}: ${e.message}`); if (timeLeft(start) < 5000) break; continue; }
    if (res.status === 413) throw new TooLong('Too long for Groq.');
    if (!res.ok) { last = new Error(`Groq ${model}: ${res.status}`); continue; }
    const data = await res.json();
    const text = String(data?.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    if (text) return { text, model };
    last = new Error(`Groq ${model}: empty answer`);
  }
  throw last || new Error('Groq did not answer.');
}

async function askGemini(prompt, secret = GEMINI_API_KEY, start = Date.now()) {
  const key = clean(secret.value());
  if (!key) throw new Error('No Gemini key is set.');
  let last = null;
  for (const model of GEMINI_MODELS) {
    let res;
    try {
      res = await post(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.4 } }),
      }, start);
    } catch (e) { last = new Error(`Gemini ${model}: ${e.message}`); if (timeLeft(start) < 5000) break; continue; }
    if (!res.ok) { last = new Error(`Gemini ${model}: ${res.status}`); continue; }
    const data = await res.json();
    const text = (data?.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('').trim();
    if (text) return { text, model };
    last = new Error(`Gemini ${model}: empty answer`);
  }
  throw last || new Error('Gemini did not answer.');
}

/** The caller's profile, checked: signed in, active, AI switched on for their role. */
async function caller(request) {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in to use the AI.');
  const [me, perms, cfg] = await Promise.all([
    db.doc(`users/${uid}`).get(),
    db.doc('config/permissions').get(),
    db.doc('config/ai').get(),
  ]);
  const profile = me.exists ? me.data() : null;
  if (!mayUseAi(profile, perms.exists ? perms.data().roles : null)) {
    throw new HttpsError('permission-denied', 'The AI tools are not switched on for this account.');
  }
  return { uid, profile, cfg: aiConfig(cfg.exists ? cfg.data() : {}) };
}

function promptOf(request, max) {
  const prompt = String(request.data?.prompt || '');
  if (!prompt.trim()) throw new HttpsError('invalid-argument', 'Nothing to ask.');
  if (prompt.length > max) throw new HttpsError('invalid-argument', 'too long');
  return prompt;
}

/** Counts one shared request, or refuses when today's allowance is used up. */
async function take(uid, staff, cfg) {
  const day = today();
  const dayRef = db.doc(`aiUsage/${day}`);
  const mineRef = db.doc(`aiUsage/${day}/users/${uid}`);
  return db.runTransaction(async (t) => {
    const [d, m] = await Promise.all([t.get(dayRef), t.get(mineRef)]);
    const all = Number(d.data()?.count) || 0;
    const mine = Number(m.data()?.count) || 0;
    const check = quotaCheck({ mine, all, staff, cfg });
    if (!check.ok) return check;
    t.set(dayRef, { count: FieldValue.increment(1), at: FieldValue.serverTimestamp() }, { merge: true });
    t.set(mineRef, { count: FieldValue.increment(1), at: FieldValue.serverTimestamp() }, { merge: true });
    return { ...check, quota: { ...check.quota, used: mine + 1, left: check.quota.left - 1 } };
  });
}

/** Gives back a counted request that no provider could answer. */
async function giveBack(uid) {
  const day = today();
  try {
    await Promise.all([
      db.doc(`aiUsage/${day}`).set({ count: FieldValue.increment(-1) }, { merge: true }),
      db.doc(`aiUsage/${day}/users/${uid}`).set({ count: FieldValue.increment(-1) }, { merge: true }),
    ]);
  } catch { /* a lost refund only costs one request */ }
}

export const aiShared = onCall(
  { secrets: [GROQ_API_KEY, GEMINI_API_KEY, GEMINI_PAID_API_KEY], timeoutSeconds: 300, memory: '512MiB', maxInstances: 5, cors: true },
  async (request) => {
    const { uid, profile, cfg } = await caller(request);
    if (request.data?.task === 'quota') {
      const day = today();
      const [d, m] = await Promise.all([db.doc(`aiUsage/${day}`).get(), db.doc(`aiUsage/${day}/users/${uid}`).get()]);
      return { quota: quotaCheck({ mine: Number(m.data()?.count) || 0, all: Number(d.data()?.count) || 0, staff: isStaff(profile.role), cfg }).quota, sharedOn: cfg.sharedOn };
    }
    if (request.data?.paid) {
      // the paid key: managers only, not counted against the free allowance
      if (!isManager(profile.role)) throw new HttpsError('permission-denied', 'The paid AI is only for managers.');
      const key = clean(GEMINI_PAID_API_KEY.value());
      if (!key || key === 'not-set') throw new HttpsError('failed-precondition', 'paid-off');
      const prompt = promptOf(request, CLAUDE_MAX_PROMPT_CHARS);
      try {
        const out = await askGemini(prompt, GEMINI_PAID_API_KEY);
        return { ...out, provider: 'paid' };
      } catch (e) {
        logger.warn('paid AI failed', { error: String(e.message || e) });
        throw new HttpsError('unavailable', 'busy');
      }
    }
    if (!cfg.sharedOn) throw new HttpsError('failed-precondition', 'shared-off');
    const prompt = promptOf(request, cfg.maxPromptChars);
    const counted = await take(uid, isStaff(profile.role), cfg);
    if (!counted.ok) throw new HttpsError('resource-exhausted', counted.reason, { quota: counted.quota });
    let last = null;
    const start = Date.now();
    for (const provider of sharedOrder(prompt.length, cfg)) {
      if (timeLeft(start) < 5000) break;
      try {
        const out = provider === 'groq' ? await askGroq(prompt, start) : await askGemini(prompt, GEMINI_API_KEY, start);
        return { ...out, provider, quota: counted.quota };
      } catch (e) {
        last = e;
        logger.warn('shared AI provider failed', { provider, error: String(e.message || e) });
      }
    }
    await giveBack(uid);
    throw new HttpsError(last instanceof TooLong ? 'invalid-argument' : 'unavailable', last instanceof TooLong ? 'too long' : 'busy');
  },
);

export const aiClaude = onCall(
  { secrets: [ANTHROPIC_API_KEY], timeoutSeconds: 540, memory: '512MiB', maxInstances: 2, cors: true },
  async (request) => {
    const { profile } = await caller(request);
    if (!isManager(profile.role)) throw new HttpsError('permission-denied', 'Claude is only for managers.');
    const prompt = promptOf(request, CLAUDE_MAX_PROMPT_CHARS);
    const client = new Anthropic({ apiKey: clean(ANTHROPIC_API_KEY.value()) });
    try {
      // A request that Claude's safety checks decline is re-run on the model
      // Anthropic picks for that case, inside the same call.
      const response = await client.beta.messages.create({
        model: CLAUDE_MODEL,
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'medium' },
        messages: [{ role: 'user', content: prompt }],
      });
      if (response.stop_reason === 'refusal') throw new HttpsError('failed-precondition', 'Claude declined this request.');
      const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
      if (!text) throw new HttpsError('unavailable', 'Claude returned an empty answer.');
      return { text, provider: 'claude', model: response.model };
    } catch (e) {
      if (e instanceof HttpsError) throw e;
      if (e instanceof Anthropic.AuthenticationError) throw new HttpsError('failed-precondition', 'The Anthropic key is missing or wrong.');
      if (e instanceof Anthropic.RateLimitError) throw new HttpsError('resource-exhausted', 'Claude is busy, try again in a minute.');
      if (e instanceof Anthropic.BadRequestError) throw new HttpsError('invalid-argument', String(e.message || 'Claude could not take this request.'));
      logger.error('Claude failed', { error: String(e.message || e) });
      throw new HttpsError('unavailable', 'Could not reach Claude.');
    }
  },
);
