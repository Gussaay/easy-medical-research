import { assistantAccess } from './serviceAccessPolicy.js';
import { companionAccess } from './companionAccess.js';
import { aiInputIssue } from './aiPrivacy.js';
// The AI behind sign-in, so no key ever ships inside the app or the APK.
//
// aiShared  The app's own Groq and Gemini keys, for everyone signed in, up to
//           a daily allowance (config/ai, see aiCore.js). Researchers who add
//           their own key in Settings call Google or Groq straight from their
//           device instead, and do not touch this allowance.
// aiKeysAdmin  Admin > AI keys: the shared key pool. Any number of free Gemini
//           and Groq keys that aiShared uses before the two built-in keys
//           (keyPool.js). Managers see it; the super user changes it.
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
import { createHash } from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import Anthropic from '@anthropic-ai/sdk';
import { CLAUDE_MAX_PROMPT_CHARS, aiConfig, isManager, isOwner, isPaidPlan, isStaff, mayUseAi, quotaCheck, sharedOrder, today } from './aiCore.js';
import {
  BUILTIN_ID, FREE_DAILY_REQUESTS, PROVIDERS, cleanEntry, cleanKey, geminiDaily, geminiQuotaId, groqHeaders, isBuiltin,
  groupTopUsers, keepTier, keyDay, keyHealth, keyOrder, keyProblem, keyState, lastKeyDays, maskKey, poolProblem, poolSummary, projectGroups, remainingToday,
  restAfter, skipReason, soonestRetry, tierFrom, topUsers,
} from './keyPool.js';
import { runThrough } from './gateway.js';
import { writingRoute } from './writingRoutes.js';
import { deleteMyAccount } from './deleteAccount.js';
import { LinkError, makeReviewThrottle, reviewLinkService } from './reviewLinks.js';

initializeApp();
const db = getFirestore();

const GROQ_API_KEY = defineSecret('GROQ_API_KEY');
const GEMINI_API_KEY = defineSecret('GEMINI_API_KEY');
const ANTHROPIC_API_KEY = defineSecret('ANTHROPIC_API_KEY');
// The app's paid Gemini key, for managers only (owner, 2026-12-15). "not-set" until there is one.
const GEMINI_PAID_API_KEY = defineSecret('GEMINI_PAID_API_KEY');

// Same question, same answer: temperature 0 and one fixed seed, as in the app (src/lib/steady.js).
const AI_SEED = 20261217;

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

// A provider's refusal, with what the key pool needs to know about it.
class ProviderError extends Error {
  constructor(message, info = {}) { super(message); this.info = info; }
}

// Both take the key itself, so the same code serves a pool key or the
// built-in one. They return { text, model, tokens, limits? }.
async function askGroq(prompt, key, start = Date.now(), prefer = '') {
  if (!key) throw new Error('No Groq key is set.');
  let last = null;
  for (const model of withPreferred(GROQ_MODELS, prefer)) {
    let res;
    try {
      res = await post('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({ model, temperature: 0, seed: AI_SEED, messages: [{ role: 'user', content: prompt }] }),
      }, start);
    } catch (e) { last = new Error(`Groq ${model}: ${e.message}`); if (timeLeft(start) < 5000) break; continue; }
    const limits = groqHeaders((h) => res.headers.get(h));
    if (res.status === 413) throw new TooLong('Too long for Groq.');
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      // 401 and 403 are the key itself; a 400 is only the key when Groq says so.
      const rejected = res.status === 401 || res.status === 403 || (res.status === 400 && /invalid[ _]?api[ _]?key/i.test(body));
      if (rejected) throw new ProviderError(`Groq ${model}: ${res.status}`, { status: res.status, rejected: true, limits, body });
      const info = { status: res.status, daily: limits.providerLeft === 0, retryAfter: res.headers.get('retry-after'), limits, body, network: res.status >= 500 };
      last = new ProviderError(`Groq ${model}: ${res.status}`, info);
      continue;
    }
    const data = await res.json();
    const text = String(data?.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    if (text) return { text, model, tokens: Number(data?.usage?.total_tokens) || 0, limits };
    last = new Error(`Groq ${model}: empty answer`);
  }
  throw last || new Error('Groq did not answer.');
}

async function askGemini(prompt, key, start = Date.now(), prefer = '') {
  if (!key) throw new Error('No Gemini key is set.');
  let last = null;
  for (const model of withPreferred(GEMINI_MODELS, prefer)) {
    let res;
    try {
      res = await post(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0, seed: AI_SEED } }),
      }, start);
    } catch (e) { last = new Error(`Gemini ${model}: ${e.message}`); if (timeLeft(start) < 5000) break; continue; }
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      const quotaId = geminiQuotaId(body);
      // 401 and 403 are the key itself (wrong, expired or switched off); a 400 is
      // only the key when Google names the key in its answer.
      if (res.status === 401 || res.status === 403 || (res.status === 400 && /API_KEY_INVALID|API key not valid|API key expired/i.test(body))) {
        throw new ProviderError(`Gemini ${model}: ${res.status}`, { status: res.status, rejected: true, body, quotaId });
      }
      last = new ProviderError(`Gemini ${model}: ${res.status}`, { status: res.status, daily: res.status === 429 && geminiDaily(body), retryAfter: res.headers.get('retry-after'), body, quotaId, network: res.status >= 500 });
      continue;
    }
    const data = await res.json();
    const text = (data?.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('').trim();
    if (text) return { text, model, tokens: Number(data?.usageMetadata?.totalTokenCount) || 0 };
    last = new Error(`Gemini ${model}: empty answer`);
  }
  throw last || new Error('Gemini did not answer.');
}

