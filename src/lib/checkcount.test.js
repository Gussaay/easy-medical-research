import test from 'node:test';
import assert from 'node:assert/strict';
import { countWords, savedCount } from './checkcount.js';
import { nextTask } from './homefacts.js';
import { projectDigest } from './digest.js';

const paper = { id: 'p1', pathway: 'enhance', guide: { start: 'draft', log: [] }, manuscript: { at: 5, analysis: { gaps: [], references: [] } } };
const count = { open: 6, fix: 2, complete: true, paperAt: 5 };

test('Home and the assistant say the count of the check, in the same words', () => {
  assert.equal(countWords(count).en, '6 left to look at, 2 important');
  assert.ok(projectDigest({ project: paper, count }).some((d) => d.en.includes('6 left to look at, 2 important')));
  const t = nextTask(paper, count);
  if (t.button === 'Fix the next one') assert.equal(t.en, '6 left to look at, 2 important');
});

test('a count kept for an earlier upload of the paper is not shown', () => {
  assert.equal(savedCount({ p1: count }, paper), count);
  assert.equal(savedCount({ p1: { ...count, paperAt: 4 } }, paper), null);
  assert.equal(savedCount({}, paper), null);
});

test('nothing left is only said without a reserve when every check ran', () => {
  assert.equal(countWords({ open: 0, fix: 0, complete: true }).en, 'Nothing left to look at');
  assert.equal(countWords({ open: 0, fix: 0, complete: false }).en, 'Nothing left in the checks that ran');
});
