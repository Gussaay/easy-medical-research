// One citation style through a whole proposal: numbers, in the order each paper is first used.
// The literature review comes with numbers of its own, and the other sections name papers as
// (Author, Year). Both are read here, so a paper cited anywhere is in the numbered list. Pure, tested.
const str = (v) => String(v ?? '').trim();
const plain = (s) => str(s).replace(/^(al|el)-(?=\p{L})/iu, '$1 ').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’‘`´]/g, "'");
const doiOf = (s) => str(s).match(/10\.\d{4,9}\/[^\s\]]+/)?.[0]?.replace(/[.,;)]+$/, '').toLowerCase() || '';
const words = (s) => plain(s).replace(/[^a-z0-9؀-ۿ]+/g, ' ').trim();

export const NUMBERS = /\[(\d{1,3}(?:\s*[,–-]\s*\d{1,3})*)\]/g;
// (Izudi et al., 2017; Pandya, 2018) and Izudi et al. (2017), with the letters names really use.
const NAME = "(?:(?:Al|El|Abu|Ibn|al|el|abu|ibn|bin|bint|Bin|van|von|de|der|den|del|da|dos|di|la|le|ten|ter)[ -]){0,3}\\p{Lu}[\\p{L}'’.-]*(?:[ -]\\p{Lu}[\\p{L}'’.-]*){0,2}";
const WHO = `${NAME}(?:\\s+(?:et al\\.?|and others)|(?:,?\\s*(?:and|&)\\s*|,\\s*)${NAME})?`;
const ONE = new RegExp(`^(?:see\\s+|e\\.g\\.,?\\s*)?(${WHO}),?\\s+((?:19|20)\\d{2})[a-z]?$`, 'u');
const PAREN = /\(([^()]*?(?:19|20)\d{2}[a-z]?)\)/g;
const SAID = new RegExp(`(${WHO})\\s+\\(((?:19|20)\\d{2})[a-z]?\\)`, 'gu');

const familyOf = (p) => { const a = p?.authors?.[0]; return typeof a === 'string' ? a.split(/[\s,]+/)[0] : a?.family || a?.last || ''; };
/** The paper a name and a year point to, or null when none or several fit. */
function byName(who, year, papers) {
  const first = plain(who).replace(/\s+(et al\.?|and others).*$/, '').split(/\s*(?:,|&|\band\b)\s*/)[0].trim();
  const hit = papers.filter((p) => String(p?.year || '') === String(year) && plain(familyOf(p)) && (plain(familyOf(p)) === first || first.endsWith(` ${plain(familyOf(p))}`) || plain(familyOf(p)).endsWith(` ${first}`)));
  return hit.length === 1 ? hit[0] : null;
}

/** "2-4, 7" as [2, 3, 4, 7]. */
export function numbersIn(inside) {
  const out = [];
  for (const part of String(inside).split(',')) {
    const [a, b] = part.split(/[–-]/).map((x) => Number(x));
    if (b && b > a && b - a < 60) for (let i = a; i <= b; i += 1) out.push(i); else if (a) out.push(a);
  }
  return out;
}
/** [2, 3, 4, 7] as "2-4,7". */
export function numberList(list) {
  const n = [...new Set(list)].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < n.length; i += 1) {
    let j = i;
    while (n[j + 1] === n[j] + 1) j += 1;
    out.push(j - i >= 2 ? `${n[i]}-${n[j]}` : n.slice(i, j + 1).join(','));
    i = j;
  }
  return out.join(',');
}

/** The numbered list the review brought with it, each line tied to the paper it is about. */
export function listedPapers(litRefs = [], papers = []) {
  return litRefs.map((line) => {
    const ref = str(line).replace(/^\d+\.\s*/, '');
    const doi = doiOf(ref); const raw = words(ref);
    return papers.find((p) => doi && doiOf(p?.doi) === doi) || papers.find((p) => words(p?.title).length > 20 && raw.includes(words(p.title))) || { id: `ref:${raw.slice(0, 80)}`, ref };
  });
}

/**
 * Every section with one numbering, by first use. listed: the papers [1], [2]… stand for in the
 * text as it is saved. format: how a paper is written in the list.
 * Returns { texts, refs: [line], cited: [paper], unknown: [the citations no paper answers to] }.
 */
export function numberCitations(texts, { listed = [], papers = [], format = (p) => p.ref || p.title || '' } = {}) {
  const order = [];
  const unknown = [];
  const key = (p) => p.id || doiOf(p.doi) || words(p.title);
  const num = (p) => { const k = key(p); let at = order.findIndex((x) => key(x) === k); if (at < 0) { order.push(p); at = order.length - 1; } return at + 1; };
  const miss = (x) => { if (!unknown.includes(x)) unknown.push(x); };
  const names = (inside) => {
    const parts = inside.split(/\s*;\s*/); const got = [];
    for (const part of parts) {
      const m = part.trim().match(ONE);
      if (!m) return null;
      const p = byName(m[1], m[2], papers);
      // "(March 2027)" and "(Sudan 2023)" are not citations; "(Izudi, 2017)" is.
      if (!p) { if (/,|et al|&/.test(part)) miss(`(${part.trim()})`); return null; }
      got.push(p);
    }
    return got;
  };
  // Every mark is read in the order it stands in the text, whichever way it is written.
  const all = new RegExp(`${NUMBERS.source}|${PAREN.source}|${SAID.source}`, 'gu');
  const out = texts.map((text) => str(text).replace(all, (mark, nums, paren, who, year) => {
    if (nums) {
      const found = numbersIn(nums).map((n) => listed[n - 1] || (miss(`[${n}]`), null));
      return found.every(Boolean) && found.length ? `[${numberList(found.map(num))}]` : mark;
    }
    if (paren) { const got = names(paren); return got ? `[${numberList(got.map(num))}]` : mark; }
    const p = byName(who, year, papers);
    if (!p) { if (/et al|&/.test(who)) miss(mark); return mark; }
    return `${who} [${num(p)}]`;
  }));
  return { texts: out, refs: order.map((p, i) => `${i + 1}. ${format(p)}`), cited: order, unknown };
}

/** The papers a sentence cites, whichever way they are named. */
export function citedIn(sentence, { listed = [], papers = [] } = {}) {
  return numberCitations([sentence], { listed, papers }).cited;
}
/** The sentence without its citation marks. */
export function withoutMarks(sentence) {
  return str(sentence).replace(NUMBERS, '').replace(PAREN, (m, inside) => (inside.split(/\s*;\s*/).every((x) => ONE.test(x.trim())) ? '' : m))
    .replace(/\s+([.,;:!?])/g, '$1').replace(/\s{2,}/g, ' ').trim();
}
export const isCited = (sentence) => withoutMarks(sentence) !== str(sentence).replace(/\s+([.,;:!?])/g, '$1').replace(/\s{2,}/g, ' ').trim() || new RegExp(SAID.source, 'u').test(sentence);
