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
  { id: 'abbreviations', en: 'Abbreviations', ar: 'الاختصارات' },
  { id: 'references', en: 'References check', ar: 'فحص المراجع' },
];
const CHAPTERS = new Set(CHAPTER_LINES.map((l) => l.id));

/** The page of the address or of an older link -> the line it opens. "sources" is a part of the references page. */
const OLD_PAGES = { writing: 'language', sources: 'references' };
export const lineOfPage = (page) => OLD_PAGES[page] || (LINES.some((l) => l.id === page) ? page : '');

const STATEMENTS = /acknowledg|funding|conflict|competing|declaration|contribution|availability|ethic|شكر|تمويل|تضارب/i;
// The notes that close a paper, also when they are written as a part of its last chapter.
const CLOSING = /^\W*(\d[\d.]*\s*)?(acknowledg|funding|conflicts? of interest|competing interests|declarations?$|authors?.? contributions?|data availability|شكر|تمويل|تضارب)/i;
// What a study asks and why it is needed is part of its introduction, also when it is a chapter of its own or was put
// after the literature review (Dr Qusay, 26 Dec 2026: "Research question, justification belong to introduction").
const NUMBER = /^\W*(?:(?:chapter|section)\s*)?(?:\(?\d[\d.]*\)?|\(?[ivx]+\)|[ivx]+[.)])?[\s.:)-]*/i;
const ASKS = /^(?:(?:the\s+)?(?:study|research|main|primary|specific)\s+)?(?:questions?|problems?|hypothes[ie]s|justifications?|rationale)(?:\s+(?:and|&|of|for|to)\s.*)?\s*:?$|^(?:statement of the problem|problem statement|significance of (?:the|this) (?:study|research)|why this study.*)\s*:?$|^(?:ال)?(?:مبررات?|مشكلة|أسئلة|سؤال|فرضيات?|أهمية)(?:\s+(?:البحث|الدراسة))?$/i;
const AIMS = /^(?:(?:the\s+)?(?:study|research|general|specific|main)\s+)?(?:objectives?|aims?)(?:\s+(?:and|&)\s+(?:objectives?|aims?|hypothes[ie]s|research questions?)|\s+of\s+(?:the|this)\s+(?:study|research))?\s*:?$|^(?:ال)?أهداف(?:\s+(?:البحث|الدراسة))?$/i;
const bare = (title) => String(title || '').replace(NUMBER, '').trim();
const asks = (title) => ASKS.test(bare(title));
const aims = (title) => AIMS.test(bare(title));

/** What a top heading opens, given the line before it: a heading of another name belongs to the chapter it follows. */
function lineOfHeading(node, before) {
  const kind = node.kind || sectionKind(node.title);
  if (['abstract', 'appendix', 'front', 'cover', 'contents'].includes(kind)) return 'front';
  if (kind === 'references') return 'references';
  if (CHAPTERS.has(kind)) return kind;
  if (asks(node.title) || aims(node.title)) return 'introduction';
  if (STATEMENTS.test(node.title || '')) return 'front';
  return before && before !== 'references' ? before : 'front';
}

/** The chapters of a paper: { of: paragraph id -> line, node: heading key -> line, found: the lines the paper has }. */
export function chaptersOf(doc, tree = outline(doc)) {
  const of = new Map();
  const node = new Map();
  const found = new Set();
  let line = '';
  // The question right after the abstract is the start of the paper; a heading of a structured abstract, with its methods after it, is not.
  const opens = (n, parent) => asks(n.title) && !['contents', 'appendix'].includes(parent?.kind)
    && !(parent?.kind === 'abstract' && parent.children.slice(parent.children.indexOf(n) + 1).some((c) => /^(methods?|design|results?|findings)\b/i.test(bare(c.title))));
  const inside = (n, at, parent) => {
    // A literature review or a conclusion written as a part of another chapter is still its own line.
    const kind = n.kind || sectionKind(n.title);
    const own = at === 'front' ? (opens(n, parent) ? 'introduction' : at)
      : ['literature', 'methods'].includes(at) && asks(n.title) || at === 'literature' && aims(n.title) ? 'introduction'
      : ['literature', 'conclusion'].includes(kind) ? kind : CLOSING.test(n.title || '') ? 'front' : at;
    if (own !== at) found.add(own);
    for (const id of n.ids || []) of.set(id, own);
    for (const c of n.children || []) inside(c, own, n);
  };
  for (const n of tree) {
    const before = line;
    line = lineOfHeading(n, line);
    node.set(n.key, line);
    if (CHAPTERS.has(n.kind || sectionKind(n.title)) || line === 'front' || asks(n.title) || aims(n.title)) found.add(line);
    for (const id of allIds(n)) of.set(id, line);
    // "Justification" in the middle of the methods takes only its own words along, not the study design that comes after it.
    const lone = before === 'methods' && !CHAPTERS.has(n.kind || sectionKind(n.title)) && (asks(n.title) || aims(n.title));
    for (const c of n.children || []) inside(c, lone && !asks(c.title) && !aims(c.title) ? before : line, n);
    if (lone) line = before;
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
  if (f.id === 'abbr-list') return 'abbreviations';
  if (f.id === 'arabic-abstract') return 'front';
  if (f.line === 'writing') {
    const about = f.kind === 'review' ? CONTENT.has(f.item?.type) || f.layer === 'c' : f.layer === 'c' || f.kind === 'claims';
    const home = about ? at(f) : '';
    return CHAPTERS.has(home) ? home : 'language';
  }
  if (FRONT.test(f.id) || f.kind === 'ai-statement') return 'front';
  const said = f.quote ? at(f) : '';
  if (CHAPTERS.has(said)) return said;
  const put = f.fix?.section || f.options?.[0]?.fix?.section || '';
  const section = ['problem', 'rationale', 'objectives'].includes(put) ? 'introduction' : put;
  if (f.id.startsWith('methods:')) return 'methods';
  return CHAPTERS.has(section) ? section : GAP_LINE[f.id] || 'methods';
}

/** The chapters worth a line: those the paper has, those with something to do, and the main ones a paper should have. */
export function shownChapters({ found, used, proposal = false }) {
  const paper = [...found].some((x) => x !== 'front');
  const due = proposal ? ['introduction', 'methods'] : ['introduction', 'methods', 'results', 'discussion', 'conclusion'];
  return new Set(CHAPTER_LINES.map((l) => l.id).filter((id) => used.has(id) || (id !== 'front' && found.has(id)) || (paper && due.includes(id))));
}
