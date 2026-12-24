// The writing gateway: one place that decides which key answers a writing
// task, holds a key while a call is out, rests it after a refusal, and moves on
// to the next key only in the order the rules allow. Plain helpers with no
// imports from Firebase, so the app's own tests (node --test src/lib/*.test.js)
// run them, like aiCore.js and keyPool.js beside it.
//
// It sits beside the shared key pool (keyPool.js), not in its place, and uses
// the same rests: a refusal for the minute rests a key for the time the
// provider asks or MINUTE_REST_MS, and repeated errors back off with the same
// doubling up to MAX_BACKOFF_MS. Nothing here is permanent.
//
// Three rules from Dr Qusay's review of the writing pipeline (22 Dec 2026):
//   1. Private material never goes to a free key. A researcher's unpublished
//      results, their data, their manuscript and the books in a library are
//      private: free-tier content is used to improve the provider's products,
//      paid content is not. A private task that has no paid key waits; it is
//      never sent to a free key to get it done.
//   2. Failover goes from free to paid, never across several free keys. One
//      free key may be tried for public material; after it, only paid keys.
//      Spreading one task over many free keys to get round each key's limit is
//      not done.
//   3. A key is reserved before the call and released after it, so two calls
//      never count on the same room, and a 429 rests the key before anything
//      else is asked of it.
// Detailed quota accounting (tokens left per key per day) is left out on
// purpose for now; the rests and the reservation are enough at this size.

import { MINUTE_REST_MS, backoff } from './keyPool.js';

export const KEY_CLASSES = ['free', 'paid'];

/** How long a key rests after this many errors in a row that were not a 429. */
export const ERROR_REST_MS = 30 * 1000;

/** A clean key record: { id, provider, cls }, or null when it cannot be used. */
export function gatewayKey(raw = {}) {
  const id = String(raw.id || '').trim();
  const provider = String(raw.provider || '').trim();
  const cls = KEY_CLASSES.includes(raw.cls) ? raw.cls : 'free';
  if (!id || !provider) return null;
  return { id, provider, cls };
}

/** A fresh state for one key. */
const blank = () => ({ busy: 0, restUntil: 0, errors: 0, calls: 0, last: '' });

/** The state of every key, created on first sight. Pure: returns a new object. */
export function withKey(state = {}, id) {
  return state[id] ? state : { ...state, [id]: blank() };
}

/** Whether a key can take a call now, and why not. */
export function keyReady(state = {}, id, now = Date.now(), { concurrency = 1 } = {}) {
  const s = state[id] || blank();
  if (s.restUntil > now) return { ok: false, why: 'resting', until: s.restUntil };
  if (s.busy >= concurrency) return { ok: false, why: 'busy' };
  return { ok: true, why: '' };
}

/**
 * Rule 1 (paid keys only for private material) is switched off for now. Dr Qusay, 23 Dec
 * 2026: "For making AI paid only for thesis this now not applicable. Later on we can decide.
 * Now we work in both free or paid depending on account." Each account's own keys decide:
 * one free key if the account has one, then its paid keys. Set this to true to bring the
 * rule back; the tests check both settings.
 */
export const PAID_ONLY_PRIVATE = false;

/**
 * The keys a task may use, in the order to try them.
 * `task` is { provider, private }, `keys` the gateway keys.
 * At most one free key, then the paid keys. With paidOnly, a private task gets paid keys only.
 */
export function keyLine(task = {}, keys = [], { paidOnly = PAID_ONLY_PRIVATE } = {}) {
  const usable = keys.map(gatewayKey).filter(Boolean).filter((k) => !task.provider || k.provider === task.provider);
  const paid = usable.filter((k) => k.cls === 'paid');
  if (task.private && paidOnly) return paid;
  const free = usable.filter((k) => k.cls === 'free');
  return [...free.slice(0, 1), ...paid];
}

