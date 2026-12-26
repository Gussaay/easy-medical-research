// The lines of "Check my document", in the order a paper is read (Dr Qusay, 26 Dec 2026): each chapter from the
// introduction to the recommendations, then the language, and the references last, because every change above them
// can move a citation. This module says which line a finding belongs to; the checks themselves are in onecheck.js. Pure.
import { allIds, outline, sectionKind } from './outline.js';

export const CHAPTER_LINES = [
  { id: 'introduction', en: 'Introduction', ar: 'المقدمة' },
  { id: 'literature', en: 'Literature review', ar: 'الدراسات السابقة' },
  { id: 'methods', en: 'Methods', ar: 'المنهجية' },
  { id: 'results', en: 'Results', ar: 'النتائج' },
  { id: 'discussion', en: 'Discussion', ar: 'المناقشة' },
  { id: 'conclusion', en: 'Conclusion and recommendations', ar: 'الخلاصة والتوصيات' },
  { id: 'front', en: 'Abstract and statements', ar: 'الملخص والبيانات' },
];
export const LINES = [
  ...CHAPTER_LINES,
  { id: 'language', en: 'Language polish', ar: 'تحسين اللغة' },
  { id: 'references', en: 'References check', ar: 'فحص المراجع' },
];
const CHAPTERS = new Set(CHAPTER_LINES.map((l) => l.id));

/** The page of the address or of an older link -> the line it opens. "sources" is a part of the references page. */
const OLD_PAGES = { writing: 'language', sources: 'references' };
export const lineOfPage = (page) => OLD_PAGES[page] || (LINES.some((l) => l.id === page) ? page : '');

const STATEMENTS = /acknowledg|funding|conflict|competing|declaration|contribution|availability|ethic|شكر|تمويل|تضارب/i;
// The notes that close a paper, also when they are written as a part of its last chapter.
const CLOSING = /^\W*(\d[\d.]*\s*)?(acknowledg|funding|conflicts? of interest|competing interests|declarations?$|authors?.? contributions?|data availability|شكر|تمويل|تضارب)/i;
/** What a top heading opens, given the line before it: a heading of another name belongs to the chapter it follows. */
function lineOfHeading(node, before) {
  const kind = node.kind || sectionKind(node.title);
  if (['abstract', 'appendix', 'front', 'cover', 'contents'].includes(kind)) return 'front';
  if (kind === 'references') return 'references';
  if (CHAPTERS.has(kind)) return kind;
  if (STATEMENTS.test(node.title || '')) return 'front';
  return before && before !== 'references' ? before : 'front';
}

/** The chapters of a paper: { of: paragraph id -> line, node: heading key -> line, found: the lines the paper has }. */
export function chaptersOf(doc, tree = outline(doc)) {
  const of = new Map();
  const node = new Map();
  const found = new Set();
  let line = '';
  const inside = (n, at) => {
    // A literature review or a conclusion written as a part of another chapter is still its own line.
    const kind = n.kind || sectionKind(n.title);
    const own = at === 'front' ? at : ['literature', 'conclusion'].includes(kind) ? kind : CLOSING.test(n.title || '') ? 'front' : at;
    if (own !== at) found.add(own);
    for (const id of n.ids || []) of.set(id, own);
    for (const c of n.children || []) inside(c, own);
  };
  for (const n of tree) {
    line = lineOfHeading(n, line);
    node.set(n.key, line);
    if (CHAPTERS.has(n.kind || sectionKind(n.title)) || line === 'front') found.add(line);
    for (const id of allIds(n)) of.set(id, line);
    for (const c of n.children || []) inside(c, line);
    if (/conclusion|recommendation|الخلاصة|التوصيات/i.test(n.title || '')) found.add('conclusion');
    if (/literature review/i.test(n.title || '')) found.add('literature');
  }
  return { of, node, found };
}

const FRONT = /^gap:(ready-(abstract|keywords|funding|conflicts|contributions|data|acknowledgements|registration)|abstract-long|workplan|budget)$/;
const GAP_LINE = { 'gap:objectives': 'introduction', 'gap:ready-results': 'results', 'gap:ci': 'results', 'gap:ready-discussion': 'discussion', 'gap:ready-limitations': 'discussion' };
const CONTENT = new Set(['accuracy', 'content', 'claim']);

/** The line of a finding. f.line is the check that made it; at(f) gives the line of the chapter its words stand in, or ''. */
export function lineOf(f, at) {
  if (f.line === 'references' || f.line === 'sources') return 'references';
  if (f.line === 'results') return 'results';
  if (f.line === 'writing') {
    const about = f.kind === 'review' ? CONTENT.has(f.item?.type) || f.layer === 'c' : f.layer === 'c' || f.kind === 'claims';
    const home = about ? at(f) : '';
    return CHAPTERS.has(home) ? home : 'language';
  }
  if (FRONT.test(f.id) || f.kind === 'ai-statement') return 'front';
  const said = f.quote ? at(f) : '';
  if (CHAPTERS.has(said)) return said;
  const section = f.fix?.section || f.options?.[0]?.fix?.section || '';
  if (f.id.startsWith('methods:')) return 'methods';
  return CHAPTERS.has(section) ? section : GAP_LINE[f.id] || 'methods';
}

/** The chapters worth a line: those the paper has, those with something to do, and the main ones a paper should have. */
export function shownChapters({ found, used, proposal = false }) {
  const paper = [...found].some((x) => x !== 'front');
  const due = proposal ? ['introduction', 'methods'] : ['introduction', 'methods', 'results', 'discussion', 'conclusion'];
  return new Set(CHAPTER_LINES.map((l) => l.id).filter((id) => used.has(id) || (id !== 'front' && found.has(id)) || (paper && due.includes(id))));
}
