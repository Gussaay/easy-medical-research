// The stock phrases the app asks a model to remove, found by rules instead.
//
// "Humanise" was spending a model call on text that often had nothing to fix.
// The list below is the same list the prompt carried (18 Dec 2026); finding a
// phrase in a string is string matching, so the rules answer first and the
// model is only asked when there is something to rewrite.

export const STOCK_PHRASES = [
  'delve', 'delving', 'furthermore', 'moreover', 'in conclusion', 'it is important to note',
  'plays a crucial role', 'play a crucial role', 'landscape', 'tapestry', 'comprehensive',
  'robust', 'leverage', 'leveraging', 'utilize', 'utilizing', 'navigate the', 'seamless',
  'pivotal', 'underscore', 'underscores', 'garner', 'intricate', 'showcase', 'groundbreaking',
  'renowned', 'holistic', 'streamline', 'empower', 'foster', 'vibrant', 'crucial',
];

/** Every stock phrase in the text, with where it appears, ignoring case. */
export function findStockPhrases(text) {
  const t = String(text || '');
  const lower = t.toLowerCase();
  const found = [];
  for (const phrase of STOCK_PHRASES) {
    let at = lower.indexOf(phrase);
    let count = 0;
    const first = at;
    while (at !== -1) { count += 1; at = lower.indexOf(phrase, at + phrase.length); }
    if (count) found.push({ phrase, count, at: first });
  }
  return found.sort((a, b) => a.at - b.at);
}

/**
 * Does this text need the model at all?
 * Returns { clean, found, why }: clean means rules found nothing to rewrite, so
 * the model is not called and the text is returned as it is.
 */
export function humanizeCheck(text) {
  const found = findStockPhrases(text);
  if (!String(text || '').trim()) return { clean: true, found: [], why: 'There is no text to rewrite.' };
  if (!found.length) return { clean: true, found: [], why: 'No stock phrases found, so nothing was sent to a model.' };
  return {
    clean: false,
    found,
    why: `${found.length} stock ${found.length === 1 ? 'phrase' : 'phrases'} found (${found.slice(0, 3).map((f) => `"${f.phrase}"`).join(', ')}${found.length > 3 ? ', …' : ''}), so the rewrite is worth a model.`,
  };
}
