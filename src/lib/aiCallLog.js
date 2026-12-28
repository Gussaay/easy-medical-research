// The AI call log: one small entry per call, so the router can be judged on what
// actually happened instead of on what we assumed.
//
// Each entry is { at, task, capability, provider, model, chars, ms, ok, accepted }.
// 'accepted' is true or false only when the caller said so (a JSON answer that
// parsed, a result the person kept); otherwise it stays undefined and the
// ranking treats it as unjudged.
//
// The log is capped hard: the last MAX_ENTRIES entries live on the device and in
// one Firestore document per person (aiCalls/{uid}), so a busy day cannot grow it
// without bound and a call never costs more than one small write.
import { getStore, setStore } from './store.js';

export const CALL_LOG_KEY = 'aiCallLog';
export const MAX_ENTRIES = 100;

/** The last `max` entries, newest last. */
export function cap(entries, max = MAX_ENTRIES) {
  const list = Array.isArray(entries) ? entries.filter(Boolean) : [];
  return list.length <= max ? list : list.slice(list.length - max);
}

/** A log with one more entry on the end, capped. */
export const addEntry = (entries, entry, max = MAX_ENTRIES) => cap([...(Array.isArray(entries) ? entries : []), entry], max);

/** Counts per capability and per model, for the report and for ranking. */
export function summarize(entries = []) {
  const byCapability = {};
  const byModel = {};
  for (const e of Array.isArray(entries) ? entries : []) {
    if (!e) continue;
    const c = byCapability[e.capability] || (byCapability[e.capability] = { calls: 0, ok: 0, failed: 0, accepted: 0, rejected: 0, chars: 0, ms: 0 });
    c.calls += 1;
    c.chars += Number(e.chars) || 0;
    c.ms += Number(e.ms) || 0;
    if (e.ok) c.ok += 1; else c.failed += 1;
    if (e.accepted === true) c.accepted += 1;
    if (e.accepted === false) c.rejected += 1;
    const m = byModel[e.model || e.provider || '?'] || (byModel[e.model || e.provider || '?'] = { calls: 0, ok: 0, accepted: 0, rejected: 0 });
    m.calls += 1;
    if (e.ok) m.ok += 1;
    if (e.accepted === true) m.accepted += 1;
    if (e.accepted === false) m.rejected += 1;
  }
  return { total: (Array.isArray(entries) ? entries : []).filter(Boolean).length, byCapability, byModel };
}

/** The entries kept on this device. */
export const readCallLog = () => {
  const kept = getStore(CALL_LOG_KEY, []);
  return Array.isArray(kept) ? kept : [];
};

/** One call, recorded locally and (when signed in) in the person's own document. */
export function recordCall(entry) {
  const withTime = { at: new Date().toISOString(), ...entry };
  const next = addEntry(readCallLog(), withTime);
  setStore(CALL_LOG_KEY, next);
  // Node/offline tests and non-browser contexts must not initialise Firebase.
  if (typeof window !== 'undefined') import('./cloud.js')
    .then((m) => (typeof m.saveAiCalls === 'function' ? m.saveAiCalls(next) : null))
    .catch(() => { /* the log is a nicety: a failed write never breaks a call */ });
  return withTime;
}

/**
 * Mark the newest entry accepted or rejected. Call sites that can tell (the
 * answer parsed, the person kept the result) call this; the rest leave it unjudged.
 */
export function logAcceptance(ok) {
  const entries = readCallLog();
  if (!entries.length) return false;
  const next = [...entries];
  next[next.length - 1] = { ...next[next.length - 1], accepted: Boolean(ok) };
  setStore(CALL_LOG_KEY, next);
  // Node/offline tests and non-browser contexts must not initialise Firebase.
  if (typeof window !== 'undefined') import('./cloud.js')
    .then((m) => (typeof m.saveAiCalls === 'function' ? m.saveAiCalls(next) : null))
    .catch(() => {});
  return true;
}
