// @cite and highlight-to-cite in the thesis chapters. The same steps as
// "Cite a new source" (cite.js): the paper's own citation style, the marker
// before the full stop, the entry in the reference list in that style, and
// the passage of the paper's abstract that supports the sentence, kept with
// the citation so the user can show where the claim comes from. Only papers
// already in the Library can be cited: nothing is looked up or written here.
// Pure: no network and no storage here.
import { citeMarker, citeStyle, quoteIn, refEntry, supportSentences } from './cite.js';
import { parseReferenceList } from './thesisWriting.js';
import { libraryMatch } from './citationHealth.js';

/** The @word being typed just before the caret, or null. */
export function atQuery(text, caret) {
  const before = String(text || '').slice(0, caret);
  const m = before.match(/(^|\s)@([^\s@]{0,40})$/);
  if (!m) return null;
  return { query: m[2], start: caret - m[2].length - 1, end: caret };
}

const words = (s) => String(s || '').toLowerCase().split(/[^a-z0-9؀-ۿ]+/).filter((w) => w.length > 1);
const firstAuthor = (p) => {
  const a = (p?.authors || [])[0];
  if (!a) return '';
  if (typeof a === 'string') return a;
  return a.family || a.last || a.name || '';
};

/** Library papers that fit what was typed after @ (author, year or title words), best first. */
export function matchPapers(library = [], query = '', max = 6) {
  const q = words(query);
  const usable = library.filter((p) => p && p.title);
  if (!q.length) return usable.slice(0, max);
  const scored = usable.map((p) => {
    const hay = `${firstAuthor(p)} ${p.year || ''} ${p.title}`.toLowerCase();
    const score = q.reduce((n, w) => n + (hay.includes(w) ? (firstAuthor(p).toLowerCase().startsWith(w) ? 3 : 1) : 0), 0);
    return { p, score };
  }).filter((x) => x.score > 0);
  return scored.sort((a, b) => b.score - a.score).slice(0, max).map((x) => x.p);
}

/** The sentence around a span of text, for the support passage. */
export function sentenceAround(text, start, end) {
  const t = String(text || '');
  const dot = start > 0 ? t.lastIndexOf('. ', start - 1) : -1;
  const line = start > 0 ? t.lastIndexOf('\n', start - 1) : -1;
  const from = Math.max(dot >= 0 ? dot + 2 : 0, line + 1);
  const stops = ['. ', '.\n', '? ', '! '].map((s) => t.indexOf(s, end)).filter((i) => i >= 0);
  const to = stops.length ? Math.min(...stops) + 1 : t.length;
  return t.slice(from, to).trim();
}

/**
 * Cite a Library paper in a chapter.
 * - With a selection (start < end, no @): the marker goes after the selected text,
 *   before its closing punctuation.
 * - With an @query: the @query is replaced by the marker.
 * The reference list gains the paper's entry unless it is already in the list,
 * in which case its existing number is used.
 * Returns { body, references, number, marker, added, support }.
 */
export function insertCitation({ body = '', start, end, at = null, paper, references = '', styleFrom = '' }) {
  const text = String(body);
  const list = parseReferenceList(references);
  const style = citeStyle(`${styleFrom}\n${text}`);
  const existing = list.find((r) => libraryMatch(r, [paper]));
  const number = existing ? existing.number : list.reduce((m, r) => Math.max(m, Number(r.number) || 0), 0) + 1;
  const marker = citeMarker(style, number, paper);
  let next;
  let claimStart = start;
  let claimEnd = end;
  if (at) {
    const before = text.slice(0, at.start).replace(/\s+$/, '');
    next = `${before} ${marker}${text.slice(at.end)}`;
    claimStart = claimEnd = before.length;
  } else {
    const sel = text.slice(start, end);
    const m = sel.match(/^([\s\S]*?)(\s*)([.!?;:]["')\]]*)?(\s*)$/);
    const core = m ? m[1] : sel;
    const punct = m && m[3] ? m[3] : '';
    const trail = m ? m[4] : '';
    next = `${text.slice(0, start)}${core} ${marker}${punct}${trail}${text.slice(end)}`;
  }
  let refsText = String(references);
  if (!existing) {
    const entry = refEntry(style, number, paper);
    refsText = refsText.trim() ? `${refsText.replace(/\s+$/, '')}\n${entry}` : entry;
  }
  const claim = sentenceAround(text, claimStart, claimEnd);
  const support = supportFromAbstract(paper, claim);
  return { body: next, references: refsText, number, marker, added: !existing, style, support };
}

/** The abstract sentences that best support the claim, each checked to be the abstract's own words. */
export function supportFromAbstract(paper, claim) {
  const abstract = String(paper?.abstract || '');
  if (!abstract.trim() || !String(claim || '').trim()) return { claim, passages: [], note: abstract.trim() ? 'No sentence of the abstract matches this claim closely. Check the full text.' : 'This paper has no abstract in your Library. Check the full text.' };
  const passages = supportSentences(abstract, claim, 2).map((s) => (typeof s === 'string' ? s : s?.sentence || s?.text || '')).filter((s) => s && quoteIn(abstract, s));
  return { claim, passages, note: passages.length ? '' : 'No sentence of the abstract matches this claim closely. Check the full text.' };
}
