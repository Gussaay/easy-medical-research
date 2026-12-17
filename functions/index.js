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
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import Anthropic from '@anthropic-ai/sdk';
import { CLAUDE_MAX_PROMPT_CHARS, aiConfig, isManager, isOwner, isStaff, mayUseAi, quotaCheck, sharedOrder, today } from './aiCore.js';
import {
  BUILTIN_ID, FREE_DAILY_REQUESTS, PROVIDERS, cleanEntry, cleanKey, geminiDaily, groqHeaders, isBuiltin, isKeyRejected,
  keyDay, keyOrder, keyProblem, keyState, lastKeyDays, maskKey, poolSummary, remainingToday, restAfter, topUsers,
} from './keyPool.js';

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
async function askGroq(prompt, key, start = Date.now()) {
  if (!key) throw new Error('No Groq key is set.');
  let last = null;
  for (const model of GROQ_MODELS) {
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
    if (isKeyRejected(res.status)) throw new ProviderError(`Groq ${model}: ${res.status}`, { status: res.status, rejected: true, limits });
    if (!res.ok) {
      const info = { status: res.status, daily: limits.providerLeft === 0, retryAfter: res.headers.get('retry-after'), limits };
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

async function askGemini(prompt, key, start = Date.now()) {
  if (!key) throw new Error('No Gemini key is set.');
  let last = null;
  for (const model of GEMINI_MODELS) {
    let res;
    try {
      res = await post(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0, seed: AI_SEED } }),
      }, start);
    } catch (e) { last = new Error(`Gemini ${model}: ${e.message}`); if (timeLeft(start) < 5000) break; continue; }
    if (isKeyRejected(res.status) && res.status !== 400) throw new ProviderError(`Gemini ${model}: ${res.status}`, { status: res.status, rejected: true });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      // 400 with API_KEY_INVALID is a bad key; any other 400 is about the request
      if (res.status === 400 && /API_KEY_INVALID|API key not valid/i.test(body)) throw new ProviderError(`Gemini ${model}: bad key`, { status: 400, rejected: true });
      last = new ProviderError(`Gemini ${model}: ${res.status}`, { status: res.status, daily: res.status === 429 && geminiDaily(body), retryAfter: res.headers.get('retry-after') });
      continue;
    }
    const data = await res.json();
    const text = (data?.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('').trim();
    if (text) return { text, model, tokens: Number(data?.usageMetadata?.totalTokenCount) || 0 };
    last = new Error(`Gemini ${model}: empty answer`);
  }
  throw last || new Error('Gemini did not answer.');
}

const ask = (provider, prompt, key, start) => (provider === 'groq' ? askGroq(prompt, key, start) : askGemini(prompt, key, start));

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

/** The built-in key's own row, or the default when the owner never changed it. */
const builtinEntry = (pool, provider) => pool.keys.find((k) => k.id === BUILTIN_ID[provider]) || { id: BUILTIN_ID[provider], ...cleanEntry({ provider }) };

/** The keys to try for one provider, with the key text itself, in order. */
function keysToTry(pool, provider) {
  const b = builtinEntry(pool, provider);
  const ids = keyOrder(provider, pool.keys, pool.usage, Date.now(), { on: keyState({ ...b, rejected: false }) === 'ready', has: Boolean(builtinKey(provider)) });
  return ids.map((id) => ({ id, key: isBuiltin(id) ? builtinKey(provider) : pool.keys.find((k) => k.id === id)?.key })).filter((x) => x.key);
}

