// One counter for the whole app, and one definition for each number it shows.
//
// Tester, 18 Dec 2026: the same paper showed 9,656 main text on the submission
// copy's title page, 9,206 without references on the project header and the
// journal fit page, 9,931 for the copy's own text before its references, and
// 11,560 "word for word" in the panel against 11,566 in the document record.
// Four numbers, because there were several counters and several texts: some
// counted the paper as typed, some the copy with its inserted title page and
// declarations, some tokenised differently, and none said which text it had
// counted.
//
// This module is the only counter. Every surface asks it, and every number it
// returns carries the definition to show beside it, so two different numbers
// can never be presented as if they measured the same thing.

import { sectionSpans } from './manuscript.js';
import { isDottedLine, stripPageMarks } from './papertext.js';

/** Words in a piece of text: runs of non-space characters, the way Word counts. */
export function countWords(text) {
  return (String(text || '').match(/\S+/g) || []).length;
}

/** The abstract on its own, without a keywords line that sits inside it. */
export function abstractBody(text) {
  // A contents page also has a line that says "Abstract": the abstract is the one with the words.
  const src = String(text || '').split('\n').filter((l) => !isDottedLine(l)).join('\n');
  const span = sectionSpans(src).filter((x) => x.id === 'abstract').sort((a, b) => countWords(b.body) - countWords(a.body))[0];
  if (!span) return '';
  const lines = span.body.split('\n');
  const kw = lines.findIndex((l) => /^\s*(key\s*words?|الكلمات المفتاحية)\s*[:：-]/i.test(l));
  return (kw >= 0 ? lines.slice(0, kw) : lines).join('\n').trim();
}

/**
 * The document cut where the numbers need it: everything before the reference
 * list, the reference list itself, and the abstract on its own.
 */
export function paperParts(text) {
  // A page footer ("8 | P a g e") is the printer's, not the author's: it is in no count.
  const whole = stripPageMarks(String(text || '').replace(/\r/g, ''));
  // The same section spans as manuscript analysis. Where a contents page
  // has a duplicate References label, choose the substantive list.
  const reference = sectionSpans(whole).filter(x => x.id === 'references')
    .sort((a, b) => countWords(b.body) - countWords(a.body))[0];
  const refAt = reference?.from ?? -1;
  const body = refAt >= 0 ? whole.slice(0, refAt).trimEnd() : whole;
  const references = refAt >= 0 ? whole.slice(refAt) : '';
  // The abstract is the section every other screen calls the abstract (manuscript.js), so a
  // thesis's Arabic abstract or a keywords line is never counted with it (24 Dec 2026).
  const abstract = abstractBody(body);
  return { whole, body, references, abstract };
}

/**
 * The four numbers, each with the definition to put on screen.
 * whole = withoutReferences + references, always.
 */
export function paperCounts(text) {
  // Several screens ask for the same text one after another: the last few answers are kept.
  const key = String(text || '');
  const had = kept.find((k) => k.key === key);
  if (had) return { ...had.out };
  const out = countParts(key);
  kept = [{ key, out }, ...kept].slice(0, 4);
  return { ...out };
}
let kept = [];

function countParts(text) {
  const { whole, body, references, abstract } = paperParts(text);
  const wholeWords = countWords(whole);
  const referenceWords = countWords(references);
  const withoutReferences = countWords(body);
  const abstractWords = countWords(abstract);
  return {
    whole: wholeWords,
    references: referenceWords,
    withoutReferences,
    abstract: abstractWords,
    mainText: Math.max(0, withoutReferences - abstractWords),
    definitions: {
      whole: 'every word in the document, references included',
      references: 'the reference section and any later material',
      withoutReferences: 'every word before the reference list',
      abstract: 'the abstract section only',
      mainText: 'every word before the reference list, except the abstract',
    },
  };
}

/** A number with the definition beside it, for a screen that shows a count. */
export function countLabel(counts, key) {
  const value = counts?.[key];
  if (!Number.isFinite(value)) return '';
  return `${value.toLocaleString()} words (${counts.definitions[key]})`;
}
