import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitSections, unmatchedHeadings, sectionSpans } from './manuscript.js';
import { paperFacts } from './journalProfiles.js';

// The shape of the tester's own thesis: a contents line, then a chapter whose
// heading names two things, then its parts.
const THESIS = [
  'Prevalence of Failure to Thrive Among Infants Under Six Months',
  'Table of contents',
  'Chapter (3) Objectives and Methodology ......................................... 25',
  'Chapter (3)',
  'Objectives and Methodology',
  'A cross-sectional, institutional-based study was conducted in three orphanages.',
  'Statistical methods/analysis',
  'T tests compared the two groups.',
  'Chapter (4)',
  'Results',
  '38% of the infants were stunted.',
  'Discussion',
  'The figure is higher than the community estimate.',
  'Conclusion',
  'Screening should be routine on admission.',
  'References',
  '1. Frank DA, Zeisel SH. Failure to thrive. 1988;35:1187-1206.',
].join('\n');

test('a heading that names two things is found, and the section it names last is the section', () => {
  const s = splitSections(THESIS);
  assert.ok((s.methods || '').trim(), 'the chapter headed "Objectives and Methodology" is the Methods section');
  assert.match(s.methods, /cross-sectional/);
  // The contents line for the same chapter is not a heading.
  assert.ok(!/\.{3,}/.test(s.methods), 'a contents line never starts a section');
});

test('the app names the heading it used, and the headings it could not place', () => {
  const facts = paperFacts(THESIS);
  assert.equal(facts.headings.methods, 'Objectives and Methodology');
  assert.ok(facts.unmatchedHeadings.includes('Statistical methods/analysis'), 'an unplaced heading is named, not swallowed');
  assert.ok(!facts.unmatchedHeadings.includes('Objectives and Methodology'), 'a heading it did place is not reported as unplaced');
});

test('an unrecognised heading is named rather than silently changing the count', () => {
  const odd = THESIS.replace(/Objectives and Methodology/g, 'The way the work was done');
  const facts = paperFacts(odd);
  assert.ok(facts.sectionsMissing.includes('methods'), 'the section is honestly missing');
  assert.ok(facts.unmatchedHeadings.includes('The way the work was done'), 'the heading it could not place is named');
  // The numbers still come from the one counter, and the relation still holds.
  assert.equal(facts.mainWords, facts.words - facts.abstractWords);
  assert.equal(facts.counts.whole, facts.counts.withoutReferences + facts.counts.references);
});
