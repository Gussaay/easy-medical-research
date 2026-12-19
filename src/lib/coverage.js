// One definition of "read" for the originality check, used by every place that states its
// coverage: a reference is read when a text of it was actually compared with the paper, which
// means an abstract or a full text. Everything else is not read, and the reason is named: a web
// page (the check does not fetch pages), a book or report with no text online, a paper with no
// abstract published, or one that could not be found.
//
// Before this module the three places counted separately: the card said 41 of 69 read, the
// exact figure said 41 abstracts and 28 that could not be found or read, and the breakdown said
// "41 abstract read, 8 web page, 20 not found", which reads as 49 read because the three groups
// look parallel (tester's report on 1.0.174, 19 Dec 2026: three totals for one list of 69).
// The count was never wrong; the words were. Now every place says the same two numbers, and the
// breakdown says which groups are read.

/** A reference whose text was compared with the paper. */
export const readOf = (c = {}) => (c.full || 0) + (c.abstracts || 0);

/** A reference with no text compared: web pages, books, papers without an abstract, not found. */
export const unreadOf = (c = {}) => Math.max(0, (c.refs || 0) - readOf(c));

export const plural = (n, one, many) => (n === 1 ? one : many);

/** Arabic counts differently for one, two, three to ten, and eleven and over (which takes the singular). */
export const arCount = (n, [one, two, few]) => (n === 2 ? two : n >= 3 && n <= 10 ? few : one);

const ABSTRACTS = ['abstract', 'abstracts'];
const ABSTRACTS_AR = ['ملخص', 'ملخصان', 'ملخصات'];
const FULL = ['full text', 'full texts'];
const FULL_AR = ['نص كامل', 'نصان كاملان', 'نصوص كاملة'];

// state, English one/many, Arabic one/two/many, and whether that state counts as read.
const GROUPS = [
  ['full', FULL, FULL_AR, true],
  ['abstract', ABSTRACTS, ABSTRACTS_AR, true],
  ['website', ['web page', 'web pages'], ['صفحة ويب', 'صفحتان', 'صفحات ويب'], false],
  ['book', ['book or report', 'books or reports'], ['كتاب أو تقرير', 'كتابان أو تقريران', 'كتب أو تقارير'], false],
  ['no-abstract', ['found with no abstract', 'found with no abstract'], ['موجود بلا ملخص', 'موجودان بلا ملخص', 'موجودة بلا ملخص'], false],
  ['not-found', ['not found', 'not found'], ['غير موجود', 'غير موجودين', 'غير موجودة'], false],
  ['not-read', ['not read', 'not read'], ['لم يُقرأ', 'لم يُقرآن', 'لم تُقرأ'], false],
];

/** Each state that occurred in this coverage, with its count and whether it counts as read. */
export function coverageGroups(c = {}) {
  const status = Array.isArray(c.status) ? c.status : [];
  const counts = {};
  status.forEach((x) => { if (x?.state) counts[x.state] = (counts[x.state] || 0) + 1; });
  return GROUPS.filter(([state]) => counts[state] > 0).map(([state, en, ar, read]) => ({
    state, n: counts[state], read,
    en: `${counts[state]} ${plural(counts[state], en[0], en[1])}`,
    ar: `${counts[state]} ${arCount(counts[state], ar)}`,
  }));
}

/** The groups that were read: always both, because together they are the definition. */
export function readWords(c = {}) {
  const a = c.abstracts || 0;
  const f = c.full || 0;
  return {
    en: `${a} ${plural(a, ABSTRACTS[0], ABSTRACTS[1])}, ${f} ${plural(f, FULL[0], FULL[1])}`,
    ar: `${a} ${arCount(a, ABSTRACTS_AR)}، ${f} ${arCount(f, FULL_AR)}`,
  };
}

/** The groups that were not read, named; or a bare count when the report kept no per-reference states. */
export function unreadWords(c = {}) {
  const groups = coverageGroups(c).filter((g) => !g.read);
  const n = unreadOf(c);
  if (!groups.length) return { en: `${n} ${plural(n, 'reference', 'references')}`, ar: `${n} مرجعًا` };
  return { en: groups.map((g) => g.en).join(', '), ar: groups.map((g) => g.ar).join('، ') };
}

/** The whole line, in the words every surface uses: read, then not read. */
export function coverageWords(c = {}) {
  const read = readOf(c);
  const refs = c.refs || 0;
  const unread = unreadOf(c);
  const r = readWords(c);
  const u = unreadWords(c);
  return {
    read, refs, unread,
    en: `Read ${read} of ${refs} ${plural(refs, 'reference', 'references')}: ${r.en}${unread ? ` · Not read ${unread}: ${u.en}` : ''}`,
    ar: `قُرئ ${read} من ${refs} مرجعًا: ${r.ar}${unread ? ` · لم يُقرأ ${unread}: ${u.ar}` : ''}`,
  };
}
