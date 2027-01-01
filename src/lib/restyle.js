// "Restyle all" (Musa's package, C1): one button that moves every citation in a
// pasted text, and the reference list with it, from one style to another.
// It only rewrites markers it can tie to a reference in the bibliography; any
// marker it cannot tie is left exactly as written and listed, so nothing is guessed.
import { formatReference, inText } from './citations.js';
import { scanCitations, authorKey } from './citationEngine.js';

const NUMBERED = new Set(['vancouver', 'ama']);
export const isNumbered = (style) => NUMBERED.has(style);

const surnameOf = (p) => {
  const a = (p?.authors || [])[0];
  if (!a) return '';
  if (typeof a === 'string') return a.split(/[\s,]+/)[0];
  return a.family || String(a.name || '').split(/\s+/).pop() || '';
};

/** [1, 2, 3, 5] → "1–3,5" */
export function compressNumbers(nums) {
  const s = [...new Set(nums)].sort((a, b) => a - b);
  const parts = [];
  for (let i = 0; i < s.length;) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j += 1;
    parts.push(j - i >= 2 ? `${s[i]}–${s[j]}` : s.slice(i, j + 1).join(','));
    i = j + 1;
  }
  return parts.join(',');
}

/** Every recognized group with its exact reference targets (or null). */
export function findCitations(text, refs = []) {
  const scan = scanCitations(text, { maxListed: refs.length });
  return [...scan.groups, ...scan.ambiguous].sort((a, b) => a.start - b.start).map((g) => {
    if (scan.ambiguous.includes(g)) return { ...g, targets: null };
    const targets = g.nums
      ? g.nums.map((n) => n >= 1 && n <= refs.length ? n - 1 : null)
      : g.authors.map((a) => {
        if (!a) return null;
        const same = refs.map((r, i) => authorKey(surnameOf(r), r.year, r.yearSuffix) === authorKey(a.author, a.year, a.suffix) ? i : -1).filter((i) => i >= 0);
        return same.length === 1 ? same[0] : null;
      });
    // Narrative ("Smith (2020)") includes the author as grammar, not just a marker.
    // Do not silently remove the subject while restyling; leave it for manual edit.
    return { ...g, targets: g.narrative || targets.includes(null) ? null : targets };
  });
}

/**
 * The text with every citation it can tie moved into `style`, and the reference list for it.
 * Returns { text, references: [{ n, paper, line }], uncited: [paper], unmatched: [raw], changed }.
 */
export function restyleText(text, refs = [], style = 'apa') {
  const t = String(text || '');
  const groups = findCitations(t, refs);
  const order = [];
  for (const g of groups) for (const i of g.targets || []) if (!order.includes(i)) order.push(i);
  const numberOf = new Map(order.map((i, k) => [i, k + 1]));
  let out = '';
  let at = 0;
  let changed = 0;
  const unmatched = [];
  for (const g of groups) {
    out += t.slice(at, g.start);
    at = g.end;
    if (!g.targets) { out += g.raw; unmatched.push(g.raw); continue; }
    let marker;
    if (isNumbered(style)) marker = `(${compressNumbers(g.targets.map((i) => numberOf.get(i)))})`;
    else {
      const seen = [...new Set(g.targets)];
      marker = `(${seen.map((i) => inText(refs[i], style).replace(/^\(|\)$/g, '')).join('; ')})`;
    }
    if (marker !== g.raw) changed += 1;
    out += marker;
  }
  out += t.slice(at);

  const cited = isNumbered(style)
    ? order
    : [...order].sort((a, b) => surnameOf(refs[a]).toLowerCase().localeCompare(surnameOf(refs[b]).toLowerCase()) || (Number(refs[a].year) || 0) - (Number(refs[b].year) || 0));
  const references = cited.map((i, k) => ({
    n: k + 1,
    paper: refs[i],
    line: isNumbered(style) ? `${k + 1}. ${formatReference(refs[i], style)}` : formatReference(refs[i], style),
  }));
  const uncited = refs.filter((_, i) => !order.includes(i));
  return { text: out, references, uncited, unmatched, changed };
}

/** Text with `marker` put in at the cursor, with one space before it when needed. */
export function insertAt(text, cursor, marker) {
  const t = String(text || '');
  const at = Math.max(0, Math.min(Number.isFinite(cursor) ? cursor : t.length, t.length));
  const before = t.slice(0, at);
  const gap = before && !/\s$/.test(before) ? ' ' : '';
  return { text: `${before}${gap}${marker}${t.slice(at)}`, cursor: at + gap.length + marker.length };
}
