import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bestSentences, citeMarker, citeStyle, nextRefNumber, refEntry, withCitation } from './cite.js';

test('Citation style, marker and place in the sentence', () => {
  assert.equal(citeStyle('a [1]. b [2,3]. c [4-6].'), 'bracket');
  assert.equal(citeStyle('a (1). b (2). c (3).'), 'paren');
  assert.equal(citeStyle('a (Smith, 2020). b (Ali et al., 2019). c (Omer 2018).'), 'author-year');
  assert.equal(nextRefNumber([{ number: 3 }, { number: 68 }, {}]), 69);
  assert.equal(withCitation('Stunting is common.', '[69]'), 'Stunting is common [69].');
  assert.equal(withCitation('No stop', '[2]'), 'No stop [2]');
  const paper = { title: 'Growth faltering in orphanages', authors: [{ family: 'Musa', given: 'A' }, { family: 'Ali', given: 'B' }, { family: 'Omer', given: 'C' }], year: 2023, journal: 'BMC Pediatr' };
  assert.equal(citeMarker('author-year', 0, paper), '(Musa et al., 2023)');
  assert.equal(citeMarker('paren', 5, paper), '(5)');
  assert.ok(refEntry('bracket', 69, paper).startsWith('69. '));
});

test('The best place to cite a new source', () => {
  const body = 'Failure to thrive in institutionalised infants is common in orphanages across Africa. The weather in Khartoum was hot during the study period. Infants were weighed monthly by trained nurses using calibrated scales.';
  const top = bestSentences(body, 'Growth faltering and failure to thrive among infants living in orphanages in Africa');
  assert.match(top[0], /orphanages across Africa/);
  assert.ok(!top.some((s) => /weather/.test(s)));
});
