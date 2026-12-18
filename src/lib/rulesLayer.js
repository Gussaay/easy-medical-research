// Layer one: what rules settle, before any model is asked.
//
// The owner's evidence for building this first (19 Dec 2026): the same paper was
// reported as 9,206, 9,629 and 9,931 words across runs, because counting went
// through a model. Counting is arithmetic; a model must never do it. So this
// layer answers the questions that rules can answer, and returns a clear "not
// settled" for the ones they cannot, which is the only case that reaches a model.
//
// Four tasks are settled here:
//   counts     the one counter (lib/wordcount.js), never a model
//   sections   the manuscript's own headings, found by pattern
//   reference  a reference string tidied to the app's shape
//   quote      whether a quoted passage really appears in its source
//
// Every answer carries how it was reached, and recordSettled() puts a
// answeredBy:'rules' row in the same log the models write to, so the admin page
// can count what never needed a provider.
import { paperCounts, countWords } from './wordcount.js';
import { recordCall } from './aiCallLog.js';

/** Every answer has this shape: settled or not, with the reason either way. */
const settled = (value, why) => ({ settled: true, value, answeredBy: 'rules', why });
const open = (why) => ({ settled: false, answeredBy: 'rules', why });

/** The one counter, with the definition each number carries. */
export function settleCounts(text) {
  const counts = paperCounts(String(text || ''));
  return settled(counts, 'counted by lib/wordcount.js, the app\'s only counter');
}

// The heading names a medical manuscript uses, and what each one is.
const SECTION_NAMES = new Map([
  ['abstract', 'abstract'], ['summary', 'abstract'], ['الملخص', 'abstract'],
  ['introduction', 'introduction'], ['background', 'introduction'], ['المقدمة', 'introduction'],
  ['method', 'methods'], ['methods', 'methods'], ['materials and methods', 'methods'],
  ['patients and methods', 'methods'], ['subjects and methods', 'methods'], ['methodology', 'methods'], ['المنهجية', 'methods'],
  ['result', 'results'], ['results', 'results'], ['findings', 'results'], ['النتائج', 'results'],
  ['discussion', 'discussion'], ['المناقشة', 'discussion'],
  ['conclusion', 'conclusion'], ['conclusions', 'conclusion'], ['الخلاصة', 'conclusion'],
  ['references', 'references'], ['bibliography', 'references'], ['literature cited', 'references'], ['المراجع', 'references'],
]);

/** A line as a heading: no numbering, no trailing colon, no stray spaces. */
const asHeading = (line) => String(line || '')
  .replace(/^\s*(?:\d+\.?|chapter\s+\d+\.?)\s*/i, '')
  .replace(/\s*:\s*$/, '')
  .replace(/\s+/g, ' ')
  .trim()
  .toLowerCase();

/**
 * Which standard sections the text really has, in the order they appear. A
 * heading is a line of its own: a sentence that happens to begin with the word
 * "Methods" is not a heading, and this layer never guesses that it is.
 */
export function settleSections(text) {
  const found = [];
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  lines.forEach((line, at) => {
    const id = SECTION_NAMES.get(asHeading(line));
    if (id && !found.some((f) => f.id === id)) found.push({ id, at });
  });
  if (!found.length) return open('no standard heading found, so the structure needs a reader');
  return settled(found.map((f) => f.id), 'standard headings found, one per line');
}

/** A reference tidied to one shape: collapsed spaces, no stray punctuation at the ends. */
export function settleReference(raw) {
  const text = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!text) return open('an empty reference is not a reference');
  const tidy = text
    .replace(/\s*\.\s*$/, '')
    .replace(/\s*,\s*$/, '')
    .replace(/\s+et\s+al\.?/gi, ' et al.')
    .replace(/\s*\.\s*\./g, '.');
  const year = (tidy.match(/\((\d{4})[a-z]?\)|\b(19|20)\d{2}\b/) || [])[0] || '';
  if (!year) return open('no year in the reference, so its identity needs a reader');
  return settled({ text: `${tidy}.`, year: String(year).replace(/[()]/g, '') }, 'tidied by pattern, and a year is present');
}

// The same passage can be quoted with different dashes, quotes and spacing.
const normalise = (s) => String(s || '')
  .replace(/[\u2018\u2019\u201B\u2032]/g, "'")
  .replace(/[\u201C\u201D\u2033]/g, '"')
  .replace(/[\u2013\u2014]/g, '-')
  .replace(/\s+/g, ' ')
  .trim()
  .toLowerCase();

/** Does this quotation really appear in that source? An ellipsis splits it into parts. */
export function settleQuote(quote, source) {
  const parts = normalise(quote).split(/\s*(?:\.\.\.|\u2026)\s*/).filter(Boolean);
  if (!parts.length) return open('the quotation is empty');
  const body = normalise(source);
  if (!body) return open('there is no source text to check against');
  const missing = parts.filter((p) => !body.includes(p));
  if (!missing.length) return settled({ exists: true, parts: parts.length }, 'every part of the quotation appears word for word');
  return settled({ exists: false, missing: missing.length, parts: parts.length }, 'a part of the quotation is not in the source word for word');
}

/** The one entry point: what this task is, settled by rules or handed to a model. */
export function settle(task, input) {
  switch (task) {
    case 'counts': return settleCounts(input);
    case 'sections': return settleSections(input);
    case 'reference': return settleReference(input);
    case 'quote': return settleQuote(input?.quote, input?.source);
    default: return open(`no rule for ${task}`);
  }
}

/**
 * Put a rules answer in the log, so the admin page and the usage analysis can
 * count what never reached a provider. It records the task, that rules answered,
 * how long it took, and nothing else: no prompt, no text, no key.
 */
export function recordSettled(task, { ms = 0, capability = 'rules' } = {}) {
  return recordCall({
    task, capability, answeredBy: 'rules', provider: 'rules', model: 'rules',
    key: 'none', chars: 0, ms: Math.max(0, Math.round(ms)), ok: true, accepted: true,
  });
}

/** Words in a passage, for a caller that only needs the number. */
export const wordsIn = (text) => countWords(text);
