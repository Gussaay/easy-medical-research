// AI layer. Four providers, tried in the order the researcher sets in Settings
// (aiorder.js), each taking over when the one before is busy or fails:
//   shared  the app's own AI, for everyone signed in: Groq and Gemini on the
//           app's keys, held by a Cloud Function (functions/index.js), up to
//           a daily allowance. Nothing to set up.
//   gemini  the researcher's own Gemini key, called straight from the device
//   groq    the researcher's own Groq key, called straight from the device
//   claude  Claude on the owner's own key, through a Cloud Function; owner only
// When signed in, the own keys and the order also live in the person's own
// account (cloud.js), so they work on any device they sign in on.
//
// Ground rule baked into every prompt: never invent a reference,
// a number, or a finding. Work only from what was fetched or pasted.
import { askForFreeAi, asksForTool, freeAllowed } from './aiconsent.js';
import { getStore, setStore } from './store.js';
import { timeLimit } from './timelimit.js';
import { bumpUsage } from './licence.js';
import { permissionsFor } from './permissions.js';
import { isManagerAccount, readsWhole, usableOrder } from './aiorder.js';
import { appraisalPrompt } from './appraisal.js';
import { SEARCH_ONLY } from './librarysearch.js';
import { instructionsNote } from './reviewBuilder.js';
import { ONE_GO_LIMIT, coverageOf, notesPrompt, partPrompt, wholePrompt } from './editorreview.js';
import { AI_SEED, AI_TEMPERATURE, answerKey, keepAnswer, keptAnswer } from './steady.js';
import { rewriteThrough } from './textEngine.js';
import { Busy, askPinned as pinnedRequest, busyStatus, refusal } from './pinned.js';
import { CAPABILITIES, firstModel, inferCapability } from './aiRouter.js';
import { logAcceptance, recordCall } from './aiCallLog.js';

export { Busy } from './pinned.js';

const MODELS = ['gemini-3.5-flash', 'gemini-flash-latest', 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest'];
// Groq changes its line-up often, so the saved choice comes first and the
// list is only a fallback; testGroqKey() picks from what Groq offers today.
export const GROQ_MODELS = ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'moonshotai/kimi-k2-instruct', 'qwen/qwen3-32b', 'openai/gpt-oss-20b', 'llama-3.1-8b-instant'];
const GROQ = 'https://api.groq.com/openai/v1';

const settingsNow = () => getStore('settings', {});

// One model on an own key gets this long before the next one is tried.
const OWN_KEY_MS = 60000;
const timed = () => timeLimit(OWN_KEY_MS);

// The app AI was switched off by the owner, or is not deployed: skip it until reload.
// In the search-only release the free and paid app AI are off (owner, 2026-12-15),
// so the app knows it from the start and tools show that before anyone presses a
// button, instead of failing afterwards with a server code (QA: "internal [0]").
let sharedOff = SEARCH_ONLY;

/**
 * Does this model name belong to this provider?
 *
 * A plan carries a provider and a model, and they were allowed to drift: a review
 * pinned to Gemini could carry a Groq model name left over from the answers before
 * it, and that name went to Google's endpoint - `models/openai%2Fgpt-oss-120b`
 * - which Google rejects with a 400 "unexpected model name format" (Malaz test,
 * 19 Dec 2026, ten times in one reading). A model name is not portable.
 */
export function modelBelongs(provider, model = '') {
  const m = String(model || '');
  if (!m) return false;
  if (provider === 'gemini') return MODELS.includes(m);
  if (provider === 'groq') return GROQ_MODELS.includes(m) || /^[a-z0-9.-]+\/[a-z0-9.-]+$/i.test(m);
  return false;
}

/** The model to use on this provider: its own when it belongs, otherwise the provider's first. */
export function modelForProvider(provider, model = '') {
  if (modelBelongs(provider, model)) return model;
  if (provider === 'gemini') return MODELS[0];
  if (provider === 'groq') return GROQ_MODELS[0];
  return '';
}

/**
 * Whether this provider's model is chosen by the server, one request at a time.
 *
 * The plan then carries the provider's own name as its model ('shared', 'paid',
 * 'claude'), because there is no single model to name: the app's own pool picks
 * per request. Such a plan must be pinned by provider, and the model that
 * answered is adopted as the review's model - comparing the answer against the
 * literal 'shared' rejected every answer the app's free AI gave and stopped a
 * reading at 7 of 10 parts (Malaz test, 19 Dec 2026).
 */
export function serverPickedModel(provider = '', model = '') {
  const p = String(provider || '').trim();
  if (!p || p === 'gemini' || p === 'groq') return false;
  const m = String(model || '').trim();
  return !m || m === p;
}

/**
 * The model a review is held to, for the plan it is running under.
 *
 * A provider whose model the server chooses pins the review by provider: the model
 * that answered is recorded, and it never constrains the next part, because the pool
 * decides per request and can serve a model from another family. Reviews stored before
 * that flag existed are read against the plan, so a review begun on 1.0.164 carries on
 * instead of stopping (19 Dec 2026).
 */
export function reviewPin(plan, readBy = null) {
  if (!readBy) return null;
  const serverPicked = Boolean(readBy.serverPicked || serverPickedModel(plan?.provider, plan?.model));
  return { ...readBy, serverPicked };
}

/**
 * The model a server-picked reading should ask for, when this review already has one.
 *
 * The shared provider's pool chooses a model per request, so two readings of the same
 * part could be answered by different models and disagree by 40% on the same text
 * (tester, 20 Dec 2026: Objectives 13 against 10 with 3 in common). Naming the model
 * that read the rest of the review asks the pool for it first; the pool falls back to
 * its own order when that model cannot serve the request, and the reply still says
 * which model answered. A model from another provider is never sent.
 */
export function preferredModelFor(plan, readBy = null) {
  if (!plan || !readBy || !readBy.model) return '';
  if (readBy.provider !== plan.provider) return '';
  if (!serverPickedModel(plan.provider, plan.model)) return '';
  return String(readBy.model);
}

/** What decides which providers can be used now. */
export function aiState(settings = settingsNow(), account = getStore('account', null)) {
  return {
    geminiKey: settings.geminiKey,
    groqKey: settings.groqKey,
    signedIn: Boolean(account?.uid),
    owner: account?.role === 'super_user' && account?.status !== 'blocked',
    manager: isManagerAccount(account),
    sharedOff,
  };
}

/** Which providers to try, in order. */
export function providerOrder(settings = settingsNow()) {
  return usableOrder(settings.aiProvider, aiState(settings));
}

/** The person's own keys on this device, in their saved order: 'gemini', 'groq'. */
export function ownKeyOrder(settings = settingsNow()) {
  return providerOrder(settings).filter((p) => (p === 'gemini' && settings.geminiKey) || (p === 'groq' && settings.groqKey));
}

/** True when the person has their own Gemini or Groq key here (not the app's AI). */
export const hasOwnKey = (settings = settingsNow()) => ownKeyOrder(settings).length > 0;

/** True when at least one AI can be used now: the app's, an own key, or Claude. */
export function hasKey() {
  return providerOrder().length > 0;
}

const NO_AI = 'Sign in to use the app AI, or add your own Gemini or Groq key in Settings.';

class KeyError extends Error {}

// The model and provider that gave the last answer, recorded with each kept result
// (developer review, 17 Dec 2026).
let lastModel = '';
let lastProvider = '';

/** Of two refusals of one key, the one that is over first: another model may still have requests left. */
const spent = (e) => e?.code === 'exhausted' || e?.code === 'no-allowance';
const soonest = (was, now) => (was?.busy && !spent(was) && spent(now) ? was : now);

async function askGemini(prompt, key, preferred) {
  let lastError = null;
  const line = preferred ? [preferred, ...MODELS.filter((m) => m !== preferred)] : MODELS;
  for (const model of line) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: AI_TEMPERATURE, seed: AI_SEED },
          }),
          signal: timed(),
        },
      );
      // Only a refusal of the key itself is a key error. A 400 is also what Google
      // says for a malformed request - including a model name it cannot serve - and
      // reading that as "your key was refused" sent a working key to Settings twice.
      if (res.status === 401 || res.status === 403) {
        throw new KeyError('Gemini refused your key. It may have expired or been switched off. Check it in Settings, or make a new one in Google AI Studio.');
      }
      if (res.status === 400) {
        const said = await res.text().catch(() => '');
        if (/API_KEY_INVALID|API key not valid|API key expired|apiKeyInvalid/i.test(said)) {
          throw new KeyError('Gemini refused your key. It may have expired or been switched off. Check it in Settings, or make a new one in Google AI Studio.');
        }
        lastError = new Error(`Gemini refused the request (400): ${String(said).replace(/\s+/g, ' ').slice(0, 200) || 'no reason given'}`);
        continue;
      }
      // Why it refused, in Google's own terms; a wait that ends soon is said before one that ends tomorrow.
      if (busyStatus(res.status)) { lastError = soonest(lastError, await refusal('gemini', res, model)); continue; }
      if (!res.ok) { lastError = new Error(`Gemini error ${res.status}.`); continue; }
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') || '';
      if (!text.trim()) { lastError = new Error('Gemini returned an empty answer. Try again.'); continue; }
      lastModel = model;
      lastProvider = 'gemini';
      // What Google says actually answered, when it says. Recorded, never inferred:
      // an empty string means the provider did not name a version this time.
      return { text: text.trim(), provider: 'gemini', model, modelVersion: String(data?.modelVersion || '') };
    } catch (e) {
      if (e instanceof KeyError) throw e;
      lastError = e;
    }
  }
  throw lastError || new Error('Could not reach Gemini. Check your connection.');
}

