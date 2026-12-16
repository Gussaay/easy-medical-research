// "Restyle all" (Musa's package, C1): one button that moves every citation in a
// pasted text, and the reference list with it, from one style to another.
// It only rewrites markers it can tie to a reference in the bibliography; any
// marker it cannot tie is left exactly as written and listed, so nothing is guessed.
import { formatReference, inText } from './citations.js';
import { citeStyle } from './cite.js';

const NUMBERED = new Set(['vancouver', 'ama']);
export const isNumbered = (style) => NUMBERED.has(style);

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');
const surnameOf = (p) => {
  const a = (p?.authors || [])[0];
  if (!a) return '';
  if (typeof a === 'string') return a.split(/[\s,]+/)[0];
  return a.family || String(a.name || '').split(/\s+/).pop() || '';
};

/** "1,3-5" → [1, 3, 4, 5] */
function expandNumbers(list) {
  const out = [];
  for (const piece of list.split(',')) {
    const [a, b] = piece.split(/[–-]/).map((x) => Number(x.trim()));
    if (!Number.isFinite(a)) continue;
    if (Number.isFinite(b) && b >= a && b - a < 50) for (let n = a; n <= b; n += 1) out.push(n);
    else out.push(a);
  }
  return out;
}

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

const AUTHOR_YEAR = /^\s*(?:see\s+|e\.g\.,?\s+)?([\p{Lu}][\p{L}'’-]+)(?:\s+et\s+al\.?|\s+(?:&|and)\s+[\p{Lu}][\p{L}'’-]+)?,?\s+((?:19|20)\d{2})[a-z]?\s*$/u;

/** Every citation group in the text, with the references it points to (index into refs) or null. */
export function findCitations(text, refs = []) {
  const t = String(text || '');
  const found = [];
  const numbered = citeStyle(t);
  const numberPatterns = [/\[(\d{1,3}(?:\s*[,–-]\s*\d{1,3})*)\]/g];
  // Round-bracket numbers count as citations when the text is written that way, or when it
  // has no square-bracket numbers and no author-year citations at all (as "Insert at cursor" writes them).
  const onlyParen = !/\[\d{1,3}(?:\s*[,–-]\s*\d{1,3})*\]/.test(t) && !/\([^()]*?\p{Lu}[\p{L}'’-]+[^()]*?,?\s+(?:19|20)\d{2}[a-z]?\)/u.test(t);
  if (numbered === 'paren' || onlyParen) numberPatterns.push(/\((\d{1,3}(?:\s*[,–-]\s*\d{1,3})*)\)/g);
  for (const re of numberPatterns) {
    for (const m of t.matchAll(re)) {
      const nums = expandNumbers(m[1]);
      const targets = nums.map((n) => (n >= 1 && n <= refs.length ? n - 1 : null));
      found.push({ start: m.index, end: m.index + m[0].length, raw: m[0], targets: targets.includes(null) ? null : targets });
    }
  }
  for (const m of t.matchAll(/\(([^()]*?(?:19|20)\d{2}[a-z]?[^()]*?)\)/g)) {
    const parts = m[1].split(';');
    const looks = parts.map((p) => p.match(AUTHOR_YEAR));
    if (!looks.some(Boolean)) continue; // a year in brackets, not a citation
    const targets = looks.map((hit) => {
      if (!hit) return null;
      const who = fold(hit[1]);
      const year = Number(hit[2]);
      const same = refs.map((r, i) => (fold(surnameOf(r)) === who && Number(r.year) === year ? i : -1)).filter((i) => i >= 0);
      return same.length === 1 ? same[0] : null; // none or two candidates: leave it to the writer
    });
    found.push({ start: m.index, end: m.index + m[0].length, raw: m[0], targets: targets.includes(null) ? null : targets });
  }
  return found.sort((a, b) => a.start - b.start);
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
    : [...order].sort((a, b) => fold(surnameOf(refs[a])).localeCompare(fold(surnameOf(refs[b]))) || (Number(refs[a].year) || 0) - (Number(refs[b].year) || 0));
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