// A model the caller asks for is tried first inside its own provider's line-up, and the
// rest of the line-up stays exactly as it was: the pool's order is the availability
// order, and a preference is not allowed to reorder it. A name this provider does not
// serve is ignored rather than sent to an endpoint that cannot answer it.
const withPreferred = (models, prefer = '') => {
  const want = String(prefer || '').trim();
  if (!want || !models.includes(want)) return models;
  return [want, ...models.filter((m) => m !== want)];
};
const ask = (provider, prompt, key, start, prefer = '') => (provider === 'groq' ? askGroq(prompt, key, start, prefer) : askGemini(prompt, key, start, prefer));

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
  if (!assistantAccess(profile).allowed) throw new HttpsError('permission-denied', 'Start the three-day trial or activate a subscription to use the AI research assistant.');
  return { uid, profile, cfg: aiConfig(cfg.exists ? cfg.data() : {}) };
}

function promptOf(request, max) {
  const issue = aiInputIssue(request.data, max);
  if (issue) throw new HttpsError(issue.code, issue.message);
  return request.data.prompt;
}

/** Counts one shared request, or refuses when today's allowance is used up. */
async function take(uid, staff, cfg, paid = false) {
  const day = today();
  const dayRef = db.doc(`aiUsage/${day}`);
  const mineRef = db.doc(`aiUsage/${day}/users/${uid}`);
  return db.runTransaction(async (t) => {
    const [d, m] = await Promise.all([t.get(dayRef), t.get(mineRef)]);
    const all = Number(d.data()?.count) || 0;
    const mine = Number(m.data()?.count) || 0;
    const check = quotaCheck({ mine, all, staff, paid, cfg });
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


// ---------- The shared key pool (keyPool.js, Admin > AI keys) ----------
// aiKeys/{id}: { provider, label, key, on, dailyLimit, restUntil, rejected, lastError, ... }
//   The two built-in keys (the secrets above) have rows builtin-gemini and
//   builtin-groq with no key in them, so the owner can switch them off or set
//   their limit too. The rules close aiKeys and aiKeyUsage to every app user.
// aiKeyUsage/{provider day}/keys/{id}: { requests, tokens, errors, providerLimit,
//   providerLeft, users: { uid: { r, t } } }

const POOL_CACHE_MS = 30000;
let poolCache = { at: 0, day: '', keys: [], usage: {} };

const builtinKey = (provider) => {
  const k = clean((provider === 'groq' ? GROQ_API_KEY : GEMINI_API_KEY).value());
  return k && k !== 'not-set' ? k : '';
};

async function loadPool(force = false) {
  const day = keyDay();
  if (!force && poolCache.day === day && Date.now() - poolCache.at < POOL_CACHE_MS) return poolCache;
  const [keys, usage] = await Promise.all([
    db.collection('aiKeys').get(),
    db.collection(`aiKeyUsage/${day}/keys`).get(),
  ]);
  poolCache = {
    at: Date.now(),
    day,
    keys: keys.docs.map((d) => ({ id: d.id, ...cleanEntry(d.data()), key: cleanKey(d.data().key) })),
    usage: Object.fromEntries(usage.docs.map((d) => [d.id, d.data()])),
  };
  return poolCache;
}

/**
 * A short, one-way fingerprint of a key: enough to tell two keys apart when both
 * masks look alike, and never enough to use one. The value itself is never sent
 * back to any browser (18 Dec 2026).
 */
const fingerprintOf = (key) => {
  const k = cleanKey(key);
  if (!k) return '';
  return createHash('sha256').update(k).digest('hex').slice(0, 8).toUpperCase();
};

/** The built-in key's own row, or the default when the owner never changed it. */
const builtinEntry = (pool, provider) => pool.keys.find((k) => k.id === BUILTIN_ID[provider]) || { id: BUILTIN_ID[provider], ...cleanEntry({ provider }) };

/**
 * The pool as the request should see it: keys grouped by provider project, so a
 * project that has run out takes all its keys with it and an owner-set daily
 * limit counts the project's requests rather than one key's (18 Dec 2026).
 */
function poolView(pool) {
  const groups = projectGroups(pool.keys, pool.usage);
  const keys = pool.keys.map(groups.effective);
  const usage = Object.fromEntries(pool.keys.map((k) => [k.id, groups.effectiveUsage(k, pool.usage[k.id])]));
  return { keys, usage, groups };
}

/** The keys to try for one provider, with the key text itself, in order. */
function keysToTry(pool, provider, view = poolView(pool)) {
  const b = builtinEntry(pool, provider);
  const ids = keyOrder(provider, view.keys, view.usage, Date.now(), { on: keyState({ ...b, rejected: false }) === 'ready', has: Boolean(builtinKey(provider)) });
  return ids.map((id) => ({ id, key: isBuiltin(id) ? builtinKey(provider) : pool.keys.find((k) => k.id === id)?.key })).filter((x) => x.key);
}

/** The provider's own words for a refusal, in one line, for the screen. */
function providerWords(e) {
  const body = String(e?.info?.body || '').replace(/\s+/g, ' ').trim();
  if (body) {
    const m = /"(?:message|error)"\s*:\s*"([^"]+)"/.exec(body) || /"message"\s*:\s*"([^"]+)"/.exec(body);
    if (m) return m[1].slice(0, 200);
    return body.slice(0, 200);
  }
  return String(e?.message || e).slice(0, 200);
}

/** Which kind of refusal this was, for the pop-up: ok, rejected, quota, network, model, toolong, other. */
function refusalKind(e) {
  if (!e) return 'other';
  if (e instanceof TooLong) return 'toolong';
  const info = e.info || {};
  if (info.rejected) return 'rejected';
  if (info.status === 429) return 'quota';
  if (info.network || info.status >= 500) return 'network';
  if (info.status === 400 || info.status === 404) return 'model';
  return 'other';
}

/**
 * Reserve one request against a key before it is made.
 *
 * The owner's own daily limit was checked against a snapshot up to 30 seconds old and
 * counted only after the answer came back, so every request already in flight passed a
 * gate that read 99 of 100 and the counter landed past its own limit - the Groq key
 * reading 112 of 100 (owner, 19 Dec 2026). The provider's day is not the problem here:
 * keyDay() and nextDailyReset() are both Los Angeles, so the counter and its reset agree.
 * Reserving makes the cap count what is in flight, which is what it is meant to count.
 */
async function reserveKeyUse(id) {
  const u = poolCache.usage[id] || (poolCache.usage[id] = {});
  u.requests = (Number(u.requests) || 0) + 1;
  try {
    await db.doc(`aiKeyUsage/${keyDay()}/keys/${id}`).set({ requests: FieldValue.increment(1) }, { merge: true });
    return true;
  } catch (e) {
    logger.warn('key reservation not counted', { id, error: String(e.message || e) });
    return false;
  }
}

/** Give a reservation back when the request it was made for did not happen. */
async function releaseKeyUse(id) {
  const u = poolCache.usage[id];
  if (u && Number(u.requests) > 0) u.requests = Number(u.requests) - 1;
  try {
    await db.doc(`aiKeyUsage/${keyDay()}/keys/${id}`).set({ requests: FieldValue.increment(-1) }, { merge: true });
  } catch (e) {
    logger.warn('key reservation not released', { id, error: String(e.message || e) });
  }
}

/** Counts one answer on a key: requests, tokens, the person, and Groq's own figures. */
async function noteKeyUse(id, uid, out = {}, { reserved = false } = {}) {
  const day = keyDay();
  const patch = {
    // A reserved request was counted before it was made, so it is not counted again
    // here; an unreserved one (the Test button) is counted on the answer.
    ...(reserved ? {} : { requests: FieldValue.increment(1) }),
    tokens: FieldValue.increment(out.tokens || 0),
    lastAt: FieldValue.serverTimestamp(),
    users: { [uid]: { r: FieldValue.increment(1), t: FieldValue.increment(out.tokens || 0) } },
  };
  if (out.limits?.providerLimit != null) patch.providerLimit = out.limits.providerLimit;
  if (out.limits?.providerLeft != null) patch.providerLeft = out.limits.providerLeft;
  const u = poolCache.usage[id] || (poolCache.usage[id] = {});
  u.requests = (Number(u.requests) || 0) + 1;
  if (patch.providerLeft != null) u.providerLeft = patch.providerLeft;
  if (patch.providerLimit != null) u.providerLimit = patch.providerLimit;
  try { await db.doc(`aiKeyUsage/${day}/keys/${id}`).set(patch, { merge: true }); } catch (e) { logger.warn('key use not counted', { id, error: String(e.message || e) }); }
  // The key answered, so it is working again: every stop it was under is cleared
  // here, which is what makes a working key stop being skipped (18 Dec 2026).
  const k = poolCache.keys.find((x) => x.id === id);
  const keyPatch = { lastUsedAt: Date.now(), lastOkAt: Date.now(), lastModel: out.model || '', lastError: '', fails: 0, rests: 0, restUntil: 0, exhaustedUntil: 0, rejected: false, rejectedUntil: 0 };
  const tier = tierFrom({ provider: k?.provider || out.provider, usage: u, limits: out.limits, now: Date.now() });
  if (tier) keyPatch.tier = keepTier(k?.tier, tier);
  if (k) Object.assign(k, keyPatch);
  try { await db.doc(`aiKeys/${id}`).set(keyPatch, { merge: true }); } catch (e) { logger.warn('key health not saved', { id, error: String(e.message || e) }); }
}

/** A key that was refused rests (with backoff) or is marked refused, so the next one takes over. */
async function noteKeyFail(id, provider, e) {
  const info = e?.info || {};
  const entry = poolCache.keys.find((x) => x.id === id) || {};
  const fails = (Number(entry.fails) || 0) + 1;
  const rests = (Number(entry.rests) || 0) + 1;
  const rest = restAfter(info, Date.now(), info.rejected ? fails : rests);
  const patch = { lastError: providerWords(e), lastErrorAt: Date.now(), fails, restUntil: rest.restUntil || 0, exhaustedUntil: rest.exhaustedUntil || 0 };
  if (info.rejected) { patch.rejected = true; patch.rejectedUntil = rest.rejectedUntil; } else { patch.rests = rests; }
  if (isBuiltin(id)) patch.provider = provider;
  const tier = info.quotaId ? tierFrom({ provider, quotaId: info.quotaId, now: Date.now() }) : null;
  if (tier) patch.tier = keepTier(entry.tier, tier);
  const k = poolCache.keys.find((x) => x.id === id);
  if (k) Object.assign(k, patch);
  else if (isBuiltin(id)) poolCache.keys.push({ id, ...cleanEntry({ provider }), ...patch });
  const writes = [db.doc(`aiKeys/${id}`).set(patch, { merge: true })];
  const counted = { errors: FieldValue.increment(1), lastErrorAt: FieldValue.serverTimestamp() };
  if (info.limits?.providerLeft != null) counted.providerLeft = info.limits.providerLeft;
  if (info.limits?.providerLimit != null) counted.providerLimit = info.limits.providerLimit;
  writes.push(db.doc(`aiKeyUsage/${keyDay()}/keys/${id}`).set(counted, { merge: true }));
  try { await Promise.all(writes); } catch (err) { logger.warn('key failure not saved', { id, error: String(err.message || err) }); }
}

/** The built-in keys as pool rows, for the wait and the reason. */
const builtinRows = (pool, providers) => providers.map((p) => ({ id: BUILTIN_ID[p], ...builtinEntry(pool, p), provider: p }));
const builtinMap = (pool, providers) => Object.fromEntries(providers.map((p) => [p, { has: Boolean(builtinKey(p)), entry: builtinEntry(pool, p) }]));

// How long one request may wait for a cooling key before giving up on it.
const POOL_WAIT_MS = 25000;

/**
 * One shared request through the pool: the providers in their usual order,
 * and inside each, the keys in the fixed order of keyOrder().
 * When nothing answers it returns the reason, in plain parts, so the researcher
 * is told what is actually wrong (no key, cooling until a time, refused, day
 * used up) instead of a single "busy" (owner's review, 18 Dec 2026).
 */
async function askPool(prompt, cfg, uid, start = Date.now(), prefer = '') {
  const order = sharedOrder(prompt.length, cfg);
  let pool = await loadPool();
  // An owner-set daily limit is the one count that stops a key, so it is read fresh
  // rather than from a snapshot: a 30-second-old view is how a key went past its own cap.
  if (pool.keys.some((k) => Number(k.dailyLimit) > 0)) pool = await loadPool(true);
  let view = poolView(pool);
  let last = null;
  for (let round = 0; round < 2; round += 1) {
    for (const provider of order) {
      for (const { id, key } of keysToTry(pool, provider, view)) {
        if (timeLeft(start) < 5000) return { last, reason: { code: 'timeout', retryAt: 0, keys: [] } };
        const reserved = await reserveKeyUse(id);
        try {
          const out = await ask(provider, prompt, key, start, prefer);
          await noteKeyUse(id, uid, out, { reserved });
          return { out: { text: out.text, model: out.model }, provider };
        } catch (e) {
          last = e;
          logger.warn('shared AI key failed', { provider, key: id, error: String(e.message || e) });
          if (reserved) await releaseKeyUse(id);
          if (e instanceof TooLong) break; // no Groq key takes a prompt this long
          await noteKeyFail(id, provider, e);
        }
      }
    }
    // Nothing answered. If every key is only cooling down for a moment, wait for
    // the first one and try once more inside this same request, so a one-minute
    // limit never reaches the researcher as "busy".
    if (round === 0) {
      const soon = soonestRetry([...view.keys, ...builtinRows(pool, order)], view.usage, Date.now(), order);
      const wait = soon ? soon - Date.now() : 0;
      if (wait > 0 && wait <= POOL_WAIT_MS && timeLeft(start) > wait + 15000) {
        await new Promise((r) => setTimeout(r, wait));
        pool = await loadPool(true);
        view = poolView(pool);
        continue;
      }
    }
    break;
  }
  const reason = poolProblem(view.keys, view.usage, Date.now(), { providers: order, builtin: builtinMap(pool, order) });
  return { last, reason };
}

export const aiShared = onCall(
  { secrets: [GROQ_API_KEY, GEMINI_API_KEY, GEMINI_PAID_API_KEY], timeoutSeconds: 300, memory: '512MiB', maxInstances: 5, cors: true },
  async (request) => {
    if (request.data?.task === 'companionAccess') return companionAccess(db, request);
    const { uid, profile, cfg } = await caller(request);
    if (request.data?.task === 'quota') {
      const day = today();
      const [d, m] = await Promise.all([db.doc(`aiUsage/${day}`).get(), db.doc(`aiUsage/${day}/users/${uid}`).get()]);
      return { quota: quotaCheck({ mine: Number(m.data()?.count) || 0, all: Number(d.data()?.count) || 0, staff: isStaff(profile.role), paid: isPaidPlan(profile), cfg }).quota, sharedOn: cfg.sharedOn };
    }
    if (request.data?.paid) {
      // the paid key: managers only, not counted against the free allowance
      if (!isManager(profile.role)) throw new HttpsError('permission-denied', 'The paid AI is only for managers.');
      const key = clean(GEMINI_PAID_API_KEY.value());
      if (!key || key === 'not-set') throw new HttpsError('failed-precondition', 'paid-off');
      const prompt = promptOf(request, CLAUDE_MAX_PROMPT_CHARS);
      try {
        const out = await askGemini(prompt, key);
        delete out.tokens;
        return { ...out, provider: 'paid' };
      } catch (e) {
        logger.warn('paid AI failed', { error: String(e.message || e) });
        throw new HttpsError('unavailable', 'busy');
      }
    }
    if (!cfg.sharedOn) throw new HttpsError('failed-precondition', 'shared-off');
    const prompt = promptOf(request, cfg.maxPromptChars);
    const counted = await take(uid, isStaff(profile.role), cfg, isPaidPlan(profile));
    if (!counted.ok) throw new HttpsError('resource-exhausted', counted.reason, { quota: counted.quota });
    // The model the app pinned for this reading, if it named one. It is a preference,
    // never a constraint: a model that cannot serve the request falls back to the pool's
    // own order, and the reply says which model actually answered.
    const prefer = typeof request.data?.model === 'string' ? request.data.model : '';
    const { out, provider, last, reason } = await askPool(prompt, cfg, uid, Date.now(), prefer);
    if (out) return { ...out, provider, quota: counted.quota };
    await giveBack(uid);
    if (last instanceof TooLong) throw new HttpsError('invalid-argument', 'too long');
    // The reason travels with the error so the app can name the cause and the time.
    throw new HttpsError('unavailable', 'busy', { reason: reason || { code: 'unknown', retryAt: 0, keys: [] }, said: last ? providerWords(last) : '' });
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

// ---------- The writing pipeline ----------
// aiWrite  one paper-writing task, routed by its tier (src/lib/writingTiers.js)
//          through the writing gateway (gateway.js): a task may try the app's
//          free Gemini key once and then a paid one, and a 429 rests the key it
//          came from. The paid keys stay for managers, as with aiShared's paid
//          route and aiClaude, so the account decides free or paid. The rule that
//          kept private material on paid keys only is switched off for now
//          (gateway.js PAID_ONLY_PRIVATE, Dr Qusay, 23 Dec 2026).
// The gateway's state lives in this instance's memory: rests and reservations
// hold for the instance, which is enough at this size.
const writingBox = { state: {} };

async function askClaudeText(prompt, model = CLAUDE_MODEL) {
  const client = new Anthropic({ apiKey: clean(ANTHROPIC_API_KEY.value()) });
  try {
    // The same request as aiClaude.
    const response = await client.beta.messages.create({
      model,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium' },
      messages: [{ role: 'user', content: prompt }],
    });
    if (response.stop_reason === 'refusal') throw Object.assign(new Error('Claude declined this request.'), { status: 'refusal' });
    const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
    if (!text) throw new Error('Claude returned an empty answer.');
    return { text, model: response.model };
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) throw Object.assign(new Error('Claude is busy.'), { status: 429, retryAfter: e.headers?.['retry-after'] });
    throw e;
  }
}

export const aiWrite = onCall(
  { secrets: [GEMINI_API_KEY, GEMINI_PAID_API_KEY, ANTHROPIC_API_KEY], timeoutSeconds: 540, memory: '512MiB', maxInstances: 2, cors: true },
  async (request) => {
    const { uid, profile, cfg } = await caller(request);
    const route = writingRoute(String(request.data?.task || ''));
    if (!route) throw new HttpsError('invalid-argument', 'That writing task is done by the app, not by a model.');
    const prompt = promptOf(request, CLAUDE_MAX_PROMPT_CHARS);
    const manager = isManager(profile.role);
    const paidGemini = clean(GEMINI_PAID_API_KEY.value());
    const keys = [
      ...(cfg.sharedOn && clean(GEMINI_API_KEY.value()) ? [{ id: 'builtin-gemini', provider: 'gemini', cls: 'free' }] : []),
      ...(manager && paidGemini && paidGemini !== 'not-set' ? [{ id: 'paid-gemini', provider: 'gemini', cls: 'paid' }] : []),
      ...(manager && clean(ANTHROPIC_API_KEY.value()) ? [{ id: 'claude', provider: 'claude', cls: 'paid' }] : []),
    ];
    try {
      const out = await runThrough({
        task: route,
        keys,
        box: writingBox,
        call: async (key) => {
          if (key.provider === 'claude') return askClaudeText(prompt, route.model);
          if (key.cls === 'free') {
            const counted = await take(uid, isStaff(profile.role), cfg, isPaidPlan(profile));
            if (!counted.ok) throw Object.assign(new Error('allowance'), { status: 'allowance' });
          }
          try {
            return await askGemini(prompt, key.cls === 'paid' ? paidGemini : clean(GEMINI_API_KEY.value()), Date.now(), route.model);
          } catch (e) {
            throw Object.assign(e, { status: e?.info?.status, retryAfter: e?.info?.retryAfter });
          }
        },
      });
      return { text: out.text, model: out.model || route.model || 'gemini (free ladder)', tier: route.tier, key: out.key.cls };
    } catch (e) {
      if (e?.code === 'no-paid-key-for-private') throw new HttpsError('failed-precondition', 'private-needs-paid');
      logger.warn('writing task failed', { task: route.task, tried: e?.tried || [], error: String(e?.message || e) });
      throw new HttpsError('unavailable', 'busy', { tried: (e?.tried || []).map((t) => ({ cls: t.cls, said: t.said })) });
    }
  },
);

// ---------- Admin > AI keys ----------
// Managers (super user and admins) see the pool; only the super user adds,
// changes, tests or removes keys, as with every other app-wide setting
// (config/* is written by the super user only). Keys go in, never out: the
// browser only ever gets a masked key.

const TEST_PROMPT = 'Reply with the single word OK.';
const MAX_KEYS = 200;

async function manager(request) {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.');
  const me = await db.doc(`users/${uid}`).get();
  const profile = me.exists ? me.data() : null;
  const role = profile?.role || 'user';
  const active = role === 'super_user' || (profile?.status || 'active') === 'active';
  if (!profile || !active || !isManager(role)) throw new HttpsError('permission-denied', 'Only managers can open the AI keys.');
  return { uid, profile, owner: isOwner(role) };
}

/** One key's row for the dashboard: masked, with today's figures, its health and its last 7 days. */
function keyRow(eff, usageByDay, days, now, rawEntry = null) {
  const k = { ...eff, ...(rawEntry ? { project: rawEntry.project } : {}) };
  const today = usageByDay[days[0]]?.[k.id] || {};
  const r = remainingToday(k, today);
  const builtin = isBuiltin(k.id);
  const missing = builtin && !builtinKey(k.provider);
  const health = missing
    ? { health: 'missing', why: 'There is no built-in key in the secret store.', retryAt: 0 }
    : keyHealth(builtin ? { ...k, rejected: false } : k, today, now);
  return {
    id: k.id,
    provider: k.provider,
    label: k.label || (builtin ? 'Built-in key' : ''),
    project: k.project || '',
    masked: builtin ? maskKey(builtinKey(k.provider)) : maskKey(k.key),
    fingerprint: builtin ? fingerprintOf(builtinKey(k.provider)) : fingerprintOf(k.key),
    deleted: k.deleted === true,
    deletedAt: k.deletedAt || 0,
    replacedAt: k.replacedAt || 0,
    replacements: k.replacements || 0,
    builtin,
    has: !missing,
    on: k.on,
    state: missing ? 'missing' : keyState(builtin ? { ...k, rejected: false } : k, now),
    health: health.health,
    why: health.why,
    retryAt: health.retryAt || 0,
    restUntil: k.restUntil || 0,
    exhaustedUntil: k.exhaustedUntil || 0,
    rejectedUntil: k.rejectedUntil || 0,
    dailyLimit: k.dailyLimit,
    lastError: k.lastError || '',
    lastErrorAt: k.lastErrorAt || 0,
    lastOkAt: k.lastOkAt || 0,
    lastUsedAt: k.lastUsedAt || 0,
    lastModel: k.lastModel || '',
    tier: k.tier || null,
    addedAt: k.addedAt || 0,
    today: { ...r, tokens: Number(today.tokens) || 0, errors: Number(today.errors) || 0, users: Object.keys(today.users || {}).length },
    week: days.map((d) => ({ day: d, requests: Number(usageByDay[d]?.[k.id]?.requests) || 0 })).reverse(),
    topUser: topUsers(Object.entries(today.users || {}).map(([uid, v]) => ({ uid, requests: v?.r, tokens: v?.t })), 1)[0]?.uid || '',
  };
}

async function listPool() {
  const now = Date.now();
  const days = lastKeyDays(7, now);
  const [keysSnap, ...daySnaps] = await Promise.all([
    db.collection('aiKeys').get(),
    ...days.map((d) => db.collection(`aiKeyUsage/${d}/keys`).get()),
  ]);
  const raw = keysSnap.docs.map((d) => ({ id: d.id, ...cleanEntry(d.data()), key: cleanKey(d.data().key), lastError: d.data().lastError, lastErrorAt: d.data().lastErrorAt, addedAt: d.data().addedAt }));
  for (const p of PROVIDERS) if (!raw.some((k) => k.id === BUILTIN_ID[p])) raw.push({ id: BUILTIN_ID[p], ...cleanEntry({ provider: p }) });
  for (const p of PROVIDERS) { const b = raw.find((k) => k.id === BUILTIN_ID[p]); b.provider = p; }
  const usageByDay = Object.fromEntries(days.map((d, i) => [d, Object.fromEntries(daySnaps[i].docs.map((x) => [x.id, x.data()]))]));
  const counted = raw.filter((k) => (!isBuiltin(k.id) || builtinKey(k.provider)) && !k.deleted);
  // One quota per provider project: a project that ran out takes its keys with it
  // on screen too, so "3 of 4 working" never counts a key the pool would skip.
  const groups = projectGroups(counted, usageByDay[days[0]] || {});
  const rows = raw.map((k) => keyRow(groups.effective(k), usageByDay, days, now, k))
    .sort((a, b) => a.provider.localeCompare(b.provider) || Number(a.builtin) - Number(b.builtin) || (a.addedAt || 0) - (b.addedAt || 0));
  const effectiveUsage = Object.fromEntries(counted.map((k) => [k.id, groups.effectiveUsage(k, usageByDay[days[0]]?.[k.id] || {})]));
  const summary = poolSummary(counted.map(groups.effective), effectiveUsage, now);
  const per = (dayList) => {
    const list = [];
    for (const d of dayList) for (const u of Object.values(usageByDay[d] || {})) for (const [uid, v] of Object.entries(u.users || {})) list.push({ uid, requests: v?.r, tokens: v?.t });
    return list;
  };
  const ledger = { today: per([days[0]]), week: per(days) };
  const uids = [...new Set([...ledger.today, ...ledger.week, ...rows].map((x) => x.uid || x.topUser).filter(Boolean))];
  const people = Object.fromEntries((await Promise.all(uids.map((u) => db.doc(`users/${u}`).get())))
    .map((d) => [d.id, d.exists ? { name: d.data().name || '', email: d.data().email || '' } : { name: '', email: '' }]));
  const live = rows.filter((r) => !r.deleted);
  const removed = rows.filter((r) => r.deleted).sort((a, b) => (b.deletedAt || 0) - (a.deletedAt || 0));
  const serving = live.filter((r) => r.lastOkAt).sort((a, b) => b.lastOkAt - a.lastOkAt)[0] || null;
  return {
    day: days[0],
    // Which key answered most recently: the thing he opens the page to find out.
    servingNow: serving ? { id: serving.id, label: serving.label, at: serving.lastOkAt, model: serving.lastModel } : null,
    keys: live.map((r) => ({
      ...r,
      // Where the free/paid answer came from: the owner's own choice, what the
      // provider's behaviour suggests, or nothing at all yet.
      planSource: r.plan ? 'owner' : (r.tier?.verdict ? 'inferred' : 'unknown'),
      topUser: r.topUser ? { uid: r.topUser, ...people[r.topUser] } : null,
    })),
    removedKeys: removed.map((r) => ({ ...r, topUser: null })),
    // One row per provider project: how many keys share it and what it has left,
    // because Google's limits are per project, not per key (18 Dec 2026).
    projects: groups.list.map((g) => {
      // A project whose keys are all paid has no free project allowance to count
      // down, so the dashboard must not draw one (18 Dec 2026).
      const planOf = {};
      rows.forEach((r) => { planOf[r.id] = r.plan; });
      const paid = g.ids.length > 0 && g.ids.every((id) => planOf[id] === 'paid');
      return { project: g.project, provider: g.provider, label: g.label, ids: g.ids, used: g.used, cap: g.cap, paid, exhaustedUntil: g.exhaustedUntil, shared: g.shared };
    }),
    summary,
    top: { today: groupTopUsers(ledger.today, people), week: groupTopUsers(ledger.week, people) },
    typical: FREE_DAILY_REQUESTS,
  };
}

/**
 * One provider call on one key, the same code the pool itself runs, used by
 * both Test entry points (the add sheet and a saved key in the list) so a Test
 * proves what the pool will actually experience.
 * Returns { ok, kind, message, providerSaid, model, status, rest }.
 * `save` writes the key's health; the add sheet saves the record itself.
 */
async function probeKey({ id, provider, key, uid, save = true }) {
  try {
    const out = await ask(provider, TEST_PROMPT, key, Date.now());
    await noteKeyUse(id, uid, out);
    if (save) {
      await db.doc(`aiKeys/${id}`).set({ provider, rejected: false, rejectedUntil: 0, restUntil: 0, exhaustedUntil: 0, lastError: '', lastOkAt: Date.now(), lastUsedAt: Date.now(), lastModel: out.model || '', fails: 0, rests: 0 }, { merge: true });
    }
    return { ok: true, kind: 'ok', model: out.model, message: `${provider === 'groq' ? 'Groq' : 'Google'} answered with ${out.model}.` };
  } catch (e) {
    const kind = refusalKind(e);
    const info = e?.info || {};
    const rest = restAfter(info, Date.now(), 1);
    if (save) await noteKeyFail(id, provider, e);
    return { ok: false, kind, status: Number(info.status) || 0, providerSaid: providerWords(e), rest };
  }
}

/** The plain words for a probe result, in the pop-up. */
function probeMessage(res, provider) {
  const name = provider === 'groq' ? 'Groq' : 'Google';
  if (res.ok) return `${name} answered with ${res.model}. The key works.`;
  const said = res.providerSaid ? ` ${name} said: “${res.providerSaid}”` : '';
  if (res.kind === 'rejected') return `${name} refused this key.${said} Check that it is the whole key, that it is still switched on in ${name === 'Google' ? 'Google AI Studio' : 'Groq’s console'}, and that it has no space inside.`;
  if (res.kind === 'quota') return `${name} says this key has used its requests for now.${said} The key is kept and it comes back by itself.`;
  if (res.kind === 'network') return `${name} could not be reached from the app’s server.${said} The key was not refused; try Test again in a minute.`;
  if (res.kind === 'toolong') return `${name} says the test text is too long for this key.`;
  if (res.kind === 'model') return `${name} did not accept the request for this key.${said}`;
  return `${name} did not answer.${said || ' No reason was given.'}`;
}

export const aiKeysAdmin = onCall(
  { secrets: [GROQ_API_KEY, GEMINI_API_KEY], timeoutSeconds: 120, memory: '256MiB', maxInstances: 2, cors: true },
  async (request) => {
    const { uid, owner } = await manager(request);
    const action = String(request.data?.action || 'list');
    if (action === 'list') return { ...(await listPool()), canEdit: owner };
    if (!owner) throw new HttpsError('permission-denied', 'Only the super user can change the AI keys.');
    const id = String(request.data?.id || '');
    const ref = id ? db.doc(`aiKeys/${id}`) : null;
    const snap = ref ? await ref.get() : null;

    if (action === 'add') {
      const provider = String(request.data?.provider || '');
      const key = cleanKey(request.data?.key);
      const problem = keyProblem(provider, key);
      // Only a missing key or an impossible length is refused here; the provider
      // is the judge of the key itself (owner's review, 18 Dec 2026).
      if (problem) return { ok: false, kind: 'empty', message: problem };
      const all = await db.collection('aiKeys').get();
      if (all.size >= MAX_KEYS) return { ok: false, kind: 'full', message: `The pool holds up to ${MAX_KEYS} keys.` };
      if (all.docs.some((d) => cleanKey(d.data().key) === key) || PROVIDERS.some((p) => builtinKey(p) === key)) {
        return { ok: false, kind: 'duplicate', message: 'This key is already in the pool.' };
      }
      const newRef = db.collection('aiKeys').doc();
      const probe = await probeKey({ id: newRef.id, provider, key, uid, save: false });
      const message = probeMessage(probe, provider);
      if (!probe.ok && probe.kind === 'rejected') return { ok: false, kind: 'rejected', message, providerSaid: probe.providerSaid };
      const entry = cleanEntry({ provider, label: request.data?.label, project: request.data?.project, dailyLimit: request.data?.dailyLimit, on: true });
      await newRef.set({
        ...entry, key, addedBy: uid, addedAt: Date.now(),
        lastError: probe.ok ? '' : probe.providerSaid, lastErrorAt: probe.ok ? 0 : Date.now(),
        restUntil: probe.rest?.restUntil || 0, exhaustedUntil: probe.rest?.exhaustedUntil || 0,
        lastOkAt: probe.ok ? Date.now() : 0, lastUsedAt: Date.now(),
        lastModel: probe.model || '', fails: probe.ok ? 0 : 1, rests: probe.ok ? 0 : 1,
      });
      poolCache.at = 0;
      return { ok: true, id: newRef.id, provider, kind: probe.kind, message, test: probe, fingerprint: fingerprintOf(key) };
    }

    if (!ref || (!snap.exists && !isBuiltin(id))) throw new HttpsError('not-found', 'That key is not in the pool.');
    const provider = isBuiltin(id) ? (id === BUILTIN_ID.groq ? 'groq' : 'gemini') : cleanEntry(snap.data()).provider;

    if (action === 'update') {
      const patch = { provider };
      if (typeof request.data?.on === 'boolean') patch.on = request.data.on;
      if ('label' in (request.data || {}) && !isBuiltin(id)) patch.label = cleanEntry({ label: request.data.label }).label;
      if ('project' in (request.data || {}) && !isBuiltin(id)) patch.project = cleanEntry({ project: request.data.project }).project;
      if ('dailyLimit' in (request.data || {})) patch.dailyLimit = cleanEntry({ dailyLimit: request.data.dailyLimit }).dailyLimit;
      if ('plan' in (request.data || {})) { patch.plan = cleanEntry({ plan: request.data.plan }).plan; patch.planSetAt = Date.now(); }
      if (request.data?.on === true) { patch.rejected = false; patch.rejectedUntil = 0; patch.restUntil = 0; patch.exhaustedUntil = 0; patch.fails = 0; patch.rests = 0; }
      await ref.set(patch, { merge: true });
      poolCache.at = 0;
      return { ok: true };
    }
    if (action === 'remove') {
      if (isBuiltin(id)) throw new HttpsError('invalid-argument', 'The built-in key can be switched off, not removed.');
      // The record stays so the usage ledger can still name what this key spent;
      // only the secret goes. A deleted key is never tried again (18 Dec 2026).
      const old = snap.data() || {};
      const entry = cleanEntry(old);
      await ref.set({
        provider, label: entry.label, project: entry.project,
        key: '', masked: maskKey(old.key), fingerprint: fingerprintOf(old.key),
        deleted: true, deletedAt: Date.now(), on: false,
        restUntil: 0, exhaustedUntil: 0, rejectedUntil: 0, rejected: false,
      }, { merge: true });
      poolCache.at = 0;
      return { ok: true, removed: true };
    }
    if (action === 'replace') {
      // A new value in the same place: the label, the project and the ledger stay,
      // so swapping a dead key for a live one needs no deploy and loses no history.
      if (isBuiltin(id)) throw new HttpsError('invalid-argument', 'The built-in key comes from the secret store, not from this page.');
      const key = cleanKey(request.data?.key);
      const problem = keyProblem(provider, key);
      if (problem) return { ok: false, kind: 'empty', message: problem };
      const all = await db.collection('aiKeys').get();
      if (all.docs.some((d) => d.id !== id && cleanKey(d.data().key) === key) || PROVIDERS.some((p) => builtinKey(p) === key)) {
        return { ok: false, kind: 'duplicate', message: 'This key is already in the pool.' };
      }
      const probe = await probeKey({ id, provider, key, uid, save: false });
      const message = probeMessage(probe, provider);
      if (!probe.ok && probe.kind === 'rejected') return { ok: false, kind: 'rejected', message, providerSaid: probe.providerSaid };
      await ref.set({
        key, masked: maskKey(key), fingerprint: fingerprintOf(key), provider,
        on: true, deleted: false, deletedAt: 0,
        replacedAt: Date.now(), replacements: FieldValue.increment(1),
        restUntil: probe.rest?.restUntil || 0, exhaustedUntil: probe.rest?.exhaustedUntil || 0,
        rejected: false, rejectedUntil: 0, fails: probe.ok ? 0 : 1, rests: probe.ok ? 0 : 1,
        lastError: probe.ok ? '' : probe.providerSaid, lastErrorAt: probe.ok ? 0 : Date.now(),
        lastOkAt: probe.ok ? Date.now() : 0, lastUsedAt: Date.now(), lastModel: probe.model || '',
      }, { merge: true });
      poolCache.at = 0;
      return { ok: true, kind: probe.kind, message, test: probe, fingerprint: fingerprintOf(key) };
    }
    if (action === 'test') {
      const key = isBuiltin(id) ? builtinKey(provider) : cleanKey(snap.data().key);
      if (!key) return { ok: false, kind: 'empty', message: isBuiltin(id) ? 'There is no built-in key in the secret store.' : 'This key was removed. Add it again to use it.' };
      const probe = await probeKey({ id, provider, key, uid });
      poolCache.at = 0;
      return { ...probe, message: probeMessage(probe, provider) };
    }
    throw new HttpsError('invalid-argument', 'Unknown action.');
  },
);

// Settings > Delete my account (Google Play requires in-app account deletion).
// See deleteAccount.js for what is deleted.
export const deleteAccount = onCall(
  { timeoutSeconds: 300, memory: '512MiB', maxInstances: 3, cors: true },
  (request) => deleteMyAccount(db, request),
);


// A deliberately independent, bounded service. Only the two guest operations
// accept an unauthenticated caller, and they require an unexpired bearer token.
const runReviewLink = reviewLinkService(db);
const throttleReview = makeReviewThrottle();
export const reviewLinks = onCall(
  { timeoutSeconds: 25, memory: '256MiB', maxInstances: 3, concurrency: 10, cors: true },
  async (request) => {
    try { throttleReview(request); return await runReviewLink(request); }
    catch (e) {
      if (e instanceof LinkError) throw new HttpsError(e.code, e.message);
      // Do not log review content, tokens, or third-party text.
      throw new HttpsError('internal', 'The review service is temporarily unavailable.');
    }
  },
);
