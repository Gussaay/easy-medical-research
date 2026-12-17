import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setStore } from './store.js';
import { REVIEW_TYPES, startOutline, citationChips, bestSentence, assembleReview, splitVerified, instructionsNote, projectInstructions } from './reviewBuilder.js';

const papers = [
  { id: 'a', title: 'Zinc and diarrhoea', year: 2021, authors: [{ family: 'Ahmed', given: 'M' }, { family: 'Ali', given: 'B' }], journal: 'Lancet', doi: '10.1/a',
    abstract: 'We enrolled 400 children in Khartoum. Zinc shortened the duration of diarrhoea by one day in children under five. Adverse events were rare.' },
  { id: 'b', title: 'ORS uptake', year: 2019, authors: [{ family: 'Osman', given: 'C' }], journal: 'BMJ',
    abstract: 'Household survey of oral rehydration solution uptake in Gezira state among mothers.' },
];

test('Review types, each with its own sections; outline starts with all chosen papers', () => {
  assert.deepEqual(REVIEW_TYPES.map((t) => t.id), ['thematic', 'chronological', 'methodological', 'theoretical', 'previous-studies-ar', 'proposal-ar', 'thesis-chapter-ar', 'standalone']);
  const o = startOutline('methodological', ['a', 'b']);
  assert.equal(o.length, 5);
  assert.equal(o[1].heading, 'Study designs and settings');
  assert.deepEqual(o[0].paperIds, ['a', 'b']);
  assert.equal(o[0].approved, false);
  assert.equal(startOutline('nope', [])[1].heading, 'Theme 1');
});

test('Citation chips: matched to the paper with its abstract sentence; unknown citations flagged', () => {
  const text = 'Zinc shortened diarrhoea duration in children under five (Ahmed et al., 2021). Uptake of ORS was low in Gezira (Osman, 2019; Smith, 2018). Osman (2019) surveyed mothers.';
  const chips = citationChips(text, papers);
  assert.deepEqual(chips.map((c) => c.label), ['Ahmed et al., 2021', 'Osman, 2019', 'Smith, 2018']);
  assert.equal(chips[0].paper.id, 'a');
  assert.equal(chips[0].quote, 'Zinc shortened the duration of diarrhoea by one day in children under five.');
  assert.equal(chips[2].paper, null);
  assert.equal(citationChips('No citations here at all.', papers).length, 0);
  assert.equal(bestSentence('unrelated words entirely', papers[0].abstract), '');
});

test('Only approved sections go into the review, with the papers they cite', () => {
  const md = assembleReview({ title: 'Diarrhoea in Sudan', papers, sections: [
    { heading: 'Introduction', draft: 'Zinc helps (Ahmed et al., 2021).', approved: true },
    { heading: 'Not yet', draft: 'Draft text (Osman, 2019).', approved: false },
  ] });
  assert.match(md, /^# Diarrhoea in Sudan/);
  assert.match(md, /## Introduction/);
  assert.doesNotMatch(md, /Not yet/);
  assert.match(md, /## Papers cited\n\n- Ahmed et al\. \(2021\)\. Zinc and diarrhoea\. Lancet\. https:\/\/doi\.org\/10\.1\/a/);
  assert.doesNotMatch(md, /Osman/);
});

test('The citation check answer splits into draft and changes', () => {
  const r = splitVerified('**Verified draft** — Text here (Ahmed et al., 2021).\n\n**Changes made** — None — every claim checked out');
  assert.equal(r.draft, 'Text here (Ahmed et al., 2021).');
  assert.equal(r.changes, 'None — every claim checked out');
  assert.equal(splitVerified('Plain text').draft, 'Plain text');
});

test('Project standing instructions reach the prompts, never overriding the no-invention rule', () => {
  setStore('projects', [{ id: 'p1', name: 'Thesis', instructions: 'Vancouver style; British English' }, { id: 'p2', name: 'Other' }]);
  assert.equal(projectInstructions('p1'), 'Vancouver style; British English');
  assert.match(instructionsNote('p1'), /never invent a reference, number or finding\.\nVancouver style; British English$/);
  assert.equal(instructionsNote('p2'), '');
  assert.equal(instructionsNote(null), '');
});
