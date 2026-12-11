// Putting a new source into the paper: where to cite it, the marker in the
// text, and the entry for the reference list. Pure functions, tested.
import { formatReference } from './citations.js';

/** How the paper cites: [1], (1) or (Author, year). */
export function citeStyle(text) {
  const t = String(text || '');
  const bracket = (t.match(/\[\d{1,3}(?:\s*[,–-]\s*\d{1,3})*\]/g) || []).length;
  const paren = (t.match(/\(\d{1,3}(?:\s*[,–-]\s*\d{1,3})*\)/g) || []).length;
  const authorYear = (t.match(/\([A-Z][A-Za-z'-]+(?:\s+et al\.?)?,?\s+(?:19|20)\d{2}\)/g) || []).length;
  if (bracket >= 3 && bracket >= authorYear) return 'bracket';
  if (authorYear > paren && authorYear >= 3) return 'author-year';
  if (paren >= 3) return 'paren';
  return bracket ? 'bracket' : authorYear ? 'author-year' : 'bracket';
}

/** The number the next reference takes. */
export const nextRefNumber = (references = []) => references.reduce((m, r) => Math.max(m, Number(r?.number) || 0), 0) + 1;

const surname = (paper) => {
  const a = (paper.authors || [])[0];
  if (!a) return 'Anonymous';
  if (typeof a === 'string') return a.split(/[\s,]+/)[0];
  return a.family || a.last || String(a.name || '').split(/\s+/).pop() || 'Anonymous';
};

/** The marker that goes in the text. */
export function citeMarker(style, n, paper = {}) {
  if (style === 'paren') return `(${n})`;
  if (style === 'author-year') {
    const many = (paper.authors || []).length > 2 ? ' et al.' : '';
    return `(${surname(paper)}${many}, ${paper.year || 'n.d.'})`;
  }
  return `[${n}]`;
}

/** The sentence with the marker before its full stop. */
export function withCitation(sentence, marker) {
  const s = String(sentence || '').trimEnd();
  const m = s.match(/^([\s\S]*?)(\s*)([.!?;:]["')\]]*)$/);
  return m ? `${m[1]} ${marker}${m[3]}` : `${s} ${marker}`;
}

/** The entry for the reference list, in the paper's style. */
export function refEntry(style, n, paper) {
  if (style === 'author-year') return formatReference(paper, 'apa');
  return `${n}. ${formatReference(paper, 'vancouver')}`;
}

const STOP = new Set('the and for with from that this were was are has have had been their than which among into also more less such these those using used study studies children child infants infant patients years months between after before during about other there where when while within without however'.split(' '));
const words = (s) => [...new Set(String(s || '').toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/)
  .filter((w) => w.length > 3 && !STOP.has(w)))];

/** Sentences of a passage, long enough to carry a claim. */
export function sentencesOf(text) {
  return String(text || '').replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+(?=[A-Z0-9(])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 40 && s.length <= 600 && /[.!?]$/.test(s) && !/^(table|figure|fig\.)\s*\d/i.test(s));
}

/** The sentences that best fit a new source, most likely first. */
export function bestSentences(body, source, k = 3) {
  const want = words(source);
  if (!want.length) return [];
  return sentencesOf(body)
    .map((s, i) => {
      const have = words(s);
      const hits = have.filter((w) => want.includes(w)).length;
      const cited = /\[\d|\(\d{1,3}\)|et al\.?,? (19|20)\d{2}/.test(s) ? 0.5 : 0;
      return { s, i, score: hits / Math.sqrt(have.length + 4) - cited * 0.1 };
    })
    .filter((x) => x.score > 0.25)
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map((x) => x.s);
}
