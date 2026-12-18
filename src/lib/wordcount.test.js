import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paperCounts, paperParts, countWords, countLabel } from './wordcount.js';
import { paperWords, textWords, analyseManuscript } from './manuscript.js';
import { paperFacts, submissionCopy, copySummaryLine } from './journalProfiles.js';
import { SEEDED_PROFILES } from './journalProfiles.data.js';

// One paper, the shape the tester used: title, structured abstract, keywords,
// five sections and a reference list. Every number below is read off it.
const PAPER = [
  'Growth faltering among institutionalised infants in Khartoum',
  'Abstract',
  'Background: Malnutrition is common in orphanages in Sudan and is often missed.',
  'Methods: We measured 210 infants aged 2 to 5 years in three orphanages.',
  'Results: 38% of the infants were stunted and 18.5% had severe acute malnutrition.',
  'Conclusions: Screening for malnutrition should be routine when a child is admitted.',
  'Keywords: growth faltering; malnutrition; orphanage; Sudan',
  'Introduction',
  'Institutional care is common in Sudan and growth faltering follows it closely.',
  'Methods',
  'We measured 210 infants in three orphanages between January and March 2025.',
  'Results',
  'Stunting affected 38% of the infants, higher than the community estimate of 21%.',
  'Discussion',
  'The figure is higher than the community estimate and agrees with earlier Khartoum work.',
  'Conclusion',
  'Screening should be routine on admission and growth should be plotted every month.',
  'References',
  '1. Frank DA, Zeisel SH. Failure to thrive. Pediatr Clin North Am. 1988;35:1187-1206.',
  '2. Maggioni A, Lifshitz F. Nutritional management. Pediatr Clin North Am. 1995;42:791-810.',
].join('\n');

test('one counter: every surface that shows a word count shows this number', () => {
  const counts = paperCounts(PAPER);
  const facts = paperFacts(PAPER);
  const profile = SEEDED_PROFILES.find((p) => p.id === 'sjp');
  const copy = submissionCopy(PAPER, profile);

  // The headline number, and the places that show it.
  const surfaces = {
    'wordcount.paperCounts': counts.withoutReferences,
    'manuscript.paperWords (project header, editor, journal fit)': paperWords(PAPER),
    'manuscript.textWords (editor after its rebuild)': textWords(PAPER),
    'manuscript.analyseManuscript': analyseManuscript(PAPER).words,
    'journalProfiles.paperFacts (journal fit page)': facts.words,
    'submissionCopy.wordCheck.keptFromPaper (the panel line)': copy.wordCheck.keptFromPaper,
  };
  for (const [name, value] of Object.entries(surfaces)) {
    assert.equal(value, counts.withoutReferences, `${name} must show ${counts.withoutReferences}, not ${value}`);
  }
  // The panel's sentence carries the same number, not a second one.
  const line = copySummaryLine(copy);
  assert.ok(line.includes(counts.withoutReferences.toLocaleString()), `the panel says: ${line}`);
});

test('the four quantities are defined, they add up, and each one says what it is', () => {
  const c = paperCounts(PAPER);
  assert.equal(c.whole, c.withoutReferences + c.references, 'the parts make the whole');
  assert.ok(c.abstract > 0 && c.abstract < c.withoutReferences);
  assert.equal(c.mainText, c.withoutReferences - c.abstract);
  assert.ok(c.references > 0);
  // Two different numbers can never be read as one: each carries its definition.
  for (const key of ['whole', 'withoutReferences', 'abstract', 'mainText', 'references']) {
    assert.ok(c.definitions[key], `${key} has a definition to show`);
    assert.match(countLabel(c, key), /words \(/);
  }
  assert.notEqual(c.whole, c.withoutReferences, 'whole and without references are different quantities');
  assert.equal(countWords(''), 0);
});

test('the submission copy declares the paper\'s count, not its own', () => {
  const profile = SEEDED_PROFILES.find((p) => p.id === 'sjp');
  const copy = submissionCopy(PAPER, profile);
  const stated = Number((copy.copy.match(/Word count: ([\d,]+) main text/) || [])[1]?.replace(/,/g, ''));
  const doc = paperCounts(PAPER);
  // A number about the research is measured on the research. The copy's own
  // title page, keywords line and declarations are the app's words, not his.
  assert.equal(stated, doc.mainText, 'the title page states the paper\'s main text');
  assert.equal(stated, copy.wordCheck.titlePageSays);
  assert.ok(copy.wordCheck.copyMainText >= doc.mainText, 'the copy is at least as long as the paper it carries');
  // The abstract is the paper's too, and a shortened one is labelled as the copy's.
  const statedAbstract = Number((copy.copy.match(/main text, ([\d,]+) abstract/) || [])[1]?.replace(/,/g, ''));
  assert.equal(statedAbstract, doc.abstract, 'the title page states the paper\'s abstract');
  assert.equal(copy.wordCheck.keptFromPaper, doc.withoutReferences);
  assert.notEqual(copy.wordCheck.copy, copy.wordCheck.keptFromPaper, 'the copy has inserted parts of its own');
});

test('a document cut only where the numbers need it: references, abstract, and the rest', () => {
  const parts = paperParts(PAPER);
  assert.ok(parts.references.startsWith('References'));
  assert.ok(!parts.body.includes('Pediatr Clin North Am'));
  assert.ok(parts.abstract.includes('Malnutrition is common in orphanages'));
  assert.ok(!parts.abstract.includes('Screening should be routine on admission and growth'), 'the abstract ends at the next heading');
});
