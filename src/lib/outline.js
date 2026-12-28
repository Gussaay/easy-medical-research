// The document's own sections and subsections, read from its headings, so
// the review can follow the same structure: "Chapter Three: Methodology"
// with "3.1 Study design", "3.2 Study area" and so on under it.
// Pure functions, tested.
import { isContentsLine, isHeading } from './tracked.js';
import { perDoc } from './lastfew.js';
import { sectionHeadingId } from './paperheadings.js';

const cur = (p) => (p.t === undefined ? p.o : p.t);

const NUMBERED = /^(\d{1,2}(?:\.\d{1,2}){0,3})[.)]?\s+(\S.*)$/;
const CHAPTER = /^chapter\s*\(?\s*([\divx]+|one|two|three|four|five|six|seven|eight|nine|ten)\b/i;
const CAPTION = /^(table|figure|fig\.?|chart|graph|map|box|appendix table)\s*\(?\d/i;
const TOP_WORDS = /^(abstract|summary|executive summary|acknowledg|dedication|declaration|approval|certificate|table of contents|contents|list of (tables|figures|abbreviations|acronyms|annex)|abbreviations|acronyms|definitions? of terms|operational definitions|introduction|background|literature review|review of (the )?literature|justification|rationale|objectives|methods?|methodology|materials and methods|patients and methods|subjects and methods|results?|findings|discussion|conclusions?|recommendations|limitations|references|bibliography|appendi|annex|الملخص|المستخلص|المقدمة|المنهجية|النتائج|المناقشة|الخلاصة|التوصيات|المراجع|(?:ال)?ملاحق|(?:ال)?ملحق)/i;

const MONTH = /^\d{1,2}(st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}\b/i;

const ABSTRACT_PART = /^(background|introduction|objectives?|aims?|methods?|materials and methods|patients and methods|results?|findings|conclusions?)\s*:?$/i;

// An abstract written as one block with its parts inside it: "Background: … Methods: … Results: …".
const inlineParts = (t) => new Set((t.match(/(?:^|[.\s])(background|objectives?|aims?|methods?|results?|findings|conclusions?)\s*:/gi) || []).map((x) => x.toLowerCase().replace(/[^a-z]/g, '').replace(/s$/, ''))).size >= 2;

const KINDS = [
  ['contents', /^(table of contents|contents|list of (tables|figures|abbreviations|acronyms|annex)|abbreviations|acronyms|المحتويات)/i],
  ['front', /^(acknowledg|dedication|declaration|approval|certificate|الإهداء|الشكر)/i],
  ['abstract', /^(abstract|summary|executive summary|الملخص|المستخلص)/i],
  ['introduction', /^(introduction|background|المقدمة)/i],
  ['literature', /^(literature review|review of (the )?literature)/i],
  ['methods', /^((objectives?|aims?)\s+(and|&)\s+(research\s+)?(methods?|methodology)|methods?|methodology|materials and methods|patients and methods|subjects and methods|research methodology|المنهجية|طرق البحث)/i],
  ['results', /^(results?|findings|النتائج)/i],
  ['discussion', /^(discussion|المناقشة)/i],
  ['conclusion', /^(conclusions?|recommendations|conclusion and recommendations|الخلاصة|التوصيات)/i],
  ['references', /^(references|bibliography|literature cited|المراجع)/i],
  ['appendix', /^(appendi|annex|questionnaire|data collection (sheet|form|tool)|consent form|(?:ال)?ملاحق|(?:ال)?ملحق|(?:ال)?استبيان|استمارة)/i],
];

const ARABIC = /[\u0600-\u06FF]/g;
const LATIN = /[A-Za-z]/g;
/** Whether a passage is written mostly in Arabic letters. */
export const mostlyArabic = (text) => {
  const ar = (String(text || '').match(ARABIC) || []).length;
  const en = (String(text || '').match(LATIN) || []).length;
  return ar > 20 && ar > en;
};

/** The heading's words without its number or "Chapter four:" in front. */
export function headingName(text) {
  return String(text || '').trim()
    .replace(/^chapter\s*\(?\s*([\divx]+|one|two|three|four|five|six|seven|eight|nine|ten)\s*\)?\s*[:.\-–]?\s*/i, '')
    .replace(/^\d{1,2}(\.\d{1,2}){0,3}[.)]?\s+/, '')
    .trim();
}

/** Which part of a paper a heading names, or '' when it is another heading. */
export function sectionKind(text) {
  const name = headingName(text);
  const canonical = sectionHeadingId(text);
  if (canonical === 'abstractAr') return 'abstract';
  if (canonical === 'dedication' || canonical === 'acknowledgements') return 'front';
  if (canonical) return canonical;
  return (KINDS.find(([, re]) => re.test(name)) || [''])[0];
}

const lettersOf = (s) => s.replace(/[^A-Za-z]/g, '');
const allCaps = (s) => { const l = lettersOf(s); return l.length >= 4 && l === l.toUpperCase(); };

/**
 * How deep a line sits as a heading: 1 for a chapter or a main section,
 * 2 for "3.1 …", 3 for "3.1.2 …"; 0 when it is not a heading.
 */
export function headingLevel(text) {
  const t = String(text || '').trim();
  // "Chapter Three: Methodology" keeps its colon; any other "Label: text" line is a sentence.
  if (!isHeading(t) || (/:\s+\S/.test(t) && !CHAPTER.test(t) && !/^(appendi|annex|(?:ال)?ملحق|(?:ال)?ملاحق)/i.test(t)) || CAPTION.test(t)) return 0;
  const name = headingName(t);
  // A row of a table read from a PDF: numbers and percentages, not a heading.
  if (/%|\d+\s*\(\d/.test(name) || (name.match(/\d+(\.\d+)?/g) || []).length > 1) return 0;
  if (!/[A-Za-z؀-ۿ]{2,}/.test(name)) return 0;
  // A cell of a table read as its own line: a range ("1 month - 2 months"), a date ("15 January")
  // or a count ("24 beds"), not a heading.
  if (/\d\s*(\p{L}+\s*)?(-|–|—|to)\s*\d/iu.test(t) || MONTH.test(t)) return 0;
  if (/^\d{1,3}\s+\p{Ll}/u.test(t) && name.split(/\s+/).length <= 3) return 0;
  // "To determine risk factors …" is an objective, not a heading.
  if (/^to\s+\p{Ll}/iu.test(t)) return 0;
  if (CHAPTER.test(t)) return 1;
  const num = t.match(NUMBERED);
  if (num) {
    const depth = num[1].split('.').filter(Boolean).length;
    if (depth > 1) return Math.min(depth, 3);
    if (TOP_WORDS.test(num[2]) || allCaps(num[2])) return 1;
    // "1. To assess …" is an objective in a list, not a heading.
    if (/^to\s/i.test(num[2])) return 0;
    return 1;
  }
  if (TOP_WORDS.test(t) || allCaps(t)) return 1;
  return 2;
}

/**
 * The document's sections as a tree.
 * [{ key, title, level, kind, ids: [own paragraph ids], children: [...] }]
 * key is the heading paragraph's id ('start' for the text before the first heading).
 * Each node's ids are the heading and its own paragraphs up to the next heading.
 */
const outlineOnce = perDoc((doc) => {
  const paras = doc?.paras || [];
  const top = [];
  const stack = [];
  let node = null;
  const englishDoc = !mostlyArabic(paras.map(cur).join('\n'));
  const arabicHead = (t) => (t.match(/[\u0600-\u06FF]/g) || []).length > (t.match(/[A-Za-z]/g) || []).length;
  const lone = (key, title, level) => ({ key, title, level, kind: sectionKind(title), ids: [], children: [] });
  // Numbered first-level headings count as headings only when the paper numbers its sections that way.
  const firsts = new Set();
  paras.forEach((p) => { const m = cur(p).trim().match(/^(\d{1,2})\.\d/); if (m) firsts.add(m[1]); });
  // "CHAPTER ONE" on a line of its own belongs to the heading under it, which
  // starts a new chapter, even when that heading reads like a part of the abstract.
  let chapterLine = null;
  paras.forEach((p, k) => {
    const text = cur(p).trim();
    if (!text) { if (node) node.ids.push(p.id); return; }
    if (CHAPTER.test(text) && !headingLevel(text) && text.split(/\s+/).length <= 3) {
      if (stack[0]?.kind === 'abstract') stack[0].closed = true;
      chapterLine = p.id;
      return;
    }
    let level = isContentsLine(doc, k) ? 0 : headingLevel(text);
    const afterChapter = chapterLine;
    if (afterChapter) {
      chapterLine = null;
      if (level) level = 1;
      else { if (!node) { node = lone('start', '', 1); top.push(node); stack.length = 0; stack.push(node); } node.ids.push(afterChapter); }
    }
    if (level === 1) {
      const m = text.match(/^(\d{1,2})[.)]?\s+(\S.*)$/);
      if (m && !TOP_WORDS.test(m[2]) && !allCaps(m[2]) && !firsts.has(m[1]) && /\s/.test(m[2])) level = 2;
    }
    const topNow = stack[0];
    // "Results" right under "Chapter Four: Results" is the same chapter, not a new one.
    if (level === 1 && !afterChapter && topNow?.kind && topNow.kind !== 'abstract' && sectionKind(text) === topNow.kind && !CHAPTER.test(text)) level = 2;
    // Background, Methods, Results … inside a structured abstract are its parts, not new chapters.
    // Once the abstract has its keywords, or was written as one block with its parts inline, it is over.
    if (level === 1 && !afterChapter && topNow?.kind === 'abstract' && !topNow.closed && ABSTRACT_PART.test(text)) {
      const part = text.toLowerCase().replace(/[:\s]+$/, '');
      if (!topNow.parts) topNow.parts = new Set();
      if (!topNow.parts.has(part)) { topNow.parts.add(part); level = 2; }
    }
    if (!level) {
      if (stack[0]?.kind === 'abstract' && (/^key\s?words?\s*[:：]/i.test(text) || (!stack[0].parts && (text.split(/\s+/).length > 60 || inlineParts(text))))) stack[0].closed = true;
      if (!node) { node = lone('start', '', 1); top.push(node); stack.length = 0; stack.push(node); }
      node.ids.push(p.id);
      return;
    }
    // Inside an appendix (a questionnaire, a data sheet) its items and sections stay
    // inside it: they are not chapters of the paper (owner's test, 2026-12-16).
    // Only another appendix, or the references, start a new top-level part.
    const inAppendix = stack[0]?.kind === 'appendix';
    if (inAppendix && level === 1 && !['appendix', 'references'].includes(sectionKind(text))) level = 2;
    const fresh = lone(p.id, text, level);
    if (afterChapter && level) fresh.ids.push(afterChapter);
    fresh.ids.push(p.id);
    // An Arabic abstract in an English paper has no English parts under it,
    // and it is a part of its own, not a subsection of the English abstract
    // (owner's test, 2026-12-17: the Arabic abstract was lost inside it).
    if (englishDoc && arabicHead(text)) {
      fresh.closed = true;
      const summary = /ملخص|مستخلص|خلاص|خالص/.test(text);
      if (stack[0] && !stack[0].arabicTop && !inAppendix && stack[0].kind !== 'references' && (stack[0].kind === 'abstract' || summary)) {
        fresh.level = 1;
        fresh.kind = 'abstract';
        fresh.arabicTop = true;
        stack.length = 0;
      }
    }
    while (stack.length && stack[stack.length - 1].level >= fresh.level) stack.pop();
    if (!stack.length || (stack.length === 1 && stack[0].key === 'start')) {
      fresh.level = 1;
      top.push(fresh);
      stack.length = 0;
    } else {
      stack[stack.length - 1].children.push(fresh);
    }
    stack.push(fresh);
    node = fresh;
  });
  const clean = (n) => { delete n.parts; delete n.closed; delete n.arabicTop; n.children.forEach(clean); };
  top.forEach(clean);
  // An Arabic part of an English paper (often a second abstract) is marked, so
  // English checks such as readability and rewording leave it alone (owner's test, 2026-12-16).
  const byId = new Map(paras.map((p) => [p.id, cur(p)]));
  const textOf = (n) => allIds(n).map((id) => byId.get(id) || '').join('\n');
  if (englishDoc) {
    for (const n of top) if (mostlyArabic(textOf(n))) n.arabic = true;
  }
  // The cover page of a thesis (university, faculty, title, author, supervisor)
  // comes before the first named part and is short: it is not a chapter to
  // review (owner's test, 2026-12-16: the review read only the cover).
  const firstNamed = top.findIndex((n) => n.kind);
  if (firstNamed > 0) {
    const before = top.slice(0, firstNamed);
    // A table of contents or list of tables read from a PDF (lines of dot
    // leaders) is not prose: it does not make the front matter look long.
    const prose = (n) => allIds(n).map((id) => byId.get(id) || '').filter((t) => !/\.{5,}|…{2,}/.test(t)).join('\n');
    const words = before.reduce((w, n) => w + (prose(n).match(/\S+/g) || []).length, 0);
    if (words <= 160) before.forEach((n) => { n.kind = 'cover'; });
  }
  return top;
});
export function outline(doc) { return outlineOnce(doc); }

/** Every node of the tree, depth first. */
export function flatten(nodes) {
  const out = [];
  const walk = (list, path) => list.forEach((n) => { out.push({ ...n, path }); walk(n.children, [...path, n]); });
  walk(nodes, []);
  return out;
}

/** All paragraph ids under a node, its children included, in order. */
export function allIds(node) {
  return [...node.ids, ...node.children.flatMap(allIds)];
}

/** The top-level section a paragraph belongs to: its key, or '' when not found. */
export function topOf(tree, paraId) {
  const found = tree.find((n) => allIds(n).includes(paraId));
  return found ? found.key : '';
}

/** The smallest section holding a paragraph. */
export function nodeOf(tree, paraId) {
  let best = null;
  for (const n of flatten(tree)) if (n.ids.includes(paraId)) best = n;
  return best;
}

/** What a section is called on screen. */
export function nodeTitle(n, tree = []) {
  if (n.key !== 'start') return n.title;
  return tree.length > 1 ? 'Title page' : 'Your text';
}

/**
 * The chapters shown on the enhance page. Front matter is hidden, unless a
 * review planned with an earlier chapter split left suggestions there: those
 * stay in view, so the count above the chapters and the chapters agree.
 */
export function shownChapters(tree = [], placed = new Map(), hide = null) {
  if (!hide) return tree;
  const holds = (n) => flatten([n]).some((x) => (placed.get(x.key) || []).length > 0);
  return tree.filter((n) => !hide(n) || holds(n));
}
