// A suggestion quotes the words it was written about. When something else in that paragraph was
// changed since (a spelling, a symbol, a citation number), the quote is no longer there letter for
// letter, though the sentence is. This finds the sentence as it reads now, or nothing. Pure.
const wordsIn = (s) => String(s || '').toLowerCase().replace(/[‘’`´]/g, "'").replace(/[–—]/g, '-').match(/[\p{L}\p{N}.%'-]+/gu)?.map((w) => w.replace(/^[.'-]+|[.'-]+$/g, '')).filter(Boolean) || [];

/** How alike two passages are, 0 to 1: the words they share. */
export function alike(a, b) {
  const x = wordsIn(a);
  const y = wordsIn(b);
  if (!x.length || !y.length) return 0;
  const left = new Map();
  for (const w of x) left.set(w, (left.get(w) || 0) + 1);
  let same = 0;
  for (const w of y) if (left.get(w)) { same += 1; left.set(w, left.get(w) - 1); }
  return (2 * same) / (x.length + y.length);
}

/** Sentences of a paragraph with where each starts and ends in it. */
function spans(text) {
  const out = [];
  let at = 0;
  for (const m of String(text).matchAll(/[.!?؟]["')\]]*(?=\s|$)/g)) {
    const end = m.index + m[0].length;
    // "et al." or "i.e." does not end a sentence, nor does a number such as "4.".
    if (/\b(?:al|i\.e|e\.g|vs|Fig|No|Dr|[A-Z]|\d)\.$/.test(text.slice(at, end)) && end < text.length) continue;
    out.push([at, end]);
    at = end;
  }
  if (at < text.length && text.slice(at).trim()) out.push([at, text.length]);
  return out.map(([a, b]) => { const lead = text.slice(a, b).match(/^\s*/)[0].length; return [a + lead, b]; });
}

/**
 * The passage of `text` that `find` was about, as it reads now, or '' when none is close enough.
 * least: how alike it must be. Two passages equally close give nothing rather than a guess.
 */
export function closestPassage(text, find, least = 0.75) {
  const t = String(text || '');
  const want = String(find || '').trim();
  if (wordsIn(want).length < 4) return '';
  const list = spans(t);
  const size = Math.max(1, spans(want).length);
  let best = null;
  let second = 0;
  for (let i = 0; i < list.length; i += 1) {
    for (let n = Math.max(1, size - 1); n <= size + 1 && i + n <= list.length; n += 1) {
      const from = list[i][0];
      const to = list[i + n - 1][1];
      const score = alike(t.slice(from, to), want);
      if (!best || score > best.score) { if (best && (from >= best.to || to <= best.from)) second = best.score; best = { score, from, to }; } else if (score > second && (from >= best.to || to <= best.from)) second = score;
    }
  }
  if (!best || best.score < least || best.score === second) return '';
  return t.slice(best.from, best.to);
}
