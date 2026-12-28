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
// Preserve clinical operators, punctuation and case; only trim outside whitespace.
import { createHash } from 'node:crypto';
import { cacheText } from './tiers.js';

// v3 (21 Dec 2026): answers carry each sentence's passage and the unsupported count.
export const CACHE_VERSION = 'v5-private-exact';
export const CACHE_TTL_DAYS = 30;

/** The Firestore document id of one cached answer. */
export function cacheKey(question, { uid = '', library = '', tier = 1, model = '', version = CACHE_VERSION } = {}) {
  return createHash('sha256').update(JSON.stringify([uid, cacheText(question), library, tier, model, version])).digest('hex');
}

/** A cache entry without a valid timestamp is not usable. */
export function cacheFresh(at, { now = Date.now(), days = CACHE_TTL_DAYS } = {}) {
  if (!at) return false;
  const t = at instanceof Date ? at.getTime()
    : typeof at === 'number' ? at
      : Number(at?.toMillis?.() ?? (at?.seconds ? at.seconds * 1000 : NaN));
  if (!Number.isFinite(t) || t <= 0) return false;
  return now - t < days * 24 * 60 * 60 * 1000;
}
