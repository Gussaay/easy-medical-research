// v2: the answer cache, keyed by the question.
//
// The same question asked again is served from Firestore instead of paying for
// retrieval and generation twice. The key carries everything that could change
// the answer, so a cached answer is never served as another library's or another
// model's:
//
//   the normalised question, the corpus version, the tier, the pinned model,
//   and the cache format version (bump it when the answer shape changes).
//
// The normalisation is the one tiers.js already uses for shared questions, so
// "What dose?" and "what dose" are the same question.
import { createHash } from 'node:crypto';
import { cacheText } from './tiers.js';

// v3 (21 Dec 2026): answers carry each sentence's passage and the unsupported count.
export const CACHE_VERSION = 'v3';
export const CACHE_TTL_DAYS = 30;

/** The Firestore document id of one cached answer. */
export function cacheKey(question, { library = '', tier = 1, model = '', version = CACHE_VERSION } = {}) {
  return createHash('sha256').update(`${cacheText(question)}|${library}|${tier}|${model}|${version}`).digest('hex');
}

/** Is a cached answer still usable? A missing timestamp is treated as fresh (older docs). */
export function cacheFresh(at, { now = Date.now(), days = CACHE_TTL_DAYS } = {}) {
  if (!at) return true;
  const t = at instanceof Date ? at.getTime()
    : typeof at === 'number' ? at
      : Number(at?.toMillis?.() ?? (at?.seconds ? at.seconds * 1000 : NaN));
  if (!Number.isFinite(t) || t <= 0) return true;
  return now - t < days * 24 * 60 * 60 * 1000;
}
