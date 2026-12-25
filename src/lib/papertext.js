// Small readings of a paper's text that every screen must make the same way: what a
// printed page leaves behind, the paper's title, how many figures and tables it has,
// and which statements it really carries. One reading each, so two screens can never
// disagree (test on a real thesis, 24 Dec 2026: 302 abstract words on one page and 592
// on another; 12 figures counted as 24). Pure functions, tested.
import { guessDocTitle, sectionSpans } from './manuscript.js';

// "8 | P a g e", "8 | Page", "P a g e | 8", "Page 8 of 90".
const PAGE = 'P\\s?a\\s?g\\s?e';
const MARK = new RegExp(`\\b\\d{1,4}\\s*[|/]\\s*${PAGE}\\b|\\b${PAGE}\\s*[|/]\\s*\\d{1,4}\\b`, 'gi');
const MARK_LINE = new RegExp(`^\\s*(?:${PAGE}\\s+\\d{1,4}(?:\\s+of\\s+\\d{1,4})?)\\s*$`, 'i');

/** The text without the page footers a PDF leaves in it. Text without any comes back as it was. */
export function stripPageMarks(text) {
  const src = String(text || '');
  if (!/p\s?a\s?g\s?e/i.test(src)) return src;
  const out = [];
  for (const line of src.split('\n')) {
    if (MARK_LINE.test(line)) continue;
    const kept = line.replace(MARK, ' ');
    if (kept === line) { out.push(line); continue; }
    const tidy = kept.replace(/[ \t]{2,}/g, ' ').trim();
    if (tidy) out.push(tidy);
  }
  return out.join('\n');
}

/** A contents line with dotted leaders: "3.1 Objectives ........ 25". */
export const isDottedLine = (line) => /(?:\.{4,}|…{2,}|(?:\. ){4,})\s*\d{1,4}\s*$/.test(String(line || ''));

const ORG = /^(the\s+)?(republic|ministry|federal|university|faculty|college|school|department|institute|council|board|academy|hospital)\b|\b(council|board|ministry|university|faculty|college|department|institute|academy)\b(?!.*\b(among|prevalence|factors?|effect|knowledge|assessment)\b)/i;

/**
 * The paper's title. A cover page puts the institution first and the title further down,
 * so the first line is the title only when it reads like one.
 */
export function paperTitle(text, name = '') {
  const front = (sectionSpans(text).find((s) => s.id === 'front')?.body || '').trim();
  const lines = front.split('\n').map((l) => l.trim()).filter(Boolean);
  const first = lines[0] || String(text || '').split('\n').map((l) => l.trim()).find(Boolean) || '';
  // A paper that opens with its title: nothing above the abstract reads as a cover page.
  if (lines.length <= 1 || (!ORG.test(first) && !lines.slice(0, 12).some((l) => ORG.test(l) && l.split(/\s+/).length <= 8) && first.split(/\s+/).length >= 4)) return first;
  return guessDocTitle(front, name) || first;
}

const NUMS = '(\\d{1,2}(?!\\d)(?:\\.\\d{1,2}(?!\\d))?)';
const numbersOf = (text, word) => {
  const found = new Set();
  const re = new RegExp(`(?:^|[^\\p{L}])(?:${word})\\s*[(\\[]?\\s*${NUMS}((?:\\s*(?:,|and|&|to|[-–])\\s*(?:and\\s*)?${NUMS})*)`, 'giu');
  for (const m of text.matchAll(re)) {
    found.add(m[1]);
    for (const n of String(m[2] || '').matchAll(/\d{1,2}(?:\.\d{1,2})?/g)) found.add(n[0]);
  }
  return found.size;
};

/**
 * How many figures and tables the paper has: each number once, however often the text
 * points to it, and never from the list of figures, the list of tables or the references.
 */
export function figureCounts(text) {
  const body = bodyLines(text);
  const drawn = (body.match(/^\[\[figure:\d+\]\]\s*$/gm) || []).length;
  return {
    figures: numbersOf(body, 'figures?|figs?\\.?|شكل|الشكل') || drawn,
    tables: numbersOf(body, 'tables?|جدول|الجدول'),
  };
}

