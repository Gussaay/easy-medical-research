// A signal that stops a request after `ms`, also on browsers and phone web views
// that lack AbortSignal.timeout, so no check waits for ever (review 1.0.55, 19:00 round).
export function timeLimit(ms) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  if (typeof AbortController !== 'function') return undefined;
  const ctrl = new AbortController();
  setTimeout(() => ctrl.abort(), ms);
  return ctrl.signal;
}

/** The promise's answer, or `fallback` once `ms` have passed (a failure also gives `fallback`). */
export function withinTime(promise, ms, fallback) {
  let timer;
  return Promise.race([
    Promise.resolve(promise).catch(() => fallback),
    new Promise((resolve) => { timer = setTimeout(() => resolve(fallback), ms); }),
  ]).finally(() => clearTimeout(timer));
}
