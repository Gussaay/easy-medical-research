import test from 'node:test';
import assert from 'node:assert/strict';
import { matchOffsets, stepMatch } from './findtext.js';

test('find counts every match, not every paragraph (owner retest, 2026-12-16)', () => {
  assert.deepEqual(matchOffsets('Mygoma and mygoma, MYGOMA.', 'mygoma'), [0, 11, 19]);
  assert.deepEqual(matchOffsets('aaaa', 'aa'), [0, 2]);
  assert.deepEqual(matchOffsets('text', '  '), []);
});

test('next and previous go round the matches', () => {
  assert.equal(stepMatch(-1, 1, 5), 0);
  assert.equal(stepMatch(-1, -1, 5), 4);
  assert.equal(stepMatch(4, 1, 5), 0);
  assert.equal(stepMatch(0, -1, 5), 4);
  assert.equal(stepMatch(2, 1, 0), -1);
});