/** The paper's own words: no contents pages, no dotted contents lines, no reference list. */
export function bodyLines(text) {
  return sectionSpans(stripPageMarks(text))
    .filter((s) => s.id !== 'references' && s.id !== 'contents')
    .map((s) => s.full).join('\n')
    .split('\n').filter((l) => !isDottedLine(l)).join('\n');
}

// ---------------------------------------------------------------- statements

/** How each statement is recognised in a manuscript: the statement itself, not a word that also occurs elsewhere. */
export const STATEMENT_TESTS = {
  ethics: /ethic(s|al)\s+(approval|committee|review|clearance)|\birb\b|institutional review board|لجنة الأخلاقيات|موافقة أخلاقية/i,
  consent: /informed consent|written consent|verbal consent|consent was (obtained|taken)|consent for publication|الموافقة المستنيرة/i,
  funding: /\bfunding\s*(statement|source|:)|^\s*funding\s*$|\bfunded by\b|\bgrant\s*(no|number|from|#)|financial support|no (specific|external) (grant|fund)|(received|receive|without|no) (any )?(external |specific )?funding|التمويل|منحة/im,
  conflicts: /competing interests?|conflicts? of interests?|no conflicts?|تضارب المصالح/i,
  data: /data (availability|sharing|(are|is) (freely |publicly |openly )?available)|availability of data|data[^.\n]{0,60}available (from|on|upon)\b|available on (reasonable )?request|إتاحة البيانات/i,
  contributions: /authors?['’]?s?['’]? contributions?|\bCRediT (author|taxonomy|statement|roles)|contributed (equally|to (the )?(conception|concept|design|study design|data (collection|analysis)|analysis|interpretation|drafting|writing|manuscript))|all authors (read|approved|contributed)|إسهامات المؤلفين/i,
  acknowledgements: /acknowledg|شكر وتقدير/i,
  registration: /clinicaltrials\.gov|\bNCT\d{8}\b|\bISRCTN|\bPACTR\d+|\bPROSPERO\b(?!us)|\bCRD\d{6,}|(trial|study|protocol|review)[^.\n]{0,50}\b(was |were |is |been )?(prospectively |retrospectively |not )?registered\b|(trial|protocol|study|review) registration|registration (number|no\.?)\s*[:#]?\s*[A-Z0-9]{3,}/i,
};

/** Which statements the paper carries, read from its own text and not from its contents pages or references. */
export function statementsIn(text) {
  // What follows the reference list (declarations often do) is still the paper's own.
  const own = bodyLines(text);
  return Object.fromEntries(Object.entries(STATEMENT_TESTS).map(([k, re]) => [k, re.test(own)]));
}

/** Registration is asked of trials and systematic reviews; for any other design it does not apply. */
export const needsRegistration = (designId) => ['rct', 'sr'].includes(designId);

// ---------------------------------------------------------------- spacing

const JOINERS = 'than|of|and|or|to|at|was|were|is|are|in|by|from|with|about|only|between|over|under|least|most|nearly|almost';

/**
 * One spacing rule for the whole app: one space between words, none before a comma or a full
 * stop, one after it, and one between a word and the number it was typed against ("than10").
 * A decimal (.05), a web address and an initial (J.K.) are left as they are.
 */
export function tidySpacing(text) {
  return String(text || '')
    .replace(/[ \t]{2,}/g, ' ')
    // "stunting, .In the study" has one mark too many: the full stop ends the sentence.
    .replace(/,\s*\.(?=\s|$|\p{L})/gu, '.')
    .replace(/[ \t]+([,;:!?]+|\.(?!\d))(?=(\p{L})?)/gu, (m, mark, next) => `${mark}${next ? ' ' : ''}`)
    .replace(/(\p{L}{2,}|\d%|[)\]])([,;])(?=\p{L})/gu, '$1$2 ')
    .replace(/(?<![\w./@-])(\p{Ll}{2,})\.(?=\p{Lu}\p{Ll})/gu, '$1. ')
    // After a citation or a bracket too: "[2].The".
    .replace(/([)\]])\.(?=\p{Lu}\p{Ll})/gu, '$1. ')
    .replace(new RegExp(`\\b(${JOINERS})(?=\\d)`, 'gi'), '$1 ')
    .replace(/[ \t]+([)\]])/g, '$1')
    // One way to write a percentage in English: 10%.
    .replace(/(\d)[ \t]+%/g, '$1%');
}
