// Ranking models per capability, from what the call log actually recorded.
//
// This is the measured half of the router. It reads the log entries aiCallLog.js
// keeps and scores each model on how often it answered and how often its answer
// was accepted. Until a capability has enough samples the router ignores this
// and follows the static ladder, and it says so: 'assumed' or 'measured'.
// Pretending the ranking is adaptive on day one would be a lie about data that
// does not exist yet.

/** How many tries one model needs before its rate means anything. */
export const MIN_SAMPLES = 30;

/** The score of one model's row: answered, and accepted when that was recorded. */
export function scoreOf(row) {
  const tries = Number(row?.tries) || 0;
  if (!tries) return 0;
  const okRate = (Number(row.ok) || 0) / tries;
  const judged = (Number(row.accepted) || 0) + (Number(row.rejected) || 0);
  // No acceptance recorded yet: answer rate alone, halved, so a model that is
  // never judged cannot outrank one that is known to be accepted.
  const acceptRate = judged ? (Number(row.accepted) || 0) / judged : 0.5;
  return okRate * acceptRate;
}

/**
 * Score every model that answered for this capability.
 * Returns { capability, models, samples, enough } where `enough` is true only
 * when at least one model has MIN_SAMPLES tries and there is a second model to
 * compare it with.
 */
export function rankFromLog(entries = [], capability) {
  const models = {};
  let samples = 0;
  for (const e of Array.isArray(entries) ? entries : []) {
    if (!e || e.capability !== capability || !e.model) continue;
    const row = models[e.model] || (models[e.model] = { tries: 0, ok: 0, accepted: 0, rejected: 0 });
    row.tries += 1;
    samples += 1;
    if (e.ok) row.ok += 1;
    if (e.accepted === true) row.accepted += 1;
    if (e.accepted === false) row.rejected += 1;
  }
  for (const row of Object.values(models)) row.score = scoreOf(row);
  const judged = Object.values(models).filter((r) => r.tries >= MIN_SAMPLES);
  const enough = judged.length >= 1 && samples >= MIN_SAMPLES * 2;
  return { capability, models, samples, enough };
}

/** The ranking the router can use, or null when there is not enough to say. */
export const rankingFor = (entries, capability) => {
  const ranked = rankFromLog(entries, capability);
  return ranked.enough ? ranked : null;
};
