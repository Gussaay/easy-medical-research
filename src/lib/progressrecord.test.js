import { test } from 'node:test';
import assert from 'node:assert/strict';
import { overallProgress, progressRecord, stageProgress } from './enhance.js';

test('the list and the project page read the same number', () => {
  const route = [{ id: 'a', stage: 'research' }, { id: 'b', stage: 'research' }, { id: 'c', stage: 'paper' }];
  const stages = stageProgress(route, [{ step: 'a' }], { research: 40 });
  const pct = overallProgress(stages);
  const rec = progressRecord(null, { pct, done: 1, total: 3 }, 1);
  assert.equal(rec.pct, pct);
});

test('steps added to the route keep why the share went down', () => {
  const before = progressRecord(null, { pct: 84, done: 11, total: 13 }, 1);
  const after = progressRecord(before, { pct: 52, done: 11, total: 15 }, 2);
  assert.deepEqual(after.drop, { from: 84, to: 52, added: 2 });
  const later = progressRecord(after, { pct: 52, done: 11, total: 15 }, 3);
  assert.deepEqual(later.drop, after.drop);
  const moved = progressRecord(later, { pct: 60, done: 12, total: 15 }, 4);
  assert.equal(moved.drop, null);
});
