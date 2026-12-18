// The shared AI key pool: plain helpers with no imports, so the app's own
// tests (node --test src/lib/*.test.js) run them too, like aiCore.js.
//
// The owner adds any number of Gemini and Groq keys in Admin > AI keys.
// aiShared keeps its provider order (sharedOrder in aiCore.js) and, inside a
// provider, tries the pool keys with the most room left first, then the
// built-in key from the secret store.
//
// Two rules decide everything here, both from the owner's review on 18 Dec 2026:
//
//   1. Only the provider says a key is out of requests. A number someone typed
//      in the "requests a day" box is an estimate for the dashboard and never
//      stops a key: an estimate that ran out used to skip a working key for the
//      rest of the day, and nothing could clear it, which is what kept the app
//      saying "The AI is busy" for hours while the researcher's own allowance
//      read 25 of 25. The only counts that stop a key are the provider's own
//      refusal (a daily quota error) and a limit the owner set on purpose.
//   2. Every stop is temporary and heals itself. A short refusal rests the key
//      for the time the provider asks (a minute by default); a daily quota
//      rests it until the provider's day starts again; a key the provider
//      refuses is asked again after a cooldown, never dropped for good.
//
// Keys live in Firestore aiKeys/{id}, which the rules close to every app user;
// only the functions read them. The browser only ever sees a masked key.

export const PROVIDERS = ['gemini', 'groq'];

// Typical free-tier requests a day for one key. Used for the dashboard's
// estimate and to read a paid key from its behaviour; never to stop a key.
export const FREE_DAILY_REQUESTS = { gemini: 250, groq: 1000 };

export const BUILTIN_ID = { gemini: 'builtin-gemini', groq: 'builtin-groq' };
export const isBuiltin = (id) => id === BUILTIN_ID.gemini || id === BUILTIN_ID.groq;

// How long a key rests after the provider says "too many requests" for a minute.
export const MINUTE_REST_MS = 65 * 1000;
// The longest a short refusal rests a key before it is tried again.
export const LONG_REST_MS = 60 * 60 * 1000;
// A key the provider refuses (a wrong or switched-off key) is asked again after
// this long, doubling with each refusal up to MAX_BACKOFF_MS: a refusal can be
// a passing state at the provider, and a key that works again comes back
// without anyone pressing Test. Nothing here is ever permanent.
export const REJECTED_COOLDOWN_MS = 30 * 60 * 1000;
export const MAX_BACKOFF_MS = 6 * 60 * 60 * 1000;

/** A cooldown that doubles with each refusal and stops at MAX_BACKOFF_MS. */
export const backoff = (base, tries = 1) => Math.min(base * (2 ** Math.max(0, (Number(tries) || 1) - 1)), MAX_BACKOFF_MS);

/** "AIza…X1y2": enough to tell keys apart, never enough to use one. */
export function maskKey(key) {
  const k = String(key || '').replace(/\s+/g, '');
  if (!k) return '';
  if (k.length <= 10) return `…${k.slice(-2)}`;
  return `${k.slice(0, 4)}…${k.slice(-4)}`;
}

/**
 * A pasted key without the stray spaces or line breaks a copy can carry.
 * Everything inside is removed too: a key copied out of a page can arrive with
 * a space or a newline in the middle, and that is the whole key, not a wrong one.
 */
export const cleanKey = (s) => String(s || '').replace(/\s+/g, '');

/**
 * What is wrong with a pasted key before it is sent, or '' when it can go.
 * Deliberately not a shape or prefix test (owner's review, 18 Dec 2026): the
 * app cannot know what a provider's keys look like this month, and deciding it
 * here refused keys the provider would have taken. Only a missing key and an
 * impossible length are refused; everything else is the provider's answer.
 */
export function keyProblem(provider, key) {
  const k = cleanKey(key);
  if (!PROVIDERS.includes(provider)) return 'Choose Gemini or Groq.';
  if (!k) return 'Paste the key.';
  if (k.length > 512) return 'That is too long to be a key.';
  return '';
}