/** Why a task cannot go out at all, or '' when it can. */
export function lineProblem(task = {}, keys = [], { paidOnly = PAID_ONLY_PRIVATE } = {}) {
  if (keyLine(task, keys, { paidOnly }).length) return '';
  return task.private && paidOnly ? 'no-paid-key-for-private' : 'no-key';
}

/** Reserve a key before the call. Returns { state, ok, why }. */
export function reserve(state = {}, id, now = Date.now(), opts = {}) {
  const next = withKey(state, id);
  const ready = keyReady(next, id, now, opts);
  if (!ready.ok) return { state: next, ok: false, why: ready.why, until: ready.until };
  const s = next[id];
  return { state: { ...next, [id]: { ...s, busy: s.busy + 1, calls: s.calls + 1 } }, ok: true, why: '' };
}

/**
 * Release a key after the call, with what happened.
 * outcome: 'ok' | 'rate' (a 429) | 'error' (anything else that failed).
 * `retryAfterMs` is the provider's own word on how long to wait, when it gave one.
 */
export function release(state = {}, id, outcome = 'ok', now = Date.now(), retryAfterMs = 0) {
  const next = withKey(state, id);
  const s = next[id];
  const base = { ...s, busy: Math.max(0, s.busy - 1), last: outcome };
  if (outcome === 'ok') return { ...next, [id]: { ...base, errors: 0 } };
  const errors = s.errors + 1;
  if (outcome === 'rate') {
    const rest = retryAfterMs > 0 ? Math.min(retryAfterMs, backoff(MINUTE_REST_MS, 7)) : backoff(MINUTE_REST_MS, errors);
    return { ...next, [id]: { ...base, errors, restUntil: now + rest } };
  }
  return { ...next, [id]: { ...base, errors, restUntil: errors >= 2 ? now + backoff(ERROR_REST_MS, errors - 1) : s.restUntil } };
}

/** The provider's retry-after header, in milliseconds (seconds or an HTTP date). */
export function retryAfterMs(header, now = Date.now()) {
  const raw = String(header ?? '').trim();
  if (!raw) return 0;
  if (/^\d+(\.\d+)?$/.test(raw)) return Math.round(Number(raw) * 1000);
  const at = Date.parse(raw);
  return Number.isFinite(at) ? Math.max(0, at - now) : 0;
}

/**
 * Run one task through the gateway. `call(key)` makes the request and resolves
 * to { text, usage } or throws an error with `status` (and `retryAfter`, the
 * header). The state is kept in `box.state` so the caller can share it between
 * tasks. Returns { text, usage, key, tried } or throws the last error with
 * `tried` (which keys were asked and what each said).
 */
export async function runThrough({ task, keys, call, box = { state: {} }, now = () => Date.now(), paidOnly = PAID_ONLY_PRIVATE }) {
  const line = keyLine(task, keys, { paidOnly });
  const tried = [];
  if (!line.length) {
    const err = new Error(task.private ? 'This task holds private material and no paid key is set, so it waits.' : 'No key can take this task.');
    err.code = lineProblem(task, keys, { paidOnly });
    err.tried = tried;
    throw err;
  }
  let last = null;
  for (const key of line) {
    const r = reserve(box.state, key.id, now());
    box.state = r.state;
    if (!r.ok) { tried.push({ key: key.id, cls: key.cls, said: r.why }); continue; }
    try {
      const out = await call(key);
      box.state = release(box.state, key.id, 'ok', now());
      tried.push({ key: key.id, cls: key.cls, said: 'ok' });
      return { ...out, key, tried };
    } catch (e) {
      const rate = Number(e?.status) === 429;
      box.state = release(box.state, key.id, rate ? 'rate' : 'error', now(), rate ? retryAfterMs(e?.retryAfter, now()) : 0);
      tried.push({ key: key.id, cls: key.cls, said: rate ? 'rate' : String(e?.status || 'error') });
      last = e;
    }
  }
  const err = last || new Error('Every key that may take this task is resting.');
  err.tried = tried;
  throw err;
}
