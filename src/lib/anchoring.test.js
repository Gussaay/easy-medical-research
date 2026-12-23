// The answer layer's anchoring rule (owner, 21 Dec 2026): no passage, no sentence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { anchorAnswer, checkAnswer } from '../../agent-functions/core/checks.js';
import { unsupportedNumber } from '../components/libraryUnsupported.js';

const passages = [
  { label: 'P1', id: 'PMC111#3', paperId: 'PMC111', section: 'Results', text: 'Of the 200 infants studied, 31 percent had weight faltering by six months of age in the rural districts.' },
  { label: 'P2', id: 'W9#1', paperId: 'W9', section: 'Introduction', text: 'Failure to thrive is defined as weight below the third centile or crossing two major centile lines.' },
];
const papers = { PMC111: { title: 'A', pmcid: 'PMC111' }, W9: { title: 'B', doi: '10.1/x' } };

test('every shown sentence carries its passage id, text and the paper page', () => {
  const parsed = { answer: [
    { text: 'About a third had weight faltering.', cites: ['P1'], quote: '31 percent had weight faltering by six months of age' },
    { text: 'It is defined by centiles.', cites: ['P2'], quote: 'weight below the third centile or crossing two major centile lines' },
    { text: 'Most cases are non-organic.', cites: [] },
    { text: 'Zinc cures it.', cites: ['P1'], quote: 'zinc supplementation cured every infant in the trial' },
  ], gaps: 'No passage covered treatment.' };
  const checked = checkAnswer(parsed, passages, papers);
  const a = anchorAnswer(checked, passages, papers);
  assert.equal(a.sentences.length, 2);
  assert.equal(a.sentences[0].anchor.passageId, 'PMC111#3');
  assert.equal(a.sentences[0].anchor.page, 'https://pmc.ncbi.nlm.nih.gov/articles/PMC111/');
  assert.equal(a.sentences[1].anchor.page, 'https://doi.org/10.1/x');
  assert.equal(a.sentences[1].anchor.section, 'Introduction');
  // two dropped sentences and the unanchored gaps note: three unsupported
  assert.equal(a.unsupportedCount, 3);
  assert.equal(a.gaps, '', 'free prose is never shown as part of the answer');
  assert.ok(a.unsupported.some((u) => u.text === 'No passage covered treatment.'));
  assert.equal(unsupportedNumber(a), 3);
});

test('a sentence whose passage is missing is unsupported, not shown', () => {
  const a = anchorAnswer({ sentences: [{ text: 'x', refs: [1], quote: { passageId: 'gone#1' } }], dropped: [] }, passages, papers);
  assert.equal(a.sentences.length, 0);
  assert.equal(a.unsupportedCount, 1);
});

test('older cached answers still show a count', () => {
  assert.equal(unsupportedNumber({ dropped: 2, gaps: 'x' }), 3);
  assert.equal(unsupportedNumber({ dropped: 0 }), 0);
});
