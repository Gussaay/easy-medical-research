// The shared AI key pool: plain helpers with no imports, so the app's own
// tests (node --test src/lib/*.test.js) run them too, like aiCore.js.
//
// The owner adds any number of free Gemini and Groq keys in Admin > AI keys.
// aiShared keeps its provider order (sharedOrder in aiCore.js) and, inside a
// provider, tries the pool keys with the most room left first, then the
// built-in key from the secret store. A key that hits its limit rests and the
// next one takes over, the same way the next model takes over today.
//
// Keys live in Firestore aiKeys/{id}, which the rules close to every app user;
// only the functions read them. The browser only ever sees a masked key.

export const PROVIDERS = ['gemini', 'groq'];

// Typical free-tier requests a day for one key, used only when the provider
// itself does not say. Gemini gives no remaining figure, so its "left today"
// is always an estimate from this number (or the number the owner sets).
// Groq sends its real daily limit and remaining requests with each answer.
export const FREE_DAILY_REQUESTS = { gemini: 250, groq: 1000 };

export const BUILTIN_ID = { gemini: 'builtin-gemini', groq: 'builtin-groq' };
export const isBuiltin = (id) => id === BUILTIN_ID.gemini || id === BUILTIN_ID.groq;

// How long a key rests after the provider says "too many requests".
export const MINUTE_REST_MS = 65 * 1000;

/** "AIza…X1y2": enough to tell keys apart, never enough to use one. */
export function maskKey(key) {
  const k = String(key || '').replace(/\s+/g, '');
  if (!k) return '';
  if (k.length <= 10) return `…${k.slice(-2)}`;
  return `${k.slice(0, 4)}…${k.slice(-4)}`;
}

/** A pasted key without the stray spaces or line breaks a copy can carry. */
export const cleanKey = (s) => String(s || '').replace(/\s+/g, '');

/** Does this look like a key for that provider? Returns '' when it does, else why not. */
export function keyProblem(provider, key) {
  const k = cleanKey(key);
  if (!PROVIDERS.includes(provider)) return 'Choose Gemini or Groq.';
  if (!k) return 'Paste the key.';
  if (k.length > 200) return 'That is too long to be a key.';
  if (provider === 'gemini' && !/^AIza[0-9A-Za-z_-]{30,}$/.test(k)) return 'A Gemini key starts with AIza.';
  if (provider === 'groq' && !/^gsk_[0-9A-Za-z]{20,}$/.test(k)) return 'A Groq key starts with gsk_.';
  return '';
}

/** A key record as saved, with bad values put right. */
export function cleanEntry(raw = {}) {
  const provider = PROVIDERS.includes(raw.provider) ? raw.provider : 'gemini';
  const limit = Number(raw.dailyLimit);
  return {
    provider,
    label: String(raw.label || '').trim().slice(0, 60),
    on: raw.on !== false,
    dailyLimit: Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : null,
    restUntil: Number(raw.restUntil) || 0,
    rejected: raw.rejected === true,
  };
}

/** The daily request limit for a key: what the owner set, else the provider's, else the typical free one. */
export function dailyLimitOf(entry, usage = {}) {
  if (entry?.dailyLimit) return { limit: entry.dailyLimit, source: 'owner' };
  if (entry?.provider === 'groq' && Number(usage.providerLimit) > 0) return { limit: Number(usage.providerLimit), source: 'provider' };
  return { limit: FREE_DAILY_REQUESTS[entry?.provider] || 0, source: 'typical' };
}

/**
 * What is left on a key today. Groq's own remaining figure is used when it
 * came in today; otherwise it is the daily limit minus today's count, and
 * marked as an estimate.
 */
export function remainingToday(entry, usage = {}) {
  const used = Number(usage.requests) || 0;
  const { limit, source } = dailyLimitOf(entry, usage);
  if (entry?.provider === 'groq' && Number.isFinite(Number(usage.providerLeft)) && usage.providerLeft !== null && usage.providerLeft !== undefined && !entry?.dailyLimit) {
    const left = Math.max(0, Number(usage.providerLeft));
    return { used, limit, left, estimated: false, source: 'provider' };
  }
  return { used, limit, left: Math.max(0, limit - used), estimated: true, source };
}

/** Why a key is not being used right now, or '' when it is ready. */
export function keyState(entry, now = Date.now()) {
  if (!entry?.on) return 'off';
  if (entry.rejected) return 'rejected';
  if ((Number(entry.restUntil) || 0) > now) return 'resting';
  return 'ready';
}

