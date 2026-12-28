// One citation recognizer for audits, editors and export. Numeric parentheses
// are ambiguous in scientific prose; only infer that style with document-wide
// evidence. Preserve ambiguities and never silently reinterpret them as data.
import { titleKey } from './referenceIdentity.js';

export const asciiDigits = (s) => String(s).replace(/[٠-٩]/g, (x) => String(x.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (x) => String(x.charCodeAt(0) - 0x6f0));
const DIGITS = '0-9٠-٩۰-۹';
const NUM = `[${DIGITS}]{1,3}`;
const INNER = `(${NUM}(?:\\s*[,،–-]\\s*${NUM})*)`;
export const BRACKET_CITE = new RegExp(`\\[\\s*${INNER}\\s*\\]`, 'g');
export const PAREN_CITE = new RegExp(`\\(\\s*${INNER}\\s*\\)`, 'g');
export function groupNumbers(inner) {
  const parts = asciiDigits(inner).split(/[,،]/);
  const out = [];
  for (const part of parts) {
    const m = part.trim().match(/^(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?$/);
    if (!m) return [];
    const a = Number(m[1]), b = m[2] == null ? a : Number(m[2]);
    if (b < a || b - a >= 30) return [];
    for (let n = a; n <= b; n++) out.push(n);
  }
  return out;
}

/** Explicit statistical values, table/figure/step identifiers, or units. */
export function isCount(text, at, len) {
  const t = String(text || '');
  const before = t.slice(Math.max(0, at - 35), at);
  const after = t.slice(at + len, at + len + 12);
  return /[=<>±]\s*$|\b(?:n|N|p|P)\s*$/.test(before)
    || /^\s?%/.test(after)
    || /\b(?:table|figure|fig\.?|step|item|equation|chapter|section|group|phase|stage|grade|class|count|score|n\s*=|p\s*=)\s*$/i.test(before)
    || /^\s*(?:mg|kg|ml|mm|cm|days?|weeks?|months?|years?|hours?|participants?|patients?|children)\b/i.test(after);
}

const NAME = "[\\p{Lu}\\p{Script=Arabic}][\\p{L}\\p{M}'’–-]*";
const YEAR = '((?:19|20)\\d{2})([a-z]?)';
const NO_NAME = /^(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|Spring|Summer|Autumn|Winter|Table|Figure|Fig|Step|Item|Section|Chapter|Since|From|Until|Before|After|During|In|By|Year|Years|Accessed|Updated|Version|The|A|An|And|To|For|On|At|Between|Of|Group|Stage|Phase|Grade|Class|Data|Copyright)$/i;
const parentAuthor = new RegExp(`^(?:see\\s+|e\\.g\\.,?\\s+)?(${NAME})(?:(?:\\s+et\\s+al\\.?)|(?:\\s+(?:and|&)\\s+${NAME})|(?:,\\s*${NAME}(?:[^()]{0,150})?))?,?\\s+${YEAR}$`, 'u');
const narrativeAuthor = new RegExp(`(?:^|[^\\p{L}\\p{M}])(${NAME})(?:\\s+et\\s+al\\.?|\\s+(?:and|&)\\s+${NAME})?\\s*\\(\\s*${YEAR}\\s*\\)`, 'gu');
const suffixKey = (suffix) => String(suffix || '').toLowerCase();
export const authorKey = (author, year, suffix = '') => `${titleKey(author)} ${year || ''}${suffixKey(suffix)}`.trim();
const goodName = (name) => Boolean(name) && !NO_NAME.test(name);

/** Retain spans for rewriting and individual author-year keys for counting. */
export function authorYearGroups(text) {
  const t = String(text || '');
  const out = [];
  for (const m of t.matchAll(/\(([^()]{3,350})\)/g)) {
    const parts = m[1].split(';');
    const hits = parts.map((p) => asciiDigits(p).trim().replace(/،/g, ',').match(parentAuthor));
    if (!hits.some((h) => h && goodName(h[1]))) continue;
    const authors = hits.map((h) => h && goodName(h[1]) ? { author: h[1], year: Number(h[2]), suffix: suffixKey(h[3]) } : null);
    out.push({ kind: 'author-year', start: m.index, end: m.index + m[0].length, raw: m[0], authors });
  }
  for (const m of asciiDigits(t).matchAll(narrativeAuthor)) {
    if (!goodName(m[1])) continue;
    const start = m.index + m[0].indexOf(m[1]);
    const end = m.index + m[0].length;
    if (out.some((g) => g.start <= start && g.end >= end)) continue;
    out.push({ kind: 'author-year', start, end, raw: t.slice(start, end), narrative: true,
      authors: [{ author: m[1], year: Number(m[2]), suffix: suffixKey(m[3]) }] });
  }
  return out.sort((a, b) => a.start - b.start);
}

export const authorYearIn = (text) => authorYearGroups(text).flatMap((g) => g.authors.filter(Boolean));
export const authorYearKeys = (text) => [...new Set(authorYearIn(text).map((a) => `${a.author} ${a.year}${a.suffix}`))];

function numericCandidates(text, pattern, kind) {
  return [...text.matchAll(pattern)].flatMap((m) => {
    const nums = groupNumbers(m[1]);
    if (!nums.length || isCount(text, m.index, m[0].length)) return [];
    // A plain parenthesised number is plausible in citation position only
    // (before punctuation/end). A numeric quantity embedded in a clause is
    // not enough evidence to turn on parenthetical renumbering.
    if (kind === 'paren' && !/^\s*(?:[.,;:!?،؛؟]|$)/.test(text.slice(m.index + m[0].length))) return [];
    return [{ kind, raw: m[0], start: m.index, end: m.index + m[0].length, nums }];
  });
}

export function scanCitations(text, { maxListed = 0, parenMode } = {}) {
  const t = String(text || '');
  const brackets = numericCandidates(t, BRACKET_CITE, 'bracket');
  const candidates = numericCandidates(t, PAREN_CITE, 'paren');
  const authors = authorYearGroups(t);
  const evidence = candidates.filter((g) => g.nums.every((n) => n > 0 && (!maxListed || n <= maxListed)));
  // Two groups, one multi-source, or three groups provide evidence of a
  // numbered-parenthesis convention. Brackets and author-year are explicit.
  const inferred = !brackets.length && !authors.length &&
    (evidence.length >= 3 || (evidence.length >= 2 && evidence.some((g) => g.nums.length > 1)));
  const paren = parenMode ?? inferred;
  const groups = [...brackets, ...authors, ...(paren ? candidates : [])].sort((a, b) => a.start - b.start);
  const order = groups.flatMap((g) => g.nums || []);
  const style = brackets.length ? 'bracket' : paren && candidates.length ? 'paren' : authors.length ? 'author-year' : 'none';
  return { groups, order, paren, style, ambiguous: paren ? [] : candidates };
}

export function citedNumbers(text, maxListed = 0, parenMode) {
  const { order, paren, ambiguous } = scanCitations(text, { maxListed, parenMode });
  return { order, numeric: order.length > 0, paren, ambiguous };
}

export function hasCitation(text, opts = {}) {
  return scanCitations(text, opts).groups.length > 0
    || /[¹²³⁴⁵⁶⁷⁸⁹⁰]/.test(String(text || ''));
}

/** Exact first-author keys, rather than substrings anywhere in the reference.
 * Suffixes distinguish APA 2020a and 2020b; no match is invented. */
export function referenceAuthor(ref) {
  const raw = String(ref?.raw || '').trim();
  const first = ref?.first || raw.match(new RegExp(`^(${NAME})`, 'u'))?.[1] || '';
  const y = Number(ref?.year) || null;
  const suffix = y ? raw.match(new RegExp(`\\b${y}([a-z])\\b`))?.[1] || '' : '';
  return { first, year: y, suffix };
}

export function authorMatches(ref, cite) {
  const a = referenceAuthor(ref);
  return Boolean(a.first && a.year && authorKey(a.first, a.year, a.suffix) === authorKey(cite.author, cite.year, cite.suffix));
}

/** One document-wide match report. Unknown and ambiguous markers are separate
 * from definite matches so no check can claim a false pass. */
export function matchCitations(text, refs = [], options = {}) {
  const maxListed = Math.max(0, ...refs.map((r) => Number(r.number) || 0));
  const scan = scanCitations(text, { maxListed, ...options });
  const nums = [...new Set(scan.order)];
  const allAuthors = scan.groups.flatMap((g) => g.authors || []).filter(Boolean);
  const authors = [...new Map(allAuthors.map((a) => [authorKey(a.author, a.year, a.suffix), a])).values()];
  const used = new Set();
  const missingNumbers = [];
  const missingAuthors = [];
  const ambiguousAuthors = [];
  for (const n of nums) {
    const i = refs.findIndex((r) => r.number === n);
    if (i < 0) missingNumbers.push(n); else used.add(i);
  }
  for (const a of authors) {
    const matches = refs.map((r, i) => authorMatches(r, a) ? i : -1).filter((i) => i >= 0);
    if (!matches.length) missingAuthors.push(a);
    else if (matches.length > 1) ambiguousAuthors.push(a);
    else used.add(matches[0]);
  }
  // Counting distinct recognized citation identities preserves the legacy
  // display; mixed styles are not interpreted as separate reference entries.
  let top = 0;
  let outOfOrder = 0;
  for (const n of nums) { if (n < top) outOfOrder++; top = Math.max(top, n); }
  return { ...scan, nums, authors, used, missingNumbers, missingAuthors, ambiguousAuthors,
    cited: nums.length + authors.length, uncited: refs.filter((_, i) => !used.has(i)), outOfOrder };
}