/** A key record as saved, with bad values put right. */
export function cleanEntry(raw = {}) {
  const provider = PROVIDERS.includes(raw.provider) ? raw.provider : 'gemini';
  const limit = Number(raw.dailyLimit);
  return {
    provider,
    label: String(raw.label || '').trim().slice(0, 60),
    // The Google Cloud project a Gemini key belongs to, as the owner names it.
    // Rate limits are per project, not per key: keys sharing one project share
    // one quota, and a second key there adds no capacity (Google's rate-limit
    // documentation, checked 18 Dec 2026).
    project: String(raw.project || '').trim().slice(0, 60),
    // Free or paid, as the owner says it is. Empty means he has not said, and
    // the dashboard shows what the provider's behaviour suggests instead,
    // marked as inferred (18 Dec 2026).
    plan: ['free', 'paid'].includes(raw.plan) ? raw.plan : '',
    planSetAt: Number(raw.planSetAt) || 0,
    on: raw.on !== false,
    dailyLimit: Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : null,
    restUntil: Number(raw.restUntil) || 0,
    exhaustedUntil: Number(raw.exhaustedUntil) || 0,
    rejected: raw.rejected === true,
    rejectedUntil: Number(raw.rejectedUntil) || 0,
    lastError: String(raw.lastError || '').slice(0, 200),
    lastErrorAt: Number(raw.lastErrorAt) || 0,
    lastOkAt: Number(raw.lastOkAt) || 0,
    // A removed key keeps its record so the usage ledger can still name it:
    // `deleted` takes it out of the pool and off the trial order, and its history
    // stays readable (18 Dec 2026).
    deleted: raw.deleted === true,
    deletedAt: Number(raw.deletedAt) || 0,
    replacedAt: Number(raw.replacedAt) || 0,
    replacements: Number(raw.replacements) || 0,
    lastUsedAt: Number(raw.lastUsedAt) || 0,
    lastModel: String(raw.lastModel || '').slice(0, 80),
    fails: Number(raw.fails) || 0,
    rests: Number(raw.rests) || 0,
    // What this key's own record says about its tier, so the dashboard can show
    // the evidence and the meter can follow it when the owner has not said.
    tier: raw.tier && typeof raw.tier === 'object' && ['free', 'paid'].includes(raw.tier.verdict)
      ? { verdict: raw.tier.verdict, why: String(raw.tier.why || '').slice(0, 240), at: Number(raw.tier.at) || 0 }
      : null,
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
 * marked as an estimate. An estimate is for the dashboard only.
 */
export function remainingToday(entry, usage = {}) {
  const used = Number(usage.requests) || 0;
  // A paid key is not on the free allowance, so there is no cap to show and
  // nothing to run out of: only the provider's own limit applies. A key the
  // owner has not marked but whose own record shows it past the free tier is
  // shown the same way, marked as inferred, so the row never says paid and
  // draws a free allowance at the same time (18 Dec 2026).
  if (entry?.plan === 'paid') return { used, limit: null, left: null, paid: true, inferred: false, estimated: false, source: 'paid' };
  if (!entry?.plan && entry?.tier?.verdict === 'paid') return { used, limit: null, left: null, paid: true, inferred: true, estimated: false, source: 'paid' };
  const { limit, source } = dailyLimitOf(entry, usage);
  if (entry?.provider === 'groq' && Number.isFinite(Number(usage.providerLeft)) && usage.providerLeft !== null && usage.providerLeft !== undefined && !entry?.dailyLimit) {
    const left = Math.max(0, Number(usage.providerLeft));
    return { used, limit, left, estimated: false, source: 'provider' };
  }
  return { used, limit, left: Math.max(0, limit - used), estimated: true, source };
}

/**
 * Why a key is not being used right now, or 'ready'.
 *   off        switched off by the owner
 *   resting    refused for a short while; it is tried again at restUntil
 *   exhausted  the provider said its day is used up; it comes back at exhaustedUntil
 *   rejected   the provider refused the key itself; it is asked again at rejectedUntil
 * A record saved before this existed has rejected: true and no date: it counts
 * as ready, so a key that was stuck refused for ever gets one more try.
 */
export function keyState(entry, now = Date.now()) {
  if (entry?.deleted) return 'deleted';
  if (!entry?.on) return 'off';
  if ((Number(entry.restUntil) || 0) > now) return 'resting';
  if ((Number(entry.exhaustedUntil) || 0) > now) return 'exhausted';
  if (entry.rejected && (Number(entry.rejectedUntil) || 0) > now) return 'rejected';
  return 'ready';
}

/** Has the owner's own daily limit been reached on this key? The one count that stops a key. */
export const capped = (entry, usage = {}) => Boolean(entry?.dailyLimit) && entry?.plan !== 'paid' && (Number(usage.requests) || 0) >= entry.dailyLimit;

/**
 * The health of one key, as the dashboard shows it, with the evidence behind it:
 *   working    it answered, and nothing has refused it since
 *   cooling    a short refusal; it is tried again at retryAt
 *   exhausted  the provider said its day is used up; back at retryAt
 *   refused    the provider refused the key; asked again at retryAt
 *   capped     the owner's own daily limit is reached; back at retryAt
 *   untested   it has never been asked
 *   off        switched off by the owner
 * Returns { health, retryAt, why, evidence, lastUsedAt, lastOkAt, lastError }.
 */
export function keyHealth(entry, usage = {}, now = Date.now()) {
  const state = keyState(entry, now);
  const day = nextDailyReset(now);
  const lastUsedAt = Number(entry?.lastUsedAt) || 0;
  const lastOkAt = Number(entry?.lastOkAt) || 0;
  const lastError = String(entry?.lastError || '');
  const base = { lastUsedAt, lastOkAt, lastError, retryAt: 0 };
  if (state === 'deleted') return { ...base, health: 'removed', why: 'Removed from the pool. Its history is kept.' };
  if (state === 'off') return { ...base, health: 'off', why: 'Switched off.' };
  if (state === 'resting') return { ...base, health: 'cooling', retryAt: Number(entry.restUntil) || 0, why: 'Cooling down after a refusal from the provider.' };
  if (state === 'exhausted') return { ...base, health: 'exhausted', retryAt: Number(entry.exhaustedUntil) || day, why: 'The provider says this key has used its requests for today.' };
  if (state === 'rejected') return { ...base, health: 'refused', retryAt: Number(entry.rejectedUntil) || 0, why: lastError || 'The provider refused this key.' };
  if (capped(entry, usage)) return { ...base, health: 'capped', retryAt: day, why: `Stopped at the daily limit you set (${entry.dailyLimit}).` };
  if (!lastUsedAt && !lastOkAt && !lastError) return { ...base, health: 'untested', why: 'Not asked yet.' };
  return { ...base, health: 'working', why: lastOkAt ? 'Answering.' : 'Not refused since it was added.' };
}

/**
 * The plain reason a key is skipped, for the dashboard and for the message a
 * researcher sees: { state, code, retryAt, why }. code is one of off, resting,
 * exhausted, rejected, capped, ready. retryAt is when it will be tried again.
 */
export function skipReason(entry, usage = {}, now = Date.now()) {
  const state = keyState(entry, now);
  const day = nextDailyReset(now);
  if (state === 'deleted') return { state, code: 'deleted', retryAt: 0, why: 'Removed from the pool.' };
  if (state === 'off') return { state, code: 'off', retryAt: 0, why: 'Switched off.' };
  if (state === 'resting') return { state, code: 'resting', retryAt: Number(entry.restUntil) || 0, why: 'Resting after the provider refused a request.' };
  if (state === 'exhausted') return { state, code: 'exhausted', retryAt: Number(entry.exhaustedUntil) || day, why: 'The provider says this key has used its requests for today.' };
  if (state === 'rejected') return { state, code: 'rejected', retryAt: Number(entry.rejectedUntil) || 0, why: 'The provider refused this key. It is asked again after a while.' };
  if (capped(entry, usage)) return { state: 'capped', code: 'capped', retryAt: day, why: `Stopped at the daily limit you set (${entry.dailyLimit}).` };
  return { state: 'ready', code: 'ready', retryAt: 0, why: '' };
}

/**
 * The keys to try for one provider, in a fixed order that does not depend on
 * the order Firestore happened to return:
 *   1. keys proven to work (they answered before)
 *   2. keys never asked (untested)
 *   3. keys that failed before but are ready again
 * and inside each group, the one used longest ago goes first, so load spreads
 * instead of hammering the first key; ties go to the most room left, then id.
 * A key whose estimate ran out is still tried: only the provider can say.
 * The built-in key from the secret store always comes last.
 */
export function keyOrder(provider, keys = [], usage = {}, now = Date.now(), builtin = { on: true, has: true }) {
  const rank = (k) => (Number(k.lastOkAt) ? 0 : (!k.lastUsedAt && !k.lastErrorAt ? 1 : 2));
  // Free before unset before paid: a proven paid key is not spent while a free
  // one that is proven too can answer. Proven-before-untested still comes first,
  // so marking a key paid never sends a request to an untried key (18 Dec 2026).
  const planRank = (k) => (k.plan === 'free' ? 0 : k.plan === 'paid' ? 2 : 1);
  const room = (r) => (r?.limit ? r.left / r.limit : 0);
  const ready = keys
    .filter((k) => k.provider === provider && !isBuiltin(k.id) && !k.deleted && keyState(k, now) === 'ready' && !capped(k, usage[k.id]))
    .map((k) => ({ k, r: remainingToday(k, usage[k.id]) }))
    .sort((a, b) => rank(a.k) - rank(b.k)
      || planRank(a.k) - planRank(b.k)
      || (Number(a.k.lastUsedAt) || 0) - (Number(b.k.lastUsedAt) || 0)
      || room(b.r) - room(a.r)
      || String(a.k.id).localeCompare(String(b.k.id)))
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

/** The provider's own retry delay, in seconds: a header, or Gemini's RetryInfo in the body. */
export function retryDelaySeconds(info = {}) {
  const header = Number(info.retryAfter);
  if (Number.isFinite(header) && header > 0) return header;
  const body = String(info.body || '');
  const m = /"?retryDelay"?\s*:\s*"?(\d+(?:\.\d+)?)s/i.exec(body);
  return m ? Number(m[1]) : 0;
}

/**
 * How long a key rests after a refusal, and in which way, with backoff.
 *   { restUntil, exhaustedUntil, rejectedUntil }
 * A daily quota rests it until the provider's day starts again; a per-minute
 * one for the time the provider asks (a minute by default), doubling with each
 * refusal in a row up to an hour; a refused key for a cooldown that doubles up
 * to six hours, then it is asked again. `tries` is the run of refusals so far.
 */
export function restAfter(info = {}, now = Date.now(), tries = 1) {
  const out = { restUntil: 0, exhaustedUntil: 0, rejectedUntil: 0 };
  if (info.rejected) {
    out.rejectedUntil = now + backoff(REJECTED_COOLDOWN_MS, tries);
    return out;
  }
  if (info.status === 429 || info.status === 503) {
    if (info.daily) { out.exhaustedUntil = nextDailyReset(now); return out; }
    const s = retryDelaySeconds(info);
    const base = s > 0 ? s * 1000 : MINUTE_REST_MS;
    out.restUntil = now + Math.min(base * (2 ** Math.max(0, (Number(tries) || 1) - 1)), LONG_REST_MS);
    return out;
  }
  if (info.status >= 500 || info.network) { out.restUntil = now + backoff(MINUTE_REST_MS, tries); return out; }
  return out;
}

/** A refusal that means the key itself is wrong or switched off at the provider. */
export const isKeyRejected = (status) => status === 400 || status === 401 || status === 403;

/** Does Gemini's 429 body speak of a daily limit? */
export const geminiDaily = (body) => /per ?day|PerDay|daily/i.test(String(body || ''));

/** Gemini's quota id from a refusal body, such as GenerateRequestsPerDayPerProjectPerModel-FreeTier. */
export function geminiQuotaId(body) {
  const text = String(body || '');
  const m = /"quotaId"\s*:\s*"([^"]+)"/.exec(text) || /"quotaMetric"\s*:\s*"([^"]+)"/.exec(text);
  return m ? m[1] : '';
}

/** Groq's rate-limit headers, as numbers (or null when a header is missing). */
export function groqHeaders(get) {
  const n = (h) => { const v = get(h); const x = v == null || v === '' ? NaN : Number(v); return Number.isFinite(x) ? x : null; };
  return {
    providerLimit: n('x-ratelimit-limit-requests'),
    providerLeft: n('x-ratelimit-remaining-requests'),
    tokensLeftMinute: n('x-ratelimit-remaining-tokens'),
  };
}

// ---------- paid or free, from what the key does ----------
// Never from a label someone typed. A key is read as:
//   paid          it served more requests in one provider day than the free
//                 tier allows, or the provider itself reports a daily limit
//                 above the free tier for it
//   free          the provider refused it on a quota that names the free tier,
//                 so this key is on the free tier
//   undetermined  nothing yet says either way
// The evidence is kept with the verdict and shown next to it.

const DAY_MS = 86400000;

/** What a key's own behaviour says about its tier: { verdict, why, at } or null. */
export function tierFrom({ provider, usage = {}, limits = {}, quotaId = '', now = Date.now() } = {}) {
  const free = FREE_DAILY_REQUESTS[provider] || 0;
  const day = new Date(now).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  if (quotaId && /free/i.test(quotaId)) {
    return { verdict: 'free', why: `The provider refused it on its free-tier quota (${quotaId}) on ${day}.`, at: now };
  }
  const served = Number(usage.requests) || 0;
  if (free && served > free) {
    return { verdict: 'paid', why: `${served.toLocaleString('en-US')} requests served on ${day}, past the free tier's ${free.toLocaleString('en-US')} a day.`, at: now };
  }
  const providerLimit = Number(limits?.providerLimit ?? usage.providerLimit);
  if (free && Number.isFinite(providerLimit) && providerLimit > free) {
    return { verdict: 'paid', why: `The provider reports a daily limit of ${providerLimit.toLocaleString('en-US')} for this key; the free tier allows ${free.toLocaleString('en-US')}.`, at: now };
  }
  return null;
}

/** Keep a stronger verdict: paid or free stays until the other is proven. */
export function keepTier(prev, next) {
  if (!next?.verdict) return prev || null;
  if (!prev?.verdict || prev.verdict === 'undetermined') return next;
  if (prev.verdict === next.verdict) return { ...prev, why: next.why || prev.why, at: next.at || prev.at };
  return prev;
}

// ---------- one quota per project ----------
/**
 * Keys that share one provider quota. Google's rate limits are per project and
 * per model, not per key, so two keys from the same Cloud project do not double
 * anything: the project is the unit that runs out. Keys carry a project name the
 * owner sets; a key with no project name stands alone, because nothing says it
 * shares a quota with another.
 *
 * Returns { list, forKey, effective, effectiveUsage }:
 *   list            one row per project: { project, label, ids, used, cap, exhaustedUntil, shared }
 *   effective(k)    the key as the pool should see it: a project's exhaustion counts for each of its keys
 *   effectiveUsage  today's requests for the key's project, which an owner-set daily limit counts against
 */
export function projectGroups(keys = [], usage = {}) {
  const map = new Map();
  for (const k of keys) {
    const project = String(k.project || '').trim();
    // Grouped per provider too: a project name on Gemini says nothing about Groq.
    const id = project ? `project:${k.provider}:${project}` : `key:${k.id}`;
    const g = map.get(id) || { project, provider: k.provider, label: project || (k.label || k.id), ids: [], used: 0, cap: 0, exhaustedUntil: 0, shared: false };
    g.ids.push(k.id);
    g.used += Number(usage[k.id]?.requests) || 0;
    g.exhaustedUntil = Math.max(g.exhaustedUntil, Number(k.exhaustedUntil) || 0);
    if (k.dailyLimit) g.cap = g.cap ? Math.min(g.cap, k.dailyLimit) : k.dailyLimit;
    g.shared = g.ids.length > 1;
    map.set(id, g);
  }
  const list = [...map.values()];
  const byKey = new Map();
  for (const g of list) for (const id of g.ids) byKey.set(id, g);
  return {
    list,
    forKey: (id) => byKey.get(id) || { project: '', used: 0, cap: 0, exhaustedUntil: 0, shared: false, ids: [] },
    effective: (k) => {
      const g = byKey.get(k.id);
      return g && g.project ? { ...k, exhaustedUntil: Math.max(Number(k.exhaustedUntil) || 0, g.exhaustedUntil) } : k;
    },
    effectiveUsage: (k, u = {}) => {
      const g = byKey.get(k.id);
      return g && g.project ? { ...u, requests: g.used } : u;
    },
  };
}

// ---------- why the pool cannot answer ----------
// One reason, in plain words, instead of a single "busy": what each key is
// doing and when the next one comes back. The client turns this into the
// researcher's language (src/lib/ai.js).

/**
 * What to say when no key in the pool could be used. `keys` is every pool key
 * for the providers being tried, `usage` today's figures.
 * Returns { code, retryAt, keys: [{ id, provider, label, state, code, retryAt, why }] }.
 * code is one of: no-keys, off, resting, exhausted, rejected, capped, mixed.
 */
export function poolProblem(keys = [], usage = {}, now = Date.now(), { providers = PROVIDERS, builtin = {} } = {}) {
  const rows = [];
  for (const provider of providers) {
    for (const k of keys.filter((x) => x.provider === provider && !isBuiltin(x.id))) {
      rows.push({ id: k.id, provider, label: k.label || '', ...skipReason(k, usage[k.id], now) });
    }
    const b = builtin[provider];
    if (b && b.has) {
      const entry = { ...cleanEntry({ provider }), ...(b.entry || {}), id: BUILTIN_ID[provider] };
      rows.push({ id: BUILTIN_ID[provider], provider, label: 'Built-in key', ...skipReason(entry, usage[BUILTIN_ID[provider]], now) });
    }
  }
  if (!rows.length) return { code: 'no-keys', retryAt: 0, keys: [] };
  const codes = new Set(rows.map((r) => r.code));
  const soon = rows.map((r) => r.retryAt).filter((t) => t > now).sort((a, b) => a - b);
  const retryAt = soon.length ? soon[0] : 0;
  let code = 'mixed';
  if (codes.size === 1) [code] = [...codes];
  else if (codes.has('exhausted')) code = 'exhausted';
  else if (codes.has('resting')) code = 'resting';
  else if (codes.has('rejected')) code = 'rejected';
  return { code, retryAt, keys: rows };
}

/** The soonest moment any key in these providers could serve again, or 0. */
export function soonestRetry(keys = [], usage = {}, now = Date.now(), providers = PROVIDERS) {
  let soon = 0;
  for (const k of keys) {
    if (!providers.includes(k.provider)) continue;
    const r = skipReason(k, usage[k.id], now);
    if (r.code === 'ready') return now;
    if (r.retryAt > now && (!soon || r.retryAt < soon)) soon = r.retryAt;
  }
  return soon;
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

/**
 * Who used the pool, with the uids that no longer have a profile folded together
 * (18 Dec 2026). The ledger keeps a uid for every caller, but a uid whose profile
 * is gone is not a person to show seven times over: the deploy check leaves one
 * per run, and the screen called each of them "Removed account", naming a
 * deletion that never happened.
 *
 * rows: [{ uid, requests, tokens }]; people: uid -> { name, email }.
 * Returns at most `max` rows, largest first, each with kind:
 *   person   a profile with a name or an email
 *   check    a uid the deploy check gave itself (ci-smoke-<run>), folded into one row
 *   unknown  no profile and no way to say who it was, folded into one row
 * A folded row carries count, and its requests and tokens are the sum.
 */
export function groupTopUsers(rows = [], people = {}, max = 10) {
  const by = new Map();
  for (const r of rows) {
    if (!r?.uid) continue;
    const cur = by.get(r.uid) || { uid: r.uid, requests: 0, tokens: 0 };
    cur.requests += Number(r.requests) || 0;
    cur.tokens += Number(r.tokens) || 0;
    by.set(r.uid, cur);
  }
  const peopleRows = [];
  const checks = [];
  const unknown = [];
  for (const r of by.values()) {
    if (!r.requests) continue;
    const p = people[r.uid] || {};
    if (p.name || p.email) peopleRows.push({ ...r, name: p.name || '', email: p.email || '', kind: 'person', count: 1 });
    else if (/^ci-smoke-/i.test(r.uid)) checks.push(r);
    else unknown.push(r);
  }
  const fold = (list, kind) => (list.length ? [{
    uid: kind,
    name: '',
    email: '',
    kind,
    count: list.length,
    requests: list.reduce((s, r) => s + r.requests, 0),
    tokens: list.reduce((s, r) => s + r.tokens, 0),
  }] : []);
  const all = [...peopleRows, ...fold(checks, 'check'), ...fold(unknown, 'unknown')];
  const total = all.reduce((s, r) => s + r.requests, 0) || 1;
  return all
    .sort((a, b) => b.requests - a.requests || b.tokens - a.tokens)
    .slice(0, max)
    .map((r) => ({ ...r, share: Math.round((r.requests / total) * 1000) / 10 }));
}

/**
 * Totals for the summary tiles. The daily room is counted per provider project,
 * not per key, because keys from one project share one quota: two keys there do
 * not make twice the room (18 Dec 2026). A project's room is the largest any of
 * its ready keys reports.
 */
export function poolSummary(keys = [], usage = {}, now = Date.now()) {
  const out = {};
  for (const p of PROVIDERS) {
    const mine = keys.filter((k) => k.provider === p);
    let used = 0; let left = 0; let limit = 0; let estimated = false; let ready = 0;
    for (const k of mine) {
      const r = remainingToday(k, usage[k.id]);
      used += r.used;
      if (keyState(k, now) === 'ready') ready += 1;
    }
    const groups = projectGroups(mine, usage);
    let counted = 0;
    for (const group of groups.list) {
      const readyKeys = group.ids.map((id) => mine.find((k) => k.id === id)).filter((k) => k && keyState(k, now) === 'ready');
      if (!readyKeys.length) continue;
      counted += 1;
      // A project's room is its limit less everything the project has used today,
      // not the sum of what each key thinks it has left.
      const rooms = readyKeys.map((k) => remainingToday(k, groups.effectiveUsage(k, usage[k.id])));
      limit += Math.max(...rooms.map((r) => r.limit || 0));
      left += Math.max(...rooms.map((r) => r.left || 0));
      if (rooms.some((r) => r.estimated)) estimated = true;
    }
    out[p] = { keys: mine.length, ready, used, left, limit, estimated, projects: counted };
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
  for (let i = 0; i < n; i += 1) out.push(keyDay(new Date(now - i * DAY_MS)));
  return [...new Set(out)];
}
