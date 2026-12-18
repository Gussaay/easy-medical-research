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

/** Words in a piece of text: runs of non-space characters, the way Word counts. */
export function countWords(text) {
  return (String(text || '').match(/\S+/g) || []).length;
}

const REFS_HEAD = /^\s*(?:\d+\.?\s*)?(references|bibliography|literature cited|المراجع)\s*:?\s*$/im;
const ABSTRACT_HEAD = /^\s*(?:\d+\.?\s*)?(abstract|summary|الملخص|المستخلص)\s*:?\s*$/im;
// A structured abstract carries its own sub-headings (Background, Methods,
// Results, Conclusions). Those are part of the abstract, not the end of it.
const ABSTRACT_SUB = /^\s*(background|objectives?|aims?|purpose|methods?|materials and methods|patients and methods|subjects and methods|results?|findings|conclusions?|recommendations)\s*:?\s*$/i;
// A sub-heading with its sentence on the same line ("Methods: 210 infants
// were measured.") is still the abstract's own text.
const SUB_INLINE = /^\s*(background|objectives?|aims?|purpose|methods?|materials and methods|patients and methods|subjects and methods|results?|findings|conclusions?|recommendations)\s*:/i;
// The first real section heading after the abstract ends it.
const ABSTRACT_END = /^\s*(?:\d+\.?\s*)?(keywords?|key\s?words|introduction|methods?|materials and methods|patients and methods|results?|discussion|conclusions?|acknowledge?ments?|funding|conflicts? of interest|author contributions?|data availability|chapter\s+\d+|الكلمات المفتاحية|المقدمة|المنهجية|النتائج|المناقشة|الخلاصة)\b/i;

/**
 * The document cut where the numbers need it: everything before the reference
 * list, the reference list itself, and the abstract on its own.
 */
export function paperParts(text) {
  const whole = String(text || '').replace(/\r/g, '');
  const lines = whole.split('\n');
  let refAt = -1;
  let absAt = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (refAt < 0 && REFS_HEAD.test(lines[i])) { refAt = i; continue; }
    if (absAt < 0 && refAt < 0 && ABSTRACT_HEAD.test(lines[i])) { absAt = i; }
  }
  const body = refAt >= 0 ? lines.slice(0, refAt).join('\n') : whole;
  const references = refAt >= 0 ? lines.slice(refAt).join('\n') : '';
  let abstract = '';
  if (absAt >= 0) {
    const end = lines.findIndex((line, i) => i > absAt && (REFS_HEAD.test(line)
      || (ABSTRACT_END.test(line) && !ABSTRACT_SUB.test(line) && !SUB_INLINE.test(line))));
    const stop = end > absAt ? end : lines.length;
    // A bare "Abstract" heading is a label, not a word of the abstract.
    const from = /^\s*(?:\d+\.?\s*)?(abstract|summary|الملخص|المستخلص)\s*:?\s*$/i.test(lines[absAt]) ? absAt + 1 : absAt;
    abstract = lines.slice(from, stop).join('\n');
  }
  return { whole, body, references, abstract };
}

/**
 * The four numbers, each with the definition to put on screen.
 * whole = withoutReferences + references, always.
 */
export function paperCounts(text) {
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
      references: 'the reference list only',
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
