// One number, one meaning, everywhere it is shown.
//
// The same paper carried three main-text figures in one build: the header's, the
// copy's own title page (which counted the copy, including the title page and
// keywords line the app had just added), and the copy's text before its
// reference list. Two abstract figures, too. This test runs the document and the
// copy and compares every count either of them displays, so a number that drifts
// between surfaces fails here instead of reaching a journal as a declaration.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { submissionCopy, prepareForJournal, paperFacts } from './journalProfiles.js';
import { SEEDED_PROFILES } from './journalProfiles.data.js';
import { paperCounts } from './wordcount.js';

const PAPER = [
  'Prevalence of Failure to Thrive Among Infants Under Six Months',
  'Abstract',
  'Malnutrition is common in orphanages. We measured the prevalence of failure to thrive in three orphanages in Khartoum.',
  'Introduction',
  'Failure to thrive is a common problem in orphanages in Sudan.',
  'Literature Review',
  'Earlier studies reported a wide range of prevalence figures across the region.',
  'Methods',
  'A cross-sectional descriptive study was conducted in three orphanages.',
  'Results',
  '38% of the infants were stunted.',
  'Discussion',
  'This agrees with earlier work from the region.',
  'Conclusion',
  'Screening should be routine on admission.',
  'References',
  '1. WHO. Child growth standards. 2006.',
].join('\n');

const declared = (copy) => {
  const m = String(copy).match(/Word count: ([\d,]+) main text, ([\d,]+) abstract/);
  return m ? { mainText: Number(m[1].replace(/,/g, '')), abstract: Number(m[2].replace(/,/g, '')) } : null;
};

test('the copy title page declares the paper\'s own numbers, on every profile', () => {
  const doc = paperCounts(PAPER);
  for (const profile of SEEDED_PROFILES) {
    const out = submissionCopy(PAPER, profile);
    const said = declared(out.copy);
    assert.ok(said, `${profile.id}: the title page states a count`);
    assert.equal(said.mainText, doc.mainText, `${profile.id}: main text is the paper's, not the copy's`);
    assert.equal(said.abstract, doc.abstract, `${profile.id}: the abstract is the paper's, not the copy's`);
    assert.equal(out.wordCheck.titlePageSays, doc.mainText, `${profile.id}: the record agrees with the page`);
  }
});

test('the numbers the journal-fit panel shows are the numbers the copy declares', () => {
  const facts = paperFacts(PAPER);
  const profile = SEEDED_PROFILES.find((p) => p.id === 'sjp') || SEEDED_PROFILES[0];
  const out = submissionCopy(PAPER, profile);
  const said = declared(out.copy);
  // The header and the fit panel read paperFacts; the copy reads the same counter.
  assert.equal(facts.mainWords, said.mainText, 'the fit panel and the title page agree');
  assert.equal(facts.abstractWords, said.abstract, 'the abstract agrees too');
});

test('a copy whose abstract was shortened says so, as the copy\'s, and not as the paper\'s', () => {
  const longAbstract = ['Abstract', 'word '.repeat(400).trim(), 'Introduction', 'Body text follows here.'].join('\n');
  const profile = SEEDED_PROFILES.find((p) => p.id === 'sjp') || SEEDED_PROFILES[0];
  const prepared = prepareForJournal(longAbstract, profile, {});
  const shaped = prepared.abstract.words;
  const doc = paperCounts(longAbstract);
  if (shaped === doc.abstract) return; // no limit applied to this profile: nothing to label
  // The declaration stays the paper's; the shortened length is named as the copy's.
  assert.match(prepared.titlePage, new RegExp(`Word count: [\\d,]+ main text, ${doc.abstract} abstract`));
  assert.match(prepared.titlePage, new RegExp(`Abstract in this copy: ${shaped} words`));
  assert.match(prepared.titlePage, /the author's abstract is/);
});

test('no surface shows a main-text count that is not the paper\'s', () => {
  const doc = paperCounts(PAPER);
  const profile = SEEDED_PROFILES.find((p) => p.id === 'sjp') || SEEDED_PROFILES[0];
  const out = submissionCopy(PAPER, profile);
  const numbers = [...String(out.copy).matchAll(/Word count: ([\d,]+) main text/g)].map((m) => Number(m[1].replace(/,/g, '')));
  assert.ok(numbers.length >= 1);
  for (const n of numbers) assert.equal(n, doc.mainText, 'every stated main-text figure is the paper\'s');
  // And the copy's own size is kept as its own fact, never printed as the paper's.
  assert.equal(typeof out.wordCheck.copyMainText, 'number');
  assert.ok(out.wordCheck.copyMainText > 0);
});
