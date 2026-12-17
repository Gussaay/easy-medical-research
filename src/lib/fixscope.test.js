import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixScope, fixStillApplies, sameText, textKey, wordCount } from './fixscope.js';

// The tester's case: a 103-word text in the box, the thesis in the document.
const THESIS = 'By: Dr. Malaz Muzamil Abdelghafar Mohammed MBBS\nCHAPTER ONE: INTRODUCTION\nChildhood malnutrition is a problem.';
const SHORT = 'A short synthetic text pasted into the manuscript box for a readiness check. It is not the paper.';

test('findings made from the box belong to the box, not to the document', () => {
  const scope = fixScope({ projectId: 'p1', editorText: SHORT, documentText: THESIS });
  assert.equal(scope.mode, 'box');
  assert.equal(scope.belongsToDoc, false);
  assert.equal(scope.docDiffers, true);
  assert.equal(scope.words, wordCount(SHORT));
  assert.equal(scope.documentWords, wordCount(THESIS));
  assert.equal(scope.key, textKey(SHORT));
});

test('findings go into the document only when it holds the same text', () => {
  const scope = fixScope({ projectId: 'p1', editorText: THESIS, documentText: THESIS });
  assert.equal(scope.mode, 'document');
  assert.equal(scope.belongsToDoc, true);
  assert.equal(scope.docDiffers, false);
  const spaced = fixScope({ projectId: 'p1', editorText: `  ${THESIS.replace(/\n/g, '\n\n')}  `, documentText: THESIS });
  assert.equal(spaced.belongsToDoc, true);
});

test('without a document the findings are the box text', () => {
  const scope = fixScope({ editorText: SHORT, documentText: null });
  assert.equal(scope.mode, 'box');
  assert.equal(scope.docDiffers, false);
});

test('a fix is refused when the editor no longer holds the text the list was made from', () => {
  const check = fixStillApplies({ editorText: SHORT, listSource: THESIS });
  assert.equal(check.ok, false);
  assert.match(check.reason, /changed after these findings/);
});

test('a fix is refused when the words it would replace are gone', () => {
  const item = { before: 'Childhood malnutrition is a problem.' };
  assert.equal(fixStillApplies({ editorText: THESIS, listSource: THESIS, item }).ok, true);
  const edited = THESIS.replace('Childhood malnutrition is a problem.', 'Childhood malnutrition is a serious problem.');
  const check = fixStillApplies({ editorText: edited, listSource: edited, item });
  assert.equal(check.ok, false);
  assert.match(check.reason, /no longer in the editor/);
});

test('the same text is the same text however it is spaced', () => {
  assert.equal(sameText('a  b\n c', 'a b c'), true);
  assert.equal(sameText('a b c', 'a b d'), false);
  assert.equal(textKey('a b c'), textKey(' a  b\nc '));
  assert.notEqual(textKey('a b c'), textKey('a b c d'));
});
