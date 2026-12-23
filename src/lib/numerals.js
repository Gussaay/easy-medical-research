// Numerals, as the owner settled them on 18 Dec 2026: Arabic-Indic (٠١٢٣) in
// Arabic prose, Latin (0123) in tables, reference lists and any technical
// value. A citation, a DOI, a p value or a date written in Arabic-Indic digits
// stops being a citation, a DOI, a p value or a date, so those stay Latin.
//
// The rule is applied to what is on screen, by looking at the text itself: a
// run of digits in Arabic prose becomes Arabic-Indic, a run that belongs to a
// technical token is left alone, and whole surfaces that are always technical
// (tables, reference lists, code, fields being typed into) are marked
// data-numerals="latin" and never touched.
import { toArabicIndic } from './brand.js';

const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

/** True when the text has at least one Arabic letter, so it is Arabic prose. */
export const hasArabic = (text) => ARABIC.test(String(text ?? ''));

const ARABIC_ALL = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g;
/** True when Arabic letters are at least as many as Latin ones. */
export function mostlyArabic(text) {
  const s = String(text ?? '');
  const ar = (s.match(ARABIC_ALL) || []).length;
  const la = (s.match(/[A-Za-z]/g) || []).length;
  return ar >= la;
}

// A digit run, with the decimal and thousands marks inside it (0.05, 1,250).
const RUN = /[0-9]+(?:[.,][0-9]+)*/g;

// What turns a run into a technical value: a Latin word beside it (ICD-10,
// COVID-19), a symbol that makes it part of an identifier or a formula
// (10.1002/abc, r=0.42, 3×10, 95%, #12).
const TECH_BEFORE = /[A-Za-z\\\-_=<>×+^#@%\[\]]/;
const TECH_AFTER = /[A-Za-z\\\-_=<>×+^#@%\[\]]/;

/** True when the digits at [start, end) belong to a technical value, not to prose. */
export function isTechnicalRun(text, start, end) {
  const run = text.slice(start, end);
  if (/[.,]/.test(run)) return true; // a decimal or a thousands mark
  const before = start > 0 ? text[start - 1] : '';
  const after = end < text.length ? text[end] : '';
  if (before === '/' || after === '/') {
    // A DOI or a path (10.1002/abc, doi/10.1002) is technical; a count written
    // as 12/69 or 0/0 is prose.
    let a = start;
    let b = end;
    while (a > 0 && !/\s/.test(text[a - 1])) a -= 1;
    while (b < text.length && !/\s/.test(text[b])) b += 1;
    if (/[A-Za-z.]/.test(text.slice(a, b))) return true;
  }
  return Boolean((before && TECH_BEFORE.test(before)) || (after && TECH_AFTER.test(after)));
}

// A text node that holds nothing but digits and punctuation ("2", "(12)"): a
// count on a tile or a badge, with no words of its own to show which language
// it belongs to.
const BARE = /^[\s0-9.,:;!?()/\-–—]*$/;

/**
 * The same text with its prose digits in Arabic-Indic. Latin text, and text
 * with no digits, comes back unchanged; a technical run keeps its Latin digits.
 * A bare number is only converted when it sits in Arabic text (arabicContext),
 * because a badge showing "2" carries no language of its own.
 */
export function arabicProseText(text, { arabicContext = false } = {}) {
  const s = String(text ?? '');
  if (!/[0-9]/.test(s)) return s;
  // Arabic prose is text written mostly in Arabic. An English text that quotes
  // an Arabic abstract is still English: reading any Arabic letter as Arabic
  // prose turned every year, count and table number of a polished English
  // thesis into Arabic-Indic digits on screen (Malaz test, 22 Dec 2026).
  const prose = hasArabic(s) && mostlyArabic(s);
  if (!prose && !(arabicContext && BARE.test(s))) return s;
  return s.replace(RUN, (run, offset) => (isTechnicalRun(s, offset, offset + run.length) ? run : toArabicIndic(run)));
}

/** True when the element sits inside Arabic text, in the interface or in the paper. */
const inArabic = (node) => Boolean(node?.parentElement?.closest('[dir="rtl"], [lang="ar"]'));

// Surfaces that are technical by nature, or that someone is typing into:
// a table's numbers, a reference list, code, a form field, a drawing.
export const SKIP_SELECTOR = [
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption',
  'pre', 'code', 'kbd', 'samp', 'script', 'style', 'svg', 'math', 'canvas',
  'textarea', 'input', 'select', 'option',
  '[contenteditable]', '[contenteditable="true"]', '[data-numerals="latin"]',
  '.tabular-nums', '.tnum',
].join(',');

const skip = (node) => {
  const parent = node?.parentElement;
  return !parent || Boolean(parent.closest(SKIP_SELECTOR));
};

/** Rewrites the text nodes under root that are Arabic prose. Returns how many changed. */
export function localizeTree(root) {
  if (!root || typeof document === 'undefined') return 0;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  let changed = 0;
  for (const node of nodes) {
    if (skip(node)) continue;
    const next = arabicProseText(node.nodeValue, { arabicContext: inArabic(node) });
    if (next !== node.nodeValue) {
      node.nodeValue = next;
      changed += 1;
    }
  }
  return changed;
}

/**
 * Applies the numeral rule now and to everything the app renders later.
 * Returns a function that stops watching.
 */
export function watchNumerals(doc = typeof document === 'undefined' ? null : document) {
  if (!doc?.body) return () => {};
  localizeTree(doc.body);
  if (typeof MutationObserver === 'undefined') return () => {};
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'characterData') {
        const node = record.target;
        if (skip(node)) continue;
        const next = arabicProseText(node.nodeValue, { arabicContext: inArabic(node) });
        // Writing the same text again would wake the observer for nothing.
        if (next !== node.nodeValue) node.nodeValue = next;
        continue;
      }
      for (const added of record.addedNodes) {
        if (added.nodeType === 1) localizeTree(added);
        else if (added.nodeType === 3 && !skip(added)) {
          const next = arabicProseText(added.nodeValue, { arabicContext: inArabic(added) });
          if (next !== added.nodeValue) added.nodeValue = next;
        }
      }
    }
  });
  observer.observe(doc.body, { childList: true, subtree: true, characterData: true });
  return () => observer.disconnect();
}