/**
 * The keys to try for one provider, in order: ready pool keys with the most
 * room left first (ties go to the one used least), then the built-in key.
 * `keys` is [{ id, ...entry }], `usage` maps id -> today's usage.
 */
export function keyOrder(provider, keys = [], usage = {}, now = Date.now(), builtin = { on: true, has: true }) {
  const ready = keys
    .filter((k) => k.provider === provider && !isBuiltin(k.id) && keyState(k, now) === 'ready')
    .map((k) => ({ k, r: remainingToday(k, usage[k.id]) }))
    .filter(({ r }) => r.left > 0)
    .sort((a, b) => (b.r.left / (b.r.limit || 1)) - (a.r.left / (a.r.limit || 1)) || a.r.used - b.r.used)
    .map(({ k }) => k.id);
  if (builtin?.on !== false && builtin?.has) ready.push(BUILTIN_ID[provider]);
  return ready;
}

/** Midnight in Los Angeles, when Google's and Groq's daily free counts start again. */
export function nextDailyReset(now = Date.now()) {
  const d = new Date(now);
  const la = new Date(d.toLocaleString('en-US', { timeZone: 'America/Los_Angeles' }));
  const offset = d.getTime() - la.getTime();
  const next = new Date(la);
  next.setHours(24, 0, 0, 0);
  return next.getTime() + offset;
}

/**
 * How long a key rests after a refusal. A daily limit rests it until the
 * provider's day starts again; a per-minute one for about a minute.
 * `info` is { status, daily, retryAfter } from the provider's answer.
 */
export function restAfter(info = {}, now = Date.now()) {
  if (info.status === 429 || info.status === 503) {
    if (info.daily) return nextDailyReset(now);
    const s = Number(info.retryAfter);
    return now + (Number.isFinite(s) && s > 0 ? Math.min(s * 1000, 10 * 60 * 1000) : MINUTE_REST_MS);
  }
  return 0;
}

/** A refusal that means the key itself is wrong or switched off at the provider. */
export const isKeyRejected = (status) => status === 400 || status === 401 || status === 403;

/** Does Gemini's 429 body speak of a daily limit? */
export const geminiDaily = (body) => /per ?day|PerDay|daily/i.test(String(body || ''));

/** Groq's rate-limit headers, as numbers (or null when a header is missing). */
export function groqHeaders(get) {
  const n = (h) => { const v = get(h); const x = v == null || v === '' ? NaN : Number(v); return Number.isFinite(x) ? x : null; };
  return {
    providerLimit: n('x-ratelimit-limit-requests'),
    providerLeft: n('x-ratelimit-remaining-requests'),
    tokensLeftMinute: n('x-ratelimit-remaining-tokens'),
  };
}

/** Rank people by requests (then tokens), with their share of the total. */
export function topUsers(rows = [], max = 10) {
  const by = new Map();
  for (const r of rows) {
    if (!r?.uid) continue;
    const cur = by.get(r.uid) || { uid: r.uid, requests: 0, tokens: 0 };
    cur.requests += Number(r.requests) || 0;
    cur.tokens += Number(r.tokens) || 0;
    by.set(r.uid, cur);
  }
  const list = [...by.values()].filter((r) => r.requests > 0);
  const total = list.reduce((s, r) => s + r.requests, 0) || 1;
  return list
    .sort((a, b) => b.requests - a.requests || b.tokens - a.tokens)
    .slice(0, max)
    .map((r) => ({ ...r, share: Math.round((r.requests / total) * 1000) / 10 }));
}

/** Totals for the summary tiles: keys ready, used today on all keys, and the working keys' daily room and what is left of it. */
export function poolSummary(keys = [], usage = {}, now = Date.now()) {
  const out = {};
  for (const p of PROVIDERS) {
    const mine = keys.filter((k) => k.provider === p);
    let used = 0; let left = 0; let limit = 0; let estimated = false; let ready = 0;
    for (const k of mine) {
      const r = remainingToday(k, usage[k.id]);
      used += r.used;
      if (keyState(k, now) !== 'ready') continue;
      ready += 1; left += r.left; limit += r.limit;
      if (r.estimated) estimated = true;
    }
    out[p] = { keys: mine.length, ready, used, left, limit, estimated };
  }
  return out;
}

/** The provider's day (Los Angeles), which the per-key counts follow, as YYYY-MM-DD. */
export function keyDay(now = new Date()) {
  return new Date(now).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
}

/** The last `n` provider days, newest first. */
export function lastKeyDays(n = 7, now = Date.now()) {
  const out = [];
  for (let i = 0; i < n; i += 1) out.push(keyDay(new Date(now - i * 86400000)));
  return [...new Set(out)];
}