/** Counts one answer on a key: requests, tokens, the person, and Groq's own figures. */
async function noteKeyUse(id, uid, out = {}) {
  const day = keyDay();
  const patch = {
    requests: FieldValue.increment(1),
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
}

/** A key that was refused rests (or is marked wrong), so the next one takes over. */
async function noteKeyFail(id, provider, e) {
  const info = e?.info || {};
  const restUntil = restAfter(info);
  const patch = { lastError: String(e?.message || e).slice(0, 200), lastErrorAt: Date.now() };
  if (restUntil) patch.restUntil = restUntil;
  if (info.rejected && !isBuiltin(id)) patch.rejected = true;
  if (isBuiltin(id)) patch.provider = provider;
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

/**
 * One shared request through the pool: the providers in their usual order,
 * and inside each, the keys with most room left first, then the built-in key.
 */
async function askPool(prompt, cfg, uid, start = Date.now()) {
  const pool = await loadPool();
  let last = null;
  for (const provider of sharedOrder(prompt.length, cfg)) {
    for (const { id, key } of keysToTry(pool, provider)) {
      if (timeLeft(start) < 5000) return { last };
      try {
        const out = await ask(provider, prompt, key, start);
        await noteKeyUse(id, uid, out);
        return { out: { text: out.text, model: out.model }, provider };
      } catch (e) {
        last = e;
        logger.warn('shared AI key failed', { provider, key: id, error: String(e.message || e) });
        if (e instanceof TooLong) break; // no Groq key takes a prompt this long
        await noteKeyFail(id, provider, e);
      }
    }
  }
  return { last };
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
    const counted = await take(uid, isStaff(profile.role), cfg);
    if (!counted.ok) throw new HttpsError('resource-exhausted', counted.reason, { quota: counted.quota });
    const { out, provider, last } = await askPool(prompt, cfg, uid);
    if (out) return { ...out, provider, quota: counted.quota };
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

/** One key's row for the dashboard: masked, with today's figures and its last 7 days. */
function keyRow(k, usageByDay, days, now) {
  const today = usageByDay[days[0]]?.[k.id] || {};
  const r = remainingToday(k, today);
  const builtin = isBuiltin(k.id);
  return {
    id: k.id,
    provider: k.provider,
    label: k.label || (builtin ? 'Built-in key' : ''),
    masked: builtin ? maskKey(builtinKey(k.provider)) : maskKey(k.key),
    builtin,
    has: builtin ? Boolean(builtinKey(k.provider)) : true,
    on: k.on,
    state: builtin && !builtinKey(k.provider) ? 'missing' : keyState(builtin ? { ...k, rejected: false } : k, now),
    restUntil: k.restUntil || 0,
    dailyLimit: k.dailyLimit,
    lastError: k.lastError || '',
    lastErrorAt: k.lastErrorAt || 0,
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
  const rows = raw.map((k) => keyRow(k, usageByDay, days, now))
    .sort((a, b) => a.provider.localeCompare(b.provider) || Number(a.builtin) - Number(b.builtin) || (a.addedAt || 0) - (b.addedAt || 0));
  const counted = raw.filter((k) => !isBuiltin(k.id) || builtinKey(k.provider));
  const summary = poolSummary(counted, usageByDay[days[0]] || {}, now);
  const per = (dayList) => {
    const list = [];
    for (const d of dayList) for (const u of Object.values(usageByDay[d] || {})) for (const [uid, v] of Object.entries(u.users || {})) list.push({ uid, requests: v?.r, tokens: v?.t });
    return topUsers(list, 10);
  };
  const tops = { today: per([days[0]]), week: per(days) };
  const uids = [...new Set([...tops.today, ...tops.week, ...rows].map((x) => x.uid || x.topUser).filter(Boolean))];
  const people = Object.fromEntries((await Promise.all(uids.map((u) => db.doc(`users/${u}`).get())))
    .map((d) => [d.id, d.exists ? { name: d.data().name || '', email: d.data().email || '' } : { name: '', email: '' }]));
  const named = (list) => list.map((x) => ({ ...x, ...people[x.uid] }));
  return {
    day: days[0],
    keys: rows.map((r) => ({ ...r, topUser: r.topUser ? { uid: r.topUser, ...people[r.topUser] } : null })),
    summary,
    top: { today: named(tops.today), week: named(tops.week) },
    typical: FREE_DAILY_REQUESTS,
  };
}

/** Sends the test prompt on one key; returns { ok, model, message }. */
async function testKey(id, provider, key, uid) {
  try {
    const out = await ask(provider, TEST_PROMPT, key, Date.now());
    await noteKeyUse(id, uid, out);
    await db.doc(`aiKeys/${id}`).set({ provider, rejected: false, restUntil: 0, lastError: '', lastOkAt: Date.now() }, { merge: true });
    return { ok: true, model: out.model };
  } catch (e) {
    await noteKeyFail(id, provider, e);
    return { ok: false, message: String(e?.message || e).slice(0, 200), rejected: Boolean(e?.info?.rejected) };
  }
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
      if (problem) throw new HttpsError('invalid-argument', problem);
      const all = await db.collection('aiKeys').get();
      if (all.size >= MAX_KEYS) throw new HttpsError('resource-exhausted', `The pool holds up to ${MAX_KEYS} keys.`);
      if (all.docs.some((d) => cleanKey(d.data().key) === key) || PROVIDERS.some((p) => builtinKey(p) === key)) {
        throw new HttpsError('already-exists', 'This key is already in the pool.');
      }
      const newRef = db.collection('aiKeys').doc();
      const check = await (async () => {
        try { const out = await ask(provider, TEST_PROMPT, key, Date.now()); return { ok: true, model: out.model }; } catch (e) { return { ok: false, rejected: Boolean(e?.info?.rejected), message: String(e?.message || e).slice(0, 200), restUntil: restAfter(e?.info || {}) }; }
      })();
      if (!check.ok && check.rejected) throw new HttpsError('failed-precondition', `${provider === 'groq' ? 'Groq' : 'Google'} did not accept this key, so it was not added.`);
      const entry = cleanEntry({ provider, label: request.data?.label, dailyLimit: request.data?.dailyLimit, on: true });
      await newRef.set({
        ...entry, key, addedBy: uid, addedAt: Date.now(),
        lastError: check.ok ? '' : check.message, lastErrorAt: check.ok ? 0 : Date.now(), restUntil: check.ok ? 0 : (check.restUntil || 0),
        lastOkAt: check.ok ? Date.now() : 0,
      });
      poolCache.at = 0;
      return { ok: true, id: newRef.id, test: check };
    }

    if (!ref || (!snap.exists && !isBuiltin(id))) throw new HttpsError('not-found', 'That key is not in the pool.');
    const provider = isBuiltin(id) ? (id === BUILTIN_ID.groq ? 'groq' : 'gemini') : cleanEntry(snap.data()).provider;

    if (action === 'update') {
      const patch = { provider };
      if (typeof request.data?.on === 'boolean') patch.on = request.data.on;
      if ('label' in (request.data || {}) && !isBuiltin(id)) patch.label = cleanEntry({ label: request.data.label }).label;
      if ('dailyLimit' in (request.data || {})) patch.dailyLimit = cleanEntry({ dailyLimit: request.data.dailyLimit }).dailyLimit;
      if (request.data?.on === true) { patch.rejected = false; patch.restUntil = 0; }
      await ref.set(patch, { merge: true });
      poolCache.at = 0;
      return { ok: true };
    }
    if (action === 'remove') {
      if (isBuiltin(id)) throw new HttpsError('invalid-argument', 'The built-in key can be switched off, not removed.');
      await ref.delete();
      poolCache.at = 0;
      return { ok: true };
    }
    if (action === 'test') {
      const key = isBuiltin(id) ? builtinKey(provider) : cleanKey(snap.data().key);
      if (!key) throw new HttpsError('failed-precondition', 'There is no built-in key in the secret store.');
      const out = await testKey(id, provider, key, uid);
      poolCache.at = 0;
      return out;
    }
    throw new HttpsError('invalid-argument', 'Unknown action.');
  },
);
