// The paper's title in a form short enough for the top of a phone screen (Dr Qusay, 26 Dec 2026). Pure.
const SMALL = new Set(['a', 'an', 'the', 'of', 'and', 'or', 'in', 'on', 'at', 'to', 'for', 'with', 'by', 'from', 'among', 'its']);
const ACRONYM = /^[A-Z][A-Z0-9-]{1,4}[),.;:]?$/;

/** "FACTORS ASSOCIATED WITH ANAEMIA AMONG PUPILS" -> "Factors associated with anaemia among pupils". */
function calmCase(t) {
  const letters = t.replace(/[^A-Za-z]/g, '');
  if (letters.length < 12 || letters !== letters.toUpperCase()) return t;
  const low = t.toLowerCase();
  return low.charAt(0).toUpperCase() + low.slice(1);
}

/** The first part of a title that still says what the paper is about, at most `max` letters, cut between words. */
export function shortTitle(title, max = 58) {
  let t = calmCase(String(title || '').replace(/\s+/g, ' ').trim().replace(/[.:]+$/, ''));
  if (t.length <= max) return t;
  // A subtitle after a colon says how it was studied, not what.
  const main = t.split(/\s*[:–—]\s+/)[0];
  if (main.split(' ').length >= 3) t = main;
  // Then where, when and among whom.
  for (const re of [/,?\s+(?:attending|admitted to|presenting to|visiting|seen at|at|during|between|from)\s.*$/i, /,?\s+in\s+(?=[A-Z][a-z]).*$/, /,?\s+(?:among|in)\s.*$/i]) {
    if (t.length <= max) return t;
    const cut = t.replace(re, '');
    if (cut.split(' ').length >= 3) t = cut;
  }
  if (t.length <= max) return t;
  const words = [];
  for (const w of t.split(' ')) { if ([...words, w].join(' ').length > max - 1) break; words.push(w); }
  while (words.length > 2 && SMALL.has(words[words.length - 1].toLowerCase()) && !ACRONYM.test(words[words.length - 1])) words.pop();
  return `${words.join(' ').replace(/[,;(]+$/, '')}…`;
}
