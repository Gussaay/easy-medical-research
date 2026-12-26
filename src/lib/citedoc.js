// Citing a paper, or several at once, in one go: the marker in the sentence, the entries in the
// reference list, and every number of the paper put back in the order it is first cited (phone test,
// 26 Dec 2026: "press cite the paper automatically add it to editor and reordering citation number").
// All as tracked changes in one document, so one Undo takes the whole of it back. Pure.
import { applyFix, docText } from './tracked.js';
import { citeMarker, citeStyle, nextRefNumber, placeOf, refEntry, withCitation } from './cite.js';
import { parseReferenceList } from './thesisWriting.js';
import { splitSections } from './manuscript.js';
import { compress, renumberDoc } from './renumber.js';

const key = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const cur = (p) => (p.t === undefined ? p.o : p.t);

/** One marker for several papers: [12, 13], (12, 13) or (Ali, 2010; Omar et al., 2012). */
export function groupMarker(style, rows) {
  if (style === 'author-year') return `(${rows.map((r) => citeMarker(style, r.n, r.paper).slice(1, -1)).join('; ')})`;
  const inner = compress(rows.map((r) => r.n));
  return style === 'paren' ? `(${inner})` : `[${inner}]`;
}

/**
 * opts: { newText, section } for a new sentence, { rewrite } for a reworded one, { order: false } to
 * leave the numbers as they are. Returns { doc, where, numbers, reordered }.
 */
export function citePapers(base, papers, sentence, opts = {}) {
  const list = (Array.isArray(papers) ? papers : [papers]).filter(Boolean);
  let current = base;
  const text = docText(current);
  const style = citeStyle(text);
  const listed = parseReferenceList(splitSections(text).references || '');
  let next = nextRefNumber(listed);
  const rows = list.map((paper) => {
    const same = listed.find((r) => (paper.doi && key(r.raw).includes(key(paper.doi))) || (paper.title && key(r.raw).includes(key(paper.title).slice(0, 50))));
    if (same) return { paper, n: same.number, same: true };
    next += 1;
    return { paper, n: next - 1, same: false };
  });
  const marker = groupMarker(style, rows);
  const why = `Cites ${rows.length > 1 ? `${rows.length} papers` : rows[0].paper.title ? rows[0].paper.title.slice(0, 80) : 'a new source'}`;
  let where;
  if (opts.newText) {
    const out = applyFix(current, { kind: 'append', section: opts.section || 'discussion', text: withCitation(opts.newText, marker), why });
    current = out.doc; where = out.where;
  } else {
    // A sentence a PDF cut over two paragraphs is cited at its end.
    const at = opts.rewrite ? sentence : placeOf(current.paras.map(cur), sentence);
    const out = applyFix(current, { kind: 'replace', find: at, text: withCitation(opts.rewrite || at, marker), why });
    current = out.doc; where = out.where;
  }
  for (const r of rows.filter((x) => !x.same)) current = applyFix(current, { kind: 'add-reference', number: style === 'author-year' ? undefined : r.n, text: refEntry(style, r.n, r.paper), why: 'New reference' }).doc;
  let numbers = style === 'author-year' ? [] : rows.map((r) => r.n);
  let reordered = false;
  if (style !== 'author-year' && opts.order !== false) {
    const out = renumberDoc(current);
    if (out.ok && out.needed) { current = out.doc; numbers = numbers.map((n) => out.map.get(n) ?? n); reordered = true; }
  }
  return { doc: current, where, numbers, reordered };
}
