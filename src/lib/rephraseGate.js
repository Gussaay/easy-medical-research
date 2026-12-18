// Should this passage be reworded at all?
//
// Most paragraphs a writer asks about have nothing to reword: no phrase repeats,
// so there is nothing a paraphrase would fix. Asking a model anyway costs a call
// and invites a change nobody needed. The gate answers first, and the screen says
// the passage was left as it is and why (owner, 19 Dec 2026).
//
// The signal is repetition: a phrase of MIN_WORDS words or more that appears at
// least twice. Nothing about style, tone or "quality" is judged here, because
// that is a judgement and this layer only counts.

export const MIN_WORDS = 4;
export const MIN_COUNT = 2;

const words = (text) => (String(text || '').toLowerCase().match(/[a-z0-9']+/g) || []);

/** Phrases of MIN_WORDS words or more that appear more than once, longest first. */
export function repeatedPhrases(text, { minWords = MIN_WORDS, minCount = MIN_COUNT } = {}) {
  const list = words(text);
  const counts = new Map();
  for (let size = minWords; size <= Math.min(12, list.length); size += 1) {
    for (let i = 0; i + size <= list.length; i += 1) {
      const phrase = list.slice(i, i + size).join(' ');
      counts.set(phrase, (counts.get(phrase) || 0) + 1);
    }
  }
  const repeated = [...counts.entries()].filter(([, n]) => n >= minCount).map(([phrase]) => phrase);
  // Keep the longest phrases only: "the number did not move" already covers
  // "number did not move", and the screen should not list both.
  return repeated
    .filter((p) => !repeated.some((other) => other !== p && other.includes(p)))
    .sort((a, b) => b.length - a.length)
    .slice(0, 6);
}

/**
 * Whether to call a model for this passage.
 * { call: false, why, repeated } means: leave it as it is and say why.
 */
export function shouldRephrase(text, opts = {}) {
  const body = String(text || '').trim();
  if (body.split(/\s+/).filter(Boolean).length < MIN_WORDS) {
    return { call: false, why: 'too-short', repeated: [], reason: 'The passage is shorter than four words, so there is nothing to reword.' };
  }
  const repeated = repeatedPhrases(body, opts);
  if (!repeated.length) {
    return { call: false, why: 'no-repetition', repeated: [], reason: 'No phrase repeats in this passage, so it was left exactly as you wrote it.' };
  }
  return { call: true, why: 'repetition', repeated, reason: '' };
}
