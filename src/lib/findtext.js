// Find in the paper editor: every match of the words typed, counted one by one
// and painted on the page, with next and previous (owner's retest, 2026-12-16:
// "Find has no counter and no way to move between matches").

/** Where `q` occurs in `text`, ignoring case: a list of start offsets. */
export function matchOffsets(text, q) {
  const needle = String(q || '').trim().toLowerCase();
  if (!needle) return [];
  const hay = String(text || '').toLowerCase();
  const out = [];
  for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + needle.length)) out.push(at);
  return out;
}

/** The next match to show, going forward (1) or back (-1) from `at` (-1 = none yet). */
export function stepMatch(at, dir, count) {
  if (!count) return -1;
  if (at < 0 || at >= count) return dir < 0 ? count - 1 : 0;
  return (at + dir + count) % count;
}

/**
 * Text ranges on the page for every match, in reading order. Each block marked
 * data-find is searched as one text, so a word split by change marks is still found.
 */
export function findRanges(root, q) {
  const needle = String(q || '').trim();
  if (!root || !needle || typeof document === 'undefined') return [];
  const out = [];
  root.querySelectorAll('[data-find]').forEach((block) => {
    const nodes = [];
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n);
    const starts = [];
    let text = '';
    for (const n of nodes) { starts.push(text.length); text += n.nodeValue; }
    const at = (offset) => {
      let i = starts.length - 1;
      while (i > 0 && starts[i] > offset) i -= 1;
      return [nodes[i], offset - starts[i]];
    };
    for (const start of matchOffsets(text, needle)) {
      const range = document.createRange();
      const [a, ao] = at(start);
      const [b, bo] = at(start + needle.length - 1);
      range.setStart(a, ao);
      range.setEnd(b, bo + 1);
      out.push(range);
    }
  });
  return out;
}

/** Paint every match, and the current one more strongly, where the browser can. */
export function paintMatches(ranges, at) {
  const H = typeof CSS !== 'undefined' && CSS.highlights && typeof Highlight !== 'undefined' ? CSS.highlights : null;
  if (!H) return false;
  if (!ranges.length) { H.delete('era-find'); H.delete('era-find-now'); return true; }
  H.set('era-find', new Highlight(...ranges));
  if (at >= 0 && ranges[at]) H.set('era-find-now', new Highlight(ranges[at])); else H.delete('era-find-now');
  return true;
}