async function askGroq(prompt, key, preferred) {
  const models = [...new Set([preferred, ...GROQ_MODELS].filter(Boolean))];
  const tried429 = new Set();
  let lastError = null;
  for (let i = 0; i < models.length; i += 1) {
    const model = models[i];
    try {
      const res = await fetch(`${GROQ}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({ model, temperature: AI_TEMPERATURE, seed: AI_SEED, messages: [{ role: 'user', content: prompt }] }),
        signal: timed(),
      });
      if (res.status === 401 || res.status === 403) {
        throw new KeyError('Groq rejected the key. Check it in Settings (it should start with "gsk_").');
      }
      if (res.status === 404 || res.status === 400) { lastError = new Error(`Groq model ${model} is not available.`); continue; }
      if (res.status === 413) throw new Error('That is too long for Groq in one go. Try a shorter text, or use Gemini.');
      if (res.status === 429) {
        // Groq's free tier counts words per minute for each model: wait a little once, else try the next model.
        const wait = Math.min(Number(res.headers.get('retry-after')) || 8, 20);
        // Minutes or hours away: the next model is asked now, not after a pause.
        if (Number(res.headers.get('retry-after')) > 60) tried429.add(model);
        if (!tried429.has(model)) { tried429.add(model); await new Promise((r) => setTimeout(r, wait * 1000)); models.splice(models.indexOf(model) + 1, 0, model); }
        lastError = soonest(lastError, await refusal('groq', res, model));
        continue;
      }
      if (!res.ok) { lastError = new Error(`Groq error ${res.status}.`); continue; }
      const data = await res.json();
      const text = (data?.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/g, '');
      if (!text.trim()) { lastError = new Error('Groq returned an empty answer. Try again.'); continue; }
      lastModel = model;
      lastProvider = 'groq';
      // Groq's own fingerprint of the backend that answered, when it sends one.
      return { text: text.trim(), provider: 'groq', model, systemFingerprint: String(data?.system_fingerprint || '') };
    } catch (e) {
      if (e instanceof KeyError || /too long/.test(e.message)) throw e;
      lastError = e;
    }
  }
  throw lastError || new Error('Could not reach Groq. Check your connection.');
}

/**
 * A server code or an empty message is never shown to a person (QA 2026-12-15:
 * "internal [0]"). Plain words instead, with a short reference to quote.
 */
export function plainError(e) {
  const msg = String(e?.message || '').trim();
  const raw = !msg || /^(functions\/)?(internal|unknown|undefined|null|error)\b|\[\d+\]|^\d+$|^[a-z-]+\/[a-z-]+$/i.test(msg);
  if (!raw) return e instanceof Error ? e : new Error(msg);
  const ref = `ER-${Date.now().toString(36).slice(-5).toUpperCase()}`;
  // the details stay in the console for the developers
  try { console.warn('AI error', ref, e?.code || '', msg); } catch { /* no console */ }
  return new Error(`Something went wrong on the app’s side, so this did not run. Your text is still here. Try again later, and if it happens again, send this reference to support: ${ref}.`);
}

/** The time a wait ends, in the reader's clock: "14:20", or "Sat 14:20" when it is another day. */
export function whenWords(t) {
  const n = Number(t) || 0;
  if (!n) return '';
  const d = new Date(n);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString([], { weekday: 'short' })} ${time}`;
}

/**
 * What to say when the app's own AI cannot answer, naming the cause the server
 * sent with the refusal (functions/index.js askPool -> poolProblem): no key at
 * all, every key cooling down until a time, every key refused, or the day's
 * requests used up. "The AI is busy" alone is not enough (owner, 18 Dec 2026).
 * The error carries busy, code and retryAt, so a running review can wait for
 * the right moment instead of retrying every minute for hours.
 */
export function busyError(details = {}, which = 'shared') {
  const ar = settingsNow().lang === 'ar';
  const reason = details?.reason || {};
  const code = String(reason.code || 'unknown');
  const when = whenWords(Number(reason.retryAt) || 0);
  const own = ar
    ? 'أضف مفتاح Gemini أو Groq الخاص بك من الإعدادات لتكمل الآن.'
    : 'Add your own Gemini or Groq key in Settings to carry on now.';
  let text;
  if (which !== 'shared') {
    text = ar ? 'تعذّر الوصول إلى هذا الذكاء الاصطناعي الآن. جرّب بعد قليل.' : 'This AI could not be reached just now. Try again in a minute.';
  } else if (code === 'no-keys') {
    text = ar ? `ذكاء التطبيق لا يملك مفتاحًا بعد. ${own}` : `The app's AI has no key set up yet. ${own}`;
  } else if (code === 'off') {
    text = ar ? `كل مفاتيح ذكاء التطبيق متوقفة. ${own}` : `Every key for the app's AI is switched off. ${own}`;
  } else if (code === 'exhausted') {
    text = ar
      ? `ذكاء التطبيق استخدم طلباته المجانية اليوم على كل المفاتيح. يعود ${when || 'غدًا'}. ${own}`
      : `The app's AI has used its free requests for today on every key. It comes back ${when || 'tomorrow'}. ${own}`;
  } else if (code === 'resting') {
    text = ar
      ? `ذكاء التطبيق يرتاح لحظة بعد حد المزوّد، ويحاول مجددًا ${when || 'بعد قليل'}.`
      : `The app's AI is resting for a moment after the provider's limit. It tries again ${when || 'in a minute'}.`;
  } else if (code === 'rejected') {
    text = ar
      ? `مزوّد الذكاء رفض كل مفاتيح التطبيق. تُفحص مجددًا ${when || 'بعد قليل'}. ${own}`
      : `The provider refused every key for the app's AI. They are checked again ${when || 'in a while'}. ${own}`;
  } else if (code === 'capped') {
    text = ar
      ? `ذكاء التطبيق بلغ الحد اليومي الذي وضعه صاحبه. يعود ${when || 'غدًا'}. ${own}`
      : `The app's AI has reached the daily limit its owner set. It comes back ${when || 'tomorrow'}. ${own}`;
  } else if (code === 'timeout') {
    text = ar ? 'ذكاء التطبيق تأخر في الرد. حاول مجددًا.' : "The app's AI took too long to answer. Try again.";
  } else if (reason.keys?.length) {
    text = ar
      ? `ذكاء التطبيق لا يستطيع الرد الآن: ${reason.keys.length} مفاتيح بين راحة ومستخدمة. أولها يعود ${when || 'بعد قليل'}.`
      : `The app's AI cannot answer right now: ${reason.keys.length} keys are resting or used up. The first is back ${when || 'in a while'}.`;
  } else {
    text = ar ? 'ذكاء التطبيق لم يستطع الرد الآن. حاول بعد قليل.' : "The app's AI could not answer just now. Try again in a minute.";
  }
  const err = new Error(text);
  err.busy = true;
  err.code = code;
  err.retryAt = Number(reason.retryAt) || 0;
  err.reason = reason;
  return err;
}

/** Words for what the app's functions send back when they say no. */
function functionError(e, which) {
  const code = String(e?.code || '').replace(/^functions\//, '');
  const msg = String(e?.message || '');
  if (code === 'not-found' || (code === 'internal' && /not found|404/i.test(msg))) {
    if (which === 'shared') sharedOff = true;
    return new Error(which === 'claude' ? 'Claude is not set up on the server yet.' : 'The app AI is not set up yet. Add your own Gemini or Groq key in Settings for now.');
  }
  if (code === 'failed-precondition' && msg === 'paid-off') return new Error('The app’s paid AI has no key yet. Use the free app AI for now.');
  if (code === 'internal' && (!msg || /^internal$/i.test(msg))) {
    // a function that is not deployed answers with a bare "internal" (seen in the owner's review, 2026-12-15)
    if (which === 'shared') sharedOff = true;
    const ar = settingsNow().lang === 'ar';
    if (which === 'claude') return new Error(ar ? 'تعذّر الوصول إلى Claude على الخادم. جرّب ذكاء التطبيق المجاني.' : 'Claude could not be reached on the server. Try the free app AI.');
    return new Error(ar ? 'تعذّر الوصول إلى ذكاء التطبيق الآن. حاول لاحقًا، أو أضف مفتاح Gemini أو Groq المجاني الخاص بك في الإعدادات.' : 'The app AI could not be reached just now. Try again later, or add your own free Gemini or Groq key in Settings.');
  }
  if (code === 'failed-precondition' && msg === 'shared-off') {
    sharedOff = true;
    return new Error('The app AI is switched off for now. Add your own Gemini or Groq key in Settings.');
  }
  if (code === 'resource-exhausted' && which === 'shared') {
    if (e?.details?.quota) setStore('aiQuota', { ...e.details.quota, day: new Date().toDateString() });
    // The day's allowance being used up is a refusal, not a missing key: it carries busy,
    // the code and the moment it comes back, so a running review can hand over to another
    // AI or say which one stopped and whether another is switched on. Without the flags it
    // read as "your key is missing or was refused" and named no AI (round 6, 1.0.147).
    const err = busyError({ ...(e?.details || {}), reason: { ...(e?.details?.reason || {}), code: 'exhausted' } }, which);
    if (msg) {
      err.message = msg === 'pool'
        ? 'The app AI has reached today’s limit for everyone. It opens again tomorrow, or add your own free key in Settings.'
        : 'You have used today’s free app AI. It opens again tomorrow, or add your own free Gemini or Groq key in Settings for more.';
    }
    return err;
  }
  if (code === 'unauthenticated') return new Error('Sign in again to use the app AI.');
  if (code === 'permission-denied') return new KeyError(msg || 'This account cannot use that AI.');
  if (code === 'invalid-argument' && /too long/.test(msg)) return new Error('That is too long for the app AI in one go. Try a shorter text.');
  if (code === 'deadline-exceeded') return new Error('The AI took too long. Try again.');
  if (/^(busy|unavailable)$/i.test(msg) || code === 'unavailable') return busyError(e?.details || {}, which);
  return plainError(e);
}

async function askServer(which, prompt, { model = '' } = {}) {
  const { callFunction } = await import('./cloud.js');
  const body = which === 'paid' ? { prompt, paid: true } : model ? { prompt, model } : { prompt };
  try {
    const res = await callFunction(which === 'claude' ? 'aiClaude' : 'aiShared', body, which === 'shared' ? 150000 : 540000);
    if (res?.quota) setStore('aiQuota', { ...res.quota, day: new Date().toDateString() });
    const model = String(res?.model || '');
    // The server says which provider answered: it may rotate inside one request.
    const served = String(res?.provider || which);
    lastModel = model;
    lastProvider = served;
    return { text: String(res?.text || '').trim(), provider: served, model, rotated: served !== which };
  } catch (e) {
    throw functionError(e, which);
  }
}

/** Today's app-AI allowance for the signed-in person, from the server. */
export async function refreshAiQuota() {
  if (!getStore('account', null)) return null;
  try {
    const { callFunction } = await import('./cloud.js');
    const res = await callFunction('aiShared', { task: 'quota' }, 30000);
    if (res?.sharedOn === false) sharedOff = true;
    if (res?.quota) setStore('aiQuota', { ...res.quota, day: new Date().toDateString(), sharedOn: res.sharedOn !== false });
    return res?.quota || null;
  } catch (e) {
    functionError(e, 'shared');
    return null;
  }
}

/** Ask Groq which chat models this key can use today, and keep the best one. */
export async function pickGroqModel(key) {
  try {
    const res = await fetch(`${GROQ}/models`, { headers: { Authorization: `Bearer ${key}` } });
    if (res.status === 401 || res.status === 403) throw new KeyError('Groq rejected the key. Check it (it should start with "gsk_").');
    if (!res.ok) return null;
    const ids = ((await res.json())?.data || []).filter((m) => m.active !== false).map((m) => m.id)
      .filter((id) => !/whisper|tts|guard|embed|vision|playai|orpheus|compound/i.test(id));
    return GROQ_MODELS.find((m) => ids.includes(m)) || ids.find((id) => /70b|120b|kimi|qwen3/i.test(id)) || ids[0] || null;
  } catch (e) {
    if (e instanceof KeyError) throw e;
    return null;
  }
}

/** One provider, by name. Returns { text, provider, model } (and rotated, for the app's own AI). */
function askOne(p, prompt, settings, model) {
  if (p === 'groq') return askGroq(prompt, settings.groqKey, model || settings.groqModel);
  if (p === 'gemini') return askGemini(prompt, settings.geminiKey, model);
  return askServer(p, prompt);
}

/**
 * Ask the AI. steady: keep the answer under a fingerprint of the question, and give
 * the kept answer back when the same question comes again (steady.js), so the same
 * text gets the same review. fresh: ask again even when an answer is kept, and keep the new one.
 */
/** Which wall stopped a call: the provider's rate limit, or the day's allowance. */
function wallOf(e) {
  if (e?.code === 'exhausted' || /allowance|quota/i.test(String(e?.message || ''))) return 'quota';
  if (Number(e?.status) === 429 || /rate.?limit|too many requests|busy/i.test(String(e?.message || ''))) return 'rate';
  return '';
}

export async function ask(prompt, { provider, model, steady = false, fresh = false, capability, budget, json = false } = {}) {
  const key = steady ? answerKey(prompt, provider || 'ai') : null;
  if (key && !fresh) {
    const kept = await keptAnswer(key);
    if (kept?.text) return kept.text;
  }
  // What this call needs, so the router can pick the cheapest model that does it:
  // the call site's own word when it knows, otherwise read off the prompt.
  const cap = CAPABILITIES.includes(capability) ? capability : inferCapability(prompt);
  const chars = String(prompt || '').length;
  const chosen = model || firstModel({ provider: provider || '', capability: cap, chars: budget ? Math.min(chars, budget) : chars });
  const started = Date.now();
  let text;
  try {
    text = await askNow(prompt, { provider, model: chosen || undefined });
  } catch (e) {
    recordCall({
      task: cap, capability: cap, provider: provider || 'auto', model: chosen || '',
      // which key answered (the shared pool or the person's own), and which wall it hit
      key: provider === 'gemini' || provider === 'groq' ? 'personal' : 'shared',
      wall: wallOf(e), chars, ms: Date.now() - started, ok: false, why: String(e?.message || e).slice(0, 140),
    });
    throw e;
  }
  const usage = getStore('aiUsage', {}) || {};
  const served = usage.servedBy || provider || 'auto';
  recordCall({
    task: cap, capability: cap,
    provider: served,
    model: usage.lastModel || chosen || '',
    key: served === 'gemini' || served === 'groq' ? 'personal' : 'shared',
    chars, ms: Date.now() - started, ok: true,
  });
  // A JSON answer that does not parse is a rejected result, and says so in the log.
  if (json) {
    try { JSON.parse(String(text).replace(/^```(?:json)?\s*|\s*```$/g, '')); logAcceptance(true); } catch { logAcceptance(false); }
  }
  if (key) {
    keepAnswer(key, text, { provider: usage.last || '', model: usage.lastModel || '', fallback: Boolean(usage.fallback) });
  }
  return text;
}

const FREE_NOT_ASKED = 'The free AI was not used, because you have not said it may read this work. Nothing was sent to it.';
async function askNow(prompt, { provider, model } = {}) {
  lastModel = '';
  lastProvider = '';
  const settings = settingsNow();
  const account = getStore('account', null);
  if (!permissionsFor(account, getStore('permTable', null)).useAi) {
    throw new Error('Your account does not have the AI tools switched on. Ask the person who runs your workspace.');
  }
  const order = provider ? [provider] : providerOrder(settings);
  if (!order.length) throw new Error(NO_AI);
  let lastError = null;
  const failed = [];
  let again = 1; // how often the person may have their own keys asked once more
  for (let i = 0; i < order.length; i += 1) {
    const p = order[i];
    // An unpublished paper never goes to the free AI unasked: not when a key of theirs fails, not as the first AI.
    if (p === 'shared' && !provider) {
      const projectId = getStore('activeProject', '') || '';
      const own = failed.some((f) => f.id === 'gemini' || f.id === 'groq');
      const paper = Boolean((getStore('projects', []) || []).find((x) => x?.id === projectId)?.manuscript);
      if (asksForTool({ own, paper, allowed: freeAllowed(projectId) })) {
        const answer = await askForFreeAi({ projectId, from: own ? failed[failed.length - 1].id : '', why: own ? failed[failed.length - 1].why : '' });
        if (answer === 'again' && again > 0) { again -= 1; failed.length = 0; lastError = null; i = -1; continue; }
        if (answer !== 'yes') {
          failed.push({ id: 'shared', why: FREE_NOT_ASKED });
          if (failed.length === 1) throw new Error(FREE_NOT_ASKED);
          continue;
        }
      }
    }
    try {
      const out = await askOne(p, prompt, settings, model);
      if (!out?.text) throw new Error('The AI returned an empty answer. Try again.');
      // The provider rotation (a different AI in Settings answering, or the app's own AI
      // answering with another provider) is recorded here and shown, never silent.
      setStore('aiUsage', {
        ...bumpUsage(getStore('aiUsage', {})),
        // `last` is the route that was asked (the app's AI, or the person's own key), and
        // `servedBy` is the provider that actually answered inside it. The app's AI can be
        // served by Groq without that being the person's Groq key: reading the two as one
        // made the allowance line say "your own key answered" after a shared call
        // (found on the live build, 18 Dec 2026).
        last: p, servedBy: out.provider || p, lastModel: out.model || '', lastPinned: order[0], fallback: i > 0 || Boolean(out.rotated),
      });
      return out.text;
    } catch (e) {
      lastError = e;
      // A wrong key is worth saying at once when there is no other provider.
      if (e instanceof KeyError && order.length === 1) throw e;
      failed.push({ id: p, why: String(e?.message || e).slice(0, 160) });
      // The next AI in Settings takes over, and the person is told (owner, 2026-12-16).
      if (i + 1 < order.length && !(order[i + 1] === 'shared' && !freeAllowed(getStore('activeProject', '') || ''))) setStore('aiNotice', { at: Date.now(), from: p, to: order[i + 1], why: failed[failed.length - 1].why });
    }
  }
  if (failed.length > 1) {
    setStore('aiNotice', null);
    throw new Error(`None of the AIs chosen in Settings could answer:\n${failed.map((f) => `- ${AI_NAMES[f.id] || f.id}: ${f.why}`).join('\n')}\nCheck your keys in Settings, or try again later.`);
  }
  throw lastError ? plainError(lastError) : new Error('Could not reach the AI service. Check your connection.');
}

/**
 * The AI a reading is pinned to: the first in Settings, with its first model and the fixed
 * settings. It is part of every kept answer's fingerprint, so a change of AI, model or settings
 * gives a new reading instead of an old one under the new name (developer review, 17 Dec 2026).
 */
export function pinnedPlan(settings = settingsNow()) {
  const provider = providerOrder(settings)[0] || 'none';
  const model = provider === 'groq' ? (settings.groqModel || GROQ_MODELS[0]) : provider === 'gemini' ? MODELS[0] : provider;
  return { provider, model, temperature: AI_TEMPERATURE, seed: AI_SEED };
}

/**
 * The next AI to pin a review to when the current one refuses (busy, over quota,
 * overloaded). The pin exists so one review is one model's reading, not so that a
 * refusing model can stop the review: the pool he pays for is the fallback, and the
 * review re-pins as a whole rather than mixing two models inside one part.
 */
export function nextPlan(plan, settings = settingsNow()) {
  const order = providerOrder(settings).filter((p) => p && p !== 'none');
  const at = order.indexOf(plan && plan.provider);
  const rest = at >= 0 ? order.slice(at + 1) : order.filter((p) => p !== (plan && plan.provider));
  const provider = rest[0];
  if (!provider) return null;
  const model = provider === 'groq' ? (settings.groqModel || GROQ_MODELS[0]) : provider === 'gemini' ? MODELS[0] : provider;
  return { provider, model, temperature: AI_TEMPERATURE, seed: AI_SEED };
}

/**
 * Ask the one AI a reading is pinned to, and nothing else: no second model, no other
 * provider inside the same reading (developer review, 17 Dec 2026). A busy or
 * over-quota AI throws a Busy error whose words are "busy, try again later", so the
 * person is told to try later instead of getting a different model's numbers.
 * Returns { text, provider, model, pinned, pinnedModel, rotated }.
 */
export async function askPinnedOnce(prompt, plan = pinnedPlan(), { signal, models, preferModel = '', run = '', capability = 'reason' } = {}) {
  if (!plan || !plan.provider || plan.provider === 'none') throw new Error(NO_AI);
  // A plan carries its provider and its model together. When the two disagree -
  // a model name left from the provider this review used before it re-pinned -
  // the model is re-pinned to this provider rather than sent to an endpoint that
  // cannot serve it.
  if ((plan.provider === 'gemini' || plan.provider === 'groq') && !modelBelongs(plan.provider, plan.model)) {
    plan = { ...plan, model: modelForProvider(plan.provider, plan.model), repinnedModel: true };
  }
  const account = getStore('account', null);
  if (!permissionsFor(account, getStore('permTable', null)).useAi) {
    throw new Error('Your account does not have the AI tools switched on. Ask the person who runs your workspace.');
  }
  const settings = settingsNow();
  const started = Date.now();
  let out;
  if (plan.provider === 'gemini' || plan.provider === 'groq') {
    // The models to try for this reading, in order. Gemini has more than one and
    // they fail independently, so a provider-side failure moves to the next one;
    // anything else (a refused key, a reply that cannot be used) stops here.
    const asked = (models || []).filter((m) => modelBelongs(plan.provider, m));
    const line = (asked.length ? asked : null) || (plan.provider === 'gemini' ? geminiModelsFor(plan) : [plan.model]);
    let lastBusy = null;
    for (const model of line) {
      try {
        out = await pinnedRequest({
          provider: plan.provider, model, prompt,
          geminiKey: settings.geminiKey || '', groqKey: settings.groqKey || '',
          temperature: plan.temperature ?? AI_TEMPERATURE, seed: plan.seed ?? AI_SEED, signal,
        });
        break;
      } catch (e) {
        const providerSide = e instanceof Busy && (e.status >= 500 || e.status === 429 || e.status === 408 || e.timeout);
        if (providerSide) lastBusy = soonest(lastBusy, e);
        if (providerSide && model !== line[line.length - 1]) continue;
        // Every model of the key was asked: the reason is the key's, not one model's.
        if (providerSide && line.length > 1 && spent(lastBusy)) lastBusy.message = lastBusy.message.replace(/ on (?!\w+day at )\S+(?=\. )/, '');
        throw providerSide ? lastBusy : e;
      }
    }
    if (!out) {
      recordCall({
        task: 'review', capability, run, provider: plan.provider, model: plan.model,
        key: plan.provider === 'gemini' || plan.provider === 'groq' ? 'personal' : 'shared',
        chars: String(prompt || '').length, ms: Date.now() - started, ok: false,
        wall: wallOf(lastBusy), why: String(lastBusy?.message || 'no answer').slice(0, 140),
      });
      throw lastBusy || new Error('The AI did not answer. Try again later.');
    }
  } else {
    // The app's own AI and Claude answer from the server, which reports the model it used.
    out = await askServer(plan.provider, prompt, { model: preferModel });
    if (!out?.text) throw new Error('The AI returned an empty answer. Try again later.');
  }
  // A pinned reading is logged like any other call, with the run it belongs to,
  // so the admin page can say what a review costs and per task, not just per call.
  recordCall({
    task: 'review', capability, run,
    provider: out.provider || plan.provider, model: out.model || plan.model,
    key: plan.provider === 'gemini' || plan.provider === 'groq' ? 'personal' : 'shared',
    chars: String(prompt || '').length, ms: Date.now() - started,
    ok: true, accepted: undefined,
  });
  setStore('aiUsage', {
    ...bumpUsage(getStore('aiUsage', {})),
    last: plan.provider, servedBy: out.provider, lastModel: out.model, lastPinned: plan.provider, fallback: Boolean(out.rotated),
    // which model actually answered, when it was not the pinned one
    modelFellBack: Boolean(out.model && plan.model && out.model !== plan.model),
  });
  return { ...out, pinned: plan.provider, pinnedModel: plan.model, rotated: Boolean(out.rotated), modelFellBack: Boolean(out.model && plan.model && out.model !== plan.model) };
}

/**
 * Gemini's models for one reading: the pinned one first, then the rest of the
 * line-up. A provider-side failure (5xx, 429, a timeout) may be answered by the
 * next model on the same key, because availability is not a reading's content;
 * a content or validation failure never moves to another model, because the
 * numbers have to be comparable (tester, 19 Dec 2026).
 */
export function geminiModelsFor(plan = {}) {
  // Only Gemini models: a plan that still carries another provider's model must not
  // put that name in front of Google's endpoint.
  const first = modelBelongs('gemini', plan.model) ? plan.model : MODELS[0];
  return [first, ...MODELS.filter((m) => m !== first)];
}

/**
 * How the app's own AI stands right now, for messages that must not claim "no
 * other AI is switched on" while it exists but is off: 'on' when it is in the
 * order, 'off' when the owner or the build switched it off, 'signed-out' when it
 * is there but needs a sign-in.
 */
export function appAiStanding(settings = settingsNow(), account = getStore('account', null)) {
  if (!sharedOff) return 'on';
  if (!account?.uid) return 'signed-out';
  return 'off';
}

/** Names of the AIs, for messages about which one answered. */
export const AI_NAMES = { shared: "The app's free AI", gemini: 'Gemini (your key)', groq: 'Groq (your key)', paid: "The app's paid AI", claude: 'Claude' };

/** Splits a long text into parts of about `size` characters, at paragraph breaks where it can. */
export function splitForAi(text, size = 9000) {
  const parts = [];
  let current = '';
  for (const para of String(text || '').split(/\n+/)) {
    if (current && current.length + para.length + 1 > size) { parts.push(current); current = ''; }
    if (para.length > size) {
      for (let i = 0; i < para.length; i += size) parts.push(para.slice(i, i + size));
      continue;
    }
    current = current ? `${current}\n${para}` : para;
  }
  if (current.trim()) parts.push(current);
  return parts;
}

const tooLong = (e) => /too long|413|context|maximum/i.test(String(e?.message || e));

/**
 * Asks about a long document. Gemini, Claude and the app AI read it whole.
 * Groq, whose free tier takes small requests, reads it in parts, makes notes
 * on each, then answers from the notes. The app AI also takes parts when a
 * text is too long for it in one go.
 * whole(text) builds the one-go prompt; part(chunk, i, n) the notes prompt; combine(notes) the final prompt.
 */
/** One question from a tool to the pinned AI: when that is the app's free AI, the author is asked first, as everywhere else. */
export async function askPinnedTool(prompt, plan = pinnedPlan()) {
  if (plan.provider === 'shared') {
    const projectId = getStore('activeProject', '') || '';
    if (!freeAllowed(projectId) && (await askForFreeAi({ projectId })) !== 'yes') throw new Error(FREE_NOT_ASKED);
  }
  return askPinnedOnce(prompt, plan);
}

export async function askLong({ text, whole, part, combine, onProgress = () => {}, limit = 14000, steady = false }) {
  const order = providerOrder(settingsNow());
  if (!order.length) throw new Error(NO_AI);
  // One plan for the whole reading: every part is read by the same model, so the same
  // text is read the same way each time (steady.js), and a busy model is an error, not
  // a quiet change of model half-way through (developer review, 17 Dec 2026).
  const plan = pinnedPlan();
  const key = steady ? answerKey(`${plan.provider}|${plan.model}|${whole(text)}`, 'long') : null;
  if (key) {
    const kept = await keptAnswer(key);
    if (kept?.text) return kept.text;
  }
  const read = async (prompt) => (await askPinnedTool(prompt, plan)).text;
  if (readsWhole(plan.provider) || String(text).length <= limit) {
    try {
      const out = await read(whole(text));
      if (key) keepAnswer(key, out, { provider: plan.provider, model: plan.model });
      return out;
    } catch (e) { if (!tooLong(e)) throw e; }
  }
  const parts = splitForAi(text, 9000);
  const notes = [];
  for (let i = 0; i < parts.length; i += 1) {
    onProgress(i + 1, parts.length);
    notes.push(await read(part(parts[i], i + 1, parts.length)));
  }
  onProgress(parts.length, parts.length, true);
  const joined = notes.map((n, i) => `--- Part ${i + 1} ---\n${n}`).join('\n\n').slice(0, limit);
  const out = await read(combine(joined));
  if (key) keepAnswer(key, out, { provider: plan.provider, model: plan.model });
  return out;
}

const paperBlock = (p) =>
  `Title: ${p.title}\nAuthors: ${(p.authors || []).map((a) => `${a.given} ${a.family}`).join(', ')}\nJournal: ${p.journal || 'not stated'} (${p.year || 'year not stated'})\nAbstract: ${p.abstract || '(no abstract available)'}`;

export const summarizePaper = (paper) => ask(
  `You are a research assistant for a paediatric specialist. Summarise this paper for a busy clinician-researcher, using ONLY the information given. If something is not stated, write "not stated" — never invent numbers or findings.\n\n${paperBlock(paper)}\n\nUse exactly these headings, each 1-3 short lines:\n**Question** — what they asked\n**Design** — study type and setting\n**Population** — who was studied, how many\n**Key findings** — the results that matter, with numbers as given\n**Limitations** — stated or obvious from the abstract\n**Bottom line** — what this changes in practice or research`,
);

export const appraiseText = (text) => ask(appraisalPrompt(text));

export const evidenceTable = (papers) => ask(
  `Build a synthesis matrix from these papers. Use ONLY their abstracts; write "not stated" where the abstract is silent. Never invent data.\n\n${papers.map((p, i) => `--- Paper ${i + 1} ---\n${paperBlock(p)}`).join('\n\n')}\n\nFirst, a Markdown table with columns: Author/Year | Theory / framework | Methodology | Findings | Limitations.\n\nThen answer, briefly and only from these papers:\n**Common themes**\n**Where findings agree**\n**Where findings disagree**\n**Methodological differences that may explain the disagreement**\n**Neglected aspects**\n**Research gap** — stated as one evidence-backed sentence a thesis could defend`,
);

export const askLibrary = (papers, question) => ask(
  `Answer the question using ONLY the papers below — your sources. Cite every claim with (First author, Year) so the reader can verify it. If the papers do not answer the question, say exactly that and name what is missing. Never use outside knowledge and never invent findings.\n\nQuestion: ${question}\n\n${papers.map((p, i) => `--- Paper ${i + 1} ---\n${paperBlock(p)}`).join('\n\n')}`,
);

export const reviewOutline = (papers, topic, projectId) => ask(
  `Build an outline for a literature review on "${topic}" from the papers below — and ONLY these papers. First, under **Questions this review must answer**, list 5-7 sharp questions from different expert perspectives (clinician, methodologist, policymaker, parent/patient, sceptic). Then organise the outline by theme, not by author, so each section answers one or more of those questions. For each section: a heading, the 2-4 points it must make, and which papers support each point as (First author, Year). End with: the research gap these papers leave, and the 3 strongest papers to anchor the review. Do not invent references or findings.${instructionsNote(projectId)}\n\n${papers.map((p, i) => `--- Paper ${i + 1} ---\n${paperBlock(p)}`).join('\n\n')}`,
);

export const literatureReview = (papers, topic, styleName, projectId) => ask(
  `Draft a literature-review section on "${topic}" from the papers below — and ONLY these papers. Cite every claim in ${styleName} in-text style using the real authors and years given. Do not invent references, findings, or numbers; if the papers do not cover something, say so.\n\n${papers.map((p, i) => `--- Paper ${i + 1} ---\n${paperBlock(p)}`).join('\n\n')}\n\nStructure: opening paragraph framing the topic; thematic paragraphs synthesising (not one paragraph per paper); a paragraph on disagreements and gaps; closing paragraph on what remains unknown. Academic tone, 600-900 words. End with "References used:" listing the papers you cited, author–year only.${instructionsNote(projectId)}`,
);

/** One section of an outline-first review, drafted only from the papers chosen for it. */
export const reviewSection = ({ topic, type, heading, purpose, papers, styleName, projectId }) => ask(
  `You are drafting ONE section of a ${type.en.toLowerCase()} literature review on "${topic}". ${type.how}\n\nSection: "${heading}". Its job: ${purpose}\n\nUse ONLY the papers below. Cite every claim in ${styleName} in-text style with the real first author and year given, for example (Ahmed et al., 2021). Never invent a reference, finding or number; if these papers do not cover something the section needs, write [GAP: what is missing] instead. Synthesise across papers rather than one paragraph per paper. 200-400 words, academic tone.${type.language === 'Arabic' ? ' Write the section in clear Modern Standard Arabic, keeping authors\' names and years in Latin letters, as (Ahmed et al., 2021), so each citation can be checked. Write [GAP: …] in Arabic where the papers do not cover something.' : ''} Return only the section text, no heading.${instructionsNote(projectId)}\n\n${papers.map((p, i) => `--- Paper ${i + 1} ---\n${paperBlock(p)}`).join('\n\n')}`,
);

/** A faithful translation of one abstract, for reading only; numbers, units and names unchanged. */
export const translateAbstract = (text, target) => ask(
  `Translate this research abstract into ${target === 'Arabic' ? 'clear Modern Standard Arabic' : 'plain English'}. Translate faithfully: keep every number, unit, p-value, confidence interval, drug name and study name exactly as written; add nothing, leave nothing out, and do not summarise. Keep medical terms accurate${target === 'Arabic' ? ', with the English term in brackets the first time it appears where that helps' : ''}. Return only the translation.\n\n---\n${String(text).slice(0, 6000)}`,
);

/** Human voice: the text engine's voice lens over the whole text (textEngine.js). */
export const humanize = async (text, tone) => (await rewriteThrough(text, 'voice', { tone, call: (p) => ask(p) })).text;

export const paraphraseHelp = (passages) => ask(
  `These passages from a draft match source texts word-for-word. For each, give: (1) a genuine paraphrase in the writer's own structure — not synonym-swapping — keeping the meaning, and (2) a reminder of how to cite it. If a passage is a definition or standard phrasing that should stay quoted, say so instead.\n\n${passages.map((p, i) => `${i + 1}. "${p}"`).join('\n')}`,
);

export const searchStrategy = (topic) => ask(
  `You are a medical librarian building a literature search strategy. Topic: "${topic}".\n\nReturn EXACTLY these four lines, nothing else:\nPUBMED: <a PubMed query using MeSH terms where they exist, synonyms joined with OR inside parentheses, concepts joined with AND, and [tiab] tags where useful>\nSCHOLAR: <a Google Scholar / Semantic Scholar query: the strongest keywords and quoted phrases>\nKEYWORDS: <8-12 keywords and synonyms, comma-separated, including British and American spellings>\nWATCH: <one line: the landmark or most-cited paper a searcher should make sure not to miss, if you are confident it exists — otherwise write "check the most-cited results first">`,
);

export const contradictions = (papers) => ask(
  `Find where these papers genuinely disagree. Use ONLY their abstracts; never invent findings.\n\n${papers.map((p, i) => `--- Paper ${i + 1} ---\n${paperBlock(p)}`).join('\n\n')}\n\nFor each real disagreement: **The clash** — claim vs claim, each cited (First author, Year) with the numbers as given. **Why they may differ** — population, dose, design, setting, outcome definition. **What would settle it** — the study that resolves it. If the papers do not actually disagree, say so plainly and name the closest tension instead.`,
);

/**
 * OpenScholar's self-feedback loop: a second pass that checks every
 * claim and citation in a draft against the source papers and
 * returns a corrected draft. Unsupported claims are removed or
 * softened and marked [removed: unsupported] in a change list.
 */
export const verifyAgainstSources = (draft, papers) => ask(
  `You are a citation verifier. Below is a draft and the ONLY papers it may cite. Check every claim and every citation against the papers' abstracts.\n\nReturn exactly two parts:\n**Verified draft** — the draft corrected: unsupported claims removed or softened to what the abstracts support, wrong citations fixed, numbers exactly as in the abstracts. Keep the structure and tone.\n**Changes made** — a short bullet list of what you removed or fixed and why; write "None — every claim checked out" if clean.\n\n--- DRAFT ---\n${draft}\n\n--- PAPERS ---\n${papers.map((p, i) => `--- Paper ${i + 1} ---\n${paperBlock(p)}`).join('\n\n')}`,
);

export const deepReviewPlan = (topic) => ask(
  `You are planning a deep literature review on: "${topic}".\n\nReturn EXACTLY these lines, nothing else:\nSUBQ1: <sub-question 1, specific and searchable>\nSUBQ2: <sub-question 2>\nSUBQ3: <sub-question 3>\nSUBQ4: <sub-question 4>\nQUERY1: <PubMed query for sub-question 1>\nQUERY2: <PubMed query for sub-question 2>\nQUERY3: <PubMed query for sub-question 3>\nQUERY4: <PubMed query for sub-question 4>`,
);

/**
 * Two-host podcast script grounded in the selected papers (the Open
 * Notebook move). Speaker labels stay Latin so the TTS engine can
 * match voices even when the dialogue is Arabic.
 */
export const podcastScript = (papers, { language = 'English', minutes = 5, hostA = 'Sara', hostB = 'Omar', topic = '' } = {}) => ask(
  `Write a ${minutes}-minute podcast conversation between two hosts, ${hostA} and ${hostB}, about ${topic || 'the papers below'}. Language of the dialogue: ${language}${language === 'Arabic' ? ' (clear Modern Standard Arabic, warm and simple, medical terms explained)' : ''}.\n\nGround rules: every fact, number and claim must come from the papers below — invent nothing. Name the study or authors naturally when citing a finding ("the trial by Smith and colleagues found..."). Where papers disagree or evidence is weak, the hosts say so. Structure: hook opening, what the question is and why it matters, what the studies did, what they found, what it means in clinic, limitations, one-sentence takeaway, warm sign-off.\n\nFormat EXACTLY like this, one turn per line, no stage directions, no markdown:\n${hostA}: ...\n${hostB}: ...\n\nAim for about ${minutes * 140} words total. Short spoken sentences. Occasional natural reactions ("interesting", "wait, really?") but stay professional.\n\nPapers:\n${papers.map((p, i) => `--- Paper ${i + 1} ---\n${paperBlock(p)}`).join('\n\n')}`,
);

export const podcastScriptFromText = (text, { language = 'English', minutes = 5, hostA = 'Sara', hostB = 'Omar' } = {}) => ask(
  `Turn the text below into a ${minutes}-minute podcast conversation between two hosts, ${hostA} and ${hostB}. Language of the dialogue: ${language}. Every fact must come from the text — invent nothing, add no numbers that are not there. Format EXACTLY one turn per line, no stage directions, no markdown:\n${hostA}: ...\n${hostB}: ...\n\nAim for about ${minutes * 140} words. Short spoken sentences, warm and clear.\n\n--- TEXT ---\n${text.slice(0, 24000)}`,
);

/** Draft one proposal section, grounded in the researcher's papers. */
export const proposalSection = ({ sectionName, hint, words, proposalTitle, pico, existing, papers, language = 'English' }) => ask(
  `Draft the "${sectionName}" section of a research proposal titled "${proposalTitle}". Purpose of this section: ${hint}. Target about ${words} words. Language: ${language}.\n\n${pico?.population ? `Question elements — Population: ${pico.population}; Intervention/Exposure: ${pico.intervention || '—'}; Comparator: ${pico.comparator || '—'}; Outcome: ${pico.outcome || '—'}.\n` : ''}${existing ? `The researcher's own notes for this section (keep every fact in them, build around them):\n${existing}\n` : ''}${papers?.length ? `Ground every factual claim in these papers and cite (First author, Year); invent no numbers, no references:\n${papers.map((p, i) => `--- Paper ${i + 1} ---\n${paperBlock(p)}`).join('\n\n')}` : 'No papers supplied: invent no reference and no statistic, and write only what the notes hold.'}\n\nWrite only the section text, ready to paste. Rules: cite one or two papers for one claim, the ones whose abstract states it, never a string of papers. Only these papers were read, so never write that no study exists or has been published: say what these papers do not cover. Never write a blank or a placeholder in brackets: where a decision belongs to the researcher (site, dates, exact tool) and the notes do not give it, leave it out of the text, and after the text write one last line "MISSING:" with what to add, separated by semicolons.${instructionsNote()}`,
);

/** ResearchPal's refiner + FINER, in one pass. */
export const refineQuestion = (rawQuestion, pico) => ask(
  `Refine this research question like a demanding supervisor.\n\nDraft question: "${rawQuestion}"\n${pico?.population ? `Question elements so far — P: ${pico.population}; I/E: ${pico.intervention || '?'}; C: ${pico.comparator || '?'}; O: ${pico.outcome || '?'}` : ''}\n\nReturn:\n**Refined question** — one precise, answerable sentence.\n**Question framework** — choose PICO for interventions, PECO for exposures, PIRD for diagnostic accuracy, population/outcome/time for descriptive questions, and an appropriate qualitative framework such as PICo; sharpen the relevant elements, flag anything vague, and do not force a comparator.\n**FINER check** — Feasible, Interesting, Novel, Ethical, Relevant: one honest line each, with the weakest point named.\n**Objectives** — 3-5 specific objectives that exactly answer the question, each measurable.\n**Watch out** — the two design traps most likely to sink this study.`,
);

/** SysRevAI's peer-reviewer assessment, for any proposal. */
export const critiqueProposal = (text, templateName) => ask(
  `You are a demanding peer reviewer assessing a ${templateName}. Read the proposal below and return:\n\n**Overall verdict** — fundable as-is / fundable after major revision / not yet fundable, one sentence why.\n**Section scores** — each major section present: name, score /10, the single most important fix.\n**Missing or weak** — what a reviewer would reject it for: unclear question, unmeasurable outcome, unjustified sample size, bias risks, ethics gaps, infeasible timeline or budget.\n**Strengths to keep** — what already works.\n**Fix order** — the five changes that raise the score most, in order.\n\nJudge only what is written; do not invent content the proposal does not contain.\n\n--- PROPOSAL ---\n${text.slice(0, 30000)}`,
);

/** Enhance an existing proposal: stronger, same facts. */
export const enhanceProposal = (text, language = 'English') => ask(
  `Rewrite and strengthen the research proposal below in ${language}. Rules: keep every fact, number, site, and decision exactly as given — invent nothing; where something essential is missing, insert [DECIDE: ...] instead of guessing. Sharpen the research question, make objectives measurable, tighten methodology (design named, population defined, outcomes operationalised, analysis matched to objectives), and cut repetition. Keep the original section order and headings. Return only the improved proposal.\n\n--- PROPOSAL ---\n${text.slice(0, 30000)}`,
);

/** Methodology advisor: design choice with honest trade-offs. */
export const methodologyAdvice = (question, constraints) => ask(
  `Advise on study design for this research question: "${question}"\n${constraints ? `Constraints: ${constraints}\n` : ''}\nReturn:\n**Recommended design** — name it and say why it fits the question.\n**Alternatives** — two other defensible designs with their trade-offs.\n**Population & sampling** — who exactly, how sampled, what to avoid.\n**Variables** — primary outcome operationalised; key exposures and confounders to measure.\n**Analysis sketch** — tests/models matched to the outcome type; how missing data and confounding are handled.\n**Bias watch** — the three biases most likely here and the design feature that counters each.`,
);

/** Gap finder from the researcher's own library. */
export const gapFinder = (topic, papers) => ask(
  `From the papers below on "${topic}", find the research gaps a new study could fill. Use ONLY these papers; cite (First author, Year) for every claim about what is known.\n\nReturn 3-5 candidate gaps, each as:\n**Gap** — one sentence.\n**Evidence it is a gap** — what the papers show and where they stop.\n**Researchable questions** — 2-3 numbered questions a new study could answer, each followed by: design; population and setting; primary outcome.\n**Feasibility** — honest note for a single researcher in Egypt/Sudan.\nIf the papers are too few to show a gap, say so instead of inventing one.\n\n${papers.map((p, i) => `--- Paper ${i + 1} ---\n${paperBlock(p)}`).join('\n\n')}`,
);

/** AI analysis plan grounded in the dataset's actual shape. */
export const analysisPlan = ({ datasetName, fieldsSummary, planSteps, proposalTitle }) => ask(
  `Write a statistical analysis plan for the dataset "${datasetName}"${proposalTitle ? ` from the proposal "${proposalTitle}"` : ''}.\n\nVariables:\n${fieldsSummary}\n\nA rule-based draft plan:\n${planSteps.map((s, i) => `${i + 1}. ${s.step}: ${s.detail}`).join('\n')}\n\nImprove and complete it as a methods-section-ready plan: primary analysis first (one, pre-specified), secondary analyses, assumption checks and fallbacks, handling of missing data and outliers, multiplicity, subgroup/sensitivity analyses, and exactly what will be reported (effect sizes, 95% CIs). Flag analyses the sample size cannot support; distinguish prediction sample-size planning from precision for an adjusted association. Do not select confounders by p-values, impute unknown outcomes as survival, or remove true extremes. Report effect estimates and intervals irrespective of significance. Do not invent variables that are not listed.`,
);

/** Plain-language interpretation of a statistical result. */
export const interpretResult = (resultText, context) => ask(
  `Interpret this statistical result for a clinician-researcher${context ? ` studying ${context}` : ''}. Two short paragraphs: what it means in plain language (effect size first, then uncertainty, then p), and what it does NOT prove plus the one follow-up analysis you would run. Use association language unless a defensible causal estimand and design are established; an odds ratio is not a risk ratio. Do not omit estimates for non-significant tests. No invented numbers.\n\n${resultText}`,
);

/** Polish English: the text engine's language lens over the whole manuscript, not its first 30,000 characters (textEngine.js). */
export const editManuscript = async (text) => (await rewriteThrough(text, 'language', { call: (p) => ask(p) })).text;
/** Journal style: the writing model's lens (writingModel.js) over the whole text, through the same engine. Returns { text, kept, pieces }. */
export const journalStyle = (text) => rewriteThrough(text, 'journal', { call: (p) => ask(p) });

/**
 * An editor's review of the whole manuscript, not of its first pages.
 * A manuscript longer than one request carries is read in parts, and the
 * report is built from notes on every part, so no verdict rests on a
 * truncated read (round 21, build 1.0.90: the review was handed the first
 * 30,000 characters, called the Methods chapter missing and returned
 * "Major restructuring" on that partial read).
 * Returns { text, coverage }: coverage says in numbers what was read.
 */
export async function editorReview(text, { onProgress = () => {}, language = 'English' } = {}) {
  const full = String(text || '');
  let parts = 1;
  const out = await askLong({
    text: full,
    whole: (t) => wholePrompt(t, language),
    part: (chunk, i, n) => { parts = n; return partPrompt(chunk, i, n, language); },
    combine: (notes) => notesPrompt(notes, coverageOf(full, { parts }), language),
    onProgress: (i, n, last) => { parts = n; onProgress(i, n, last); },
    limit: ONE_GO_LIMIT,
  });
  return { text: String(out || '').trim(), coverage: coverageOf(full, { parts }) };
}

export const abstractAndTitles = (text) => ask(
  `From this manuscript, produce:\n**Structured abstract** (Background, Methods, Results with the actual numbers, Conclusions) — 250 words maximum, only facts present in the text.\n**Three title options** — precise, searchable, no abbreviations.\n**Keywords** — 5 MeSH terms.\n**One-sentence summary** for a cover letter.\n\n--- MANUSCRIPT ---\n${text.slice(0, 30000)}`,
);

export const coverLetter = ({ title, journal, summary, authorName }) => ask(
  `Write a submission cover letter for the manuscript "${title}" to ${journal}. Author: ${authorName || 'the corresponding author'}. Summary: ${summary || '(see title)'}. Professional, one page: what the study did, why it matters, why this journal, declarations (not under consideration elsewhere, all authors approved, conflicts/funding as placeholders [STATE: ...] where unknown). Return only the letter.`,
);

export const waiverLetter = ({ title, journal, country }) => ask(
  `Write a polite APC fee-waiver request letter for the manuscript "${title}" submitted to ${journal}. The author is based in ${country || 'Egypt'}, research unfunded, no institutional APC support. Ask for a full waiver or maximum discount, offer to provide documentation, thank the editors. Professional and brief. Return only the letter with [Name, affiliation, manuscript ID] placeholders.`,
);

export const reviewerResponse = (comments, changes) => ask(
  `Draft a point-by-point response to reviewers. For each comment: thank the reviewer, state the change made (or respectful rebuttal with reasoning), and give the location placeholder [page/line]. Never invent results or analyses not mentioned in the changes.\n\n--- REVIEWER COMMENTS ---\n${comments.slice(0, 12000)}\n\n--- CHANGES WE MADE ---\n${changes.slice(0, 6000)}`,
);

export const checklistReview = (text, design) => ask(
  `Check this manuscript against the ${design} reporting guideline. List each key item as ✓ reported / ✗ missing / unclear, quoting the supporting words where present. End with the five most important gaps to fix before submission.\n\n--- MANUSCRIPT ---\n${text.slice(0, 30000)}`,
);

export const highlightsAndDisclosure = (text) => ask(
  `From this manuscript produce:\n**Highlights** — 3–5 bullet points, each under 85 characters, the findings a busy editor must not miss.\n**Graphical abstract brief** — describe the single visual (population → intervention → outcome with numbers) a designer should draw.\n**AI-use disclosure** — a standard declaration sentence for AI assistance in language editing, with [tool name] placeholder, following ICMJE/COPE guidance.\n**Social post** — one plain-language post announcing the paper, no hype beyond the data.\n\n--- MANUSCRIPT ---\n${text.slice(0, 30000)}`,
);

export const guidelinesCheck = (guidelines, manuscript) => ask(
  `Check this manuscript against the journal's author guidelines below. For each requirement: ✓ met / ✗ not met / unclear, with the manuscript evidence or the exact fix. End with a submission package checklist (files, declarations, forms) derived from the guidelines.\n\n--- AUTHOR GUIDELINES ---\n${guidelines.slice(0, 12000)}\n\n--- MANUSCRIPT ---\n${manuscript.slice(0, 24000)}`,
);

/** Clinical Q&A grounded in fetched papers (OpenEvidence-style). */
export const clinicalAnswer = (question, papers) => ask(
  `A clinician asks: "${question}"\n\nAnswer ONLY from the papers below. Structure:\n**Bottom line** — one or two sentences a busy doctor can act on.\n**Evidence** — what the papers show, every claim cited (First author, Year), with numbers where given.\n**Strength** — strong / moderate / weak, and why (design, consistency, size).\n**Cautions** — who this may not apply to; what the papers do not answer.\nIf the papers do not answer the question, say so plainly. Never invent a dose, number, or guideline.\n\n${papers.map((p, i) => `--- Paper ${i + 1} ---\n${paperBlock(p)}`).join('\n\n')}`,
);

/** CARE case-report manuscript from guided form fields. */
export const caseReportDraft = (fields) => ask(
  `Draft a publishable case report following the CARE guideline, from these facts only. Sections: Title (with "case report"), Abstract, Introduction (why this case matters), Case presentation (timeline), Diagnostic assessment, Therapeutic intervention, Follow-up and outcomes, Discussion (lessons, comparison with literature — mark [cite] where references are needed, never invent them), Patient perspective placeholder, Informed consent statement placeholder. Keep every fact exactly; mark missing information as [ADD: ...].\n\n${Object.entries(fields).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('\n')}`,
);

/** Structured extraction pre-fill from an abstract/full text. */
export const extractStudy = (text, fields, known = {}) => ask(
  `Extract these fields from the study text below: ${fields.join(', ')}.\nReturn one line per field as "Field: value". Write "Not reported" when absent — never guess a number.${
  Object.keys(known).length
    ? `\n\nThese values were already found in the text by rule. Copy them exactly as given and do not change a digit:\n${Object.entries(known).map(([k, v]) => `${k}: ${v.value}`).join('\n')}`
    : ''}\n\n--- STUDY TEXT ---\n${text.slice(0, 20000)}`,
);

/** Chat with an uploaded PDF, grounded in its text. */
export const askPdf = (question, pdfText) => ask(
  `Answer the question using ONLY this document. Quote the supporting sentence for each claim. If the document does not contain the answer, say so.\n\nQuestion: ${question}\n\n--- DOCUMENT ---\n${pdfText.slice(0, 60000)}`,
);

/** Style profile from the user's own writing samples. */
export const styleProfile = (samples) => ask(
  `Analyse this author's own writing and produce a compact style profile an editor can follow: sentence rhythm, vocabulary level, tone, paragraph habits, typical transitions, quirks to preserve. End with five concrete editing rules for making new text sound like this author. Do not rewrite anything.\n\n--- AUTHOR'S OWN WRITING ---\n${samples.slice(0, 20000)}`,
);

/** Edit toward the author's style profile (tracked-change style list). */
export const editToStyle = (text, profile) => ask(
  `Edit the text below so it sounds like the author described in the style profile, keeping every fact and citation exact. Return:\n**Edited text** — the full edited version.\n**Changes** — short bullet list of what you changed and why, so the author can accept or reject each.\n\n--- STYLE PROFILE ---\n${profile.slice(0, 4000)}\n\n--- TEXT ---\n${text.slice(0, 20000)}`,
);

/** Research council (ASCollab-inspired): diverse personas propose,
 *  critique each other, then a synthesis ranks. Grounded in papers. */
export const councilPropose = (persona, topic, papers) => ask(
  `You are ${persona.name}, ${persona.role}. Your research behaviour: ${persona.behaviour}\n`
  + `Topic: "${topic}"\n\nPropose ONE research hypothesis worth testing, from your distinct angle. `
  + 'Structure: **Hypothesis** (one sentence) · **Why it matters** · **How to test it** '
  + '(design, population, outcome — feasible for a doctor in Egypt/Sudan) · **What would prove it wrong**. '
  + 'Ground every factual claim in the papers below, cited (First author, Year); '
  + 'where papers are silent, say "no direct evidence yet". Never invent a reference or number.\n\n'
  + (papers.length
    ? papers.map((p, i) => `--- Paper ${i + 1} ---\n${paperBlock(p)}`).join('\n\n')
    : '(No papers supplied — propose from the topic and mark evidence as absent.)'),
);

export const councilCritique = (persona, proposals) => ask(
  `You are ${persona.name}, ${persona.role}. Peer-review these competing hypotheses `
  + 'as a tough but fair reviewer. For each: one strength, one serious weakness '
  + '(bias, feasibility, ethics, or already answered), and a score /10 for novelty '
  + 'and /10 for testability. Do not favour your own style of idea.\n\n'
  + proposals.map((p, i) => `--- Hypothesis ${i + 1} (${p.persona}) ---\n${p.text}`).join('\n\n'),
);

export const councilSynthesize = (topic, proposals, critiques) => ask(
  `Topic: "${topic}"\n\nA research council proposed hypotheses and critiqued each other. `
  + 'Synthesise: rank the hypotheses by novelty × testability × local importance, '
  + 'name the winner and the strongest objection to it, suggest one combined or '
  + 'refined hypothesis that answers the critiques, and end with the single next '
  + 'step the human researcher should take this week. Hypotheses are proposals, '
  + 'not findings — say so.\n\n'
  + proposals.map((p, i) => `--- Hypothesis ${i + 1} (${p.persona}) ---\n${p.text}`).join('\n\n')
  + '\n\n--- CRITIQUES ---\n' + critiques.join('\n\n'),
);

/** Journal club slide outline from a paper + appraisal. */
export const journalClubOutline = (paper, appraisal) => ask(
  'Build a journal club presentation outline from this paper'
  + (appraisal ? ' and the presenter\'s appraisal' : '')
  + '. Slides: Title · Why this paper · Question (PICO) · Methods · '
  + 'Results (numbers exactly as given) · Critical appraisal · '
  + 'Discussion questions (4) · Take-home. One line per slide as '
  + '"Slide title | bullet | bullet". Never invent a number.\n\n'
  + paperBlock(paper) + (appraisal ? `\n\n--- APPRAISAL ---\n${appraisal.slice(0, 6000)}` : ''),
);

/** Conference abstract within a word limit from own results. */
export const conferenceAbstract = (text, wordLimit) => ask(
  `Rewrite these study results as a conference abstract of at most ${wordLimit} words: `
  + 'Background · Methods · Results · Conclusions. Keep every number exact; '
  + 'add nothing not present.\n\n' + text.slice(0, 12000),
);

/**
 * Consensus-style answer: one verdict per paper, then a written answer.
 * parseConsensus() in answers.js reads the reply.
 */
export const consensusAnswer = (question, papers, language = 'English') => ask(
  `A researcher asks: "${question}"\n\nRead ONLY the papers below. Never use outside knowledge, never invent a paper, number or finding.\n\nFirst line: "TYPE: YESNO" if the question can be answered yes or no, otherwise "TYPE: OPEN".\nThen one line per paper, in order, exactly like:\nP1: YES | the paper's own finding on this question in under 20 words, with its numbers\nUse YES, POSSIBLY, MIXED, NO, or UNCLEAR (paper does not address the question). For an OPEN question use N/A and still give the finding.\n\nThen a line "SUMMARY:" and, in ${language}:\n**Answer** — two or three sentences that a busy reader can trust, saying how strong the agreement is.\n**What the strongest studies show** — the systematic reviews, guidelines and trials first, each claim cited (First author, Year).\n**Where they disagree or fall short** — populations, designs, small samples.\n**Certainty** — high / moderate / low / very low, and why.\n\n${papers.map((p, i) => `--- P${i + 1} (${p.kindLabel || 'study'}) ---\n${paperBlock(p)}`).join('\n\n')}`,
);

/**
 * Clinical answer, point-of-care style: guidelines and reviews lead,
 * no dose or number unless a paper states it.
 */
export const clinicalEvidenceAnswer = (question, papers, language = 'English') => ask(
  `A clinician asks: "${question}"\n\nAnswer ONLY from the papers below, in ${language}. Put guidelines, systematic reviews and trials ahead of smaller studies. Never invent a dose, threshold, number or guideline; if a dose is not in the papers, say "dose not stated in these papers, check your national formulary".\n\nFirst line: "TYPE: YESNO" or "TYPE: OPEN".\nThen one line per paper, in order: "P1: YES | finding in under 20 words" (YES, POSSIBLY, MIXED, NO, UNCLEAR, or N/A for an open question).\n\nThen a line "SUMMARY:" and:\n**Bottom line** — one or two sentences to act on.\n**What to do** — short practical points, each cited (First author, Year).\n**Evidence** — the strongest sources first, with numbers as given.\n**Strength** — strong / moderate / weak, and why.\n**Cautions** — who this may not apply to (age, setting, comorbidity), and what the papers do not answer.\n\n${papers.map((p, i) => `--- P${i + 1} (${p.kindLabel || 'study'}) ---\n${paperBlock(p)}`).join('\n\n')}`,
);

/**
 * Quick clinical answer: the same rules as the full one, read from the five strongest
 * papers, with a short reply for the bedside. parseConsensus() reads it the same way.
 */
export const clinicalQuickAnswer = (question, papers, language = 'English') => ask(
  `A clinician asks: "${question}"\n\nAnswer ONLY from the papers below, in ${language}, briefly. Never invent a dose, threshold, number or guideline; if a dose is not in the papers, say "dose not stated in these papers, check your national formulary".\n\nFirst line: "TYPE: YESNO" or "TYPE: OPEN".\nThen one line per paper, in order: "P1: YES | finding in under 15 words" (YES, POSSIBLY, MIXED, NO, UNCLEAR, or N/A for an open question).\n\nThen a line "SUMMARY:" and, in under 90 words:\n**Bottom line**: one or two sentences, cited (First author, Year).\n**Strength**: strong / moderate / weak, in a few words.\n**Check before you act**: one line on who this may not apply to.\n\n${papers.map((p, i) => `--- P${i + 1} (${p.kindLabel || 'study'}) ---\n${paperBlock(p)}`).join('\n\n')}`,
);

/** Turn a question in any language into a short English search query. */
export const questionToQuery = (question) => ask(
  `Turn this question into one short English literature-search query (5 to 10 words, medical terms, no quotes, no explanation). Return only the query.\n\nQuestion: ${question}`,
);
