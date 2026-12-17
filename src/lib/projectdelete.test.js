import test from 'node:test';
import assert from 'node:assert/strict';
import { leftoverKeys, libraryAfterDelete, papersOf, projectsToDrop } from './projectdelete.js';

const lib = [
  { id: 'a', projectId: 'p1' },
  { id: 'b', projectId: 'p1' },
  { id: 'c', projectId: 'p2' },
  { id: 'd', projectId: null },
];

test('deleting a project with its papers removes only that project\'s papers (owner retest, 2026-12-16)', () => {
  const out = libraryAfterDelete(lib, 'p1', true);
  assert.deepEqual(out.map((p) => p.id), ['c', 'd']);
  assert.equal(papersOf(lib, 'p1').length, 2);
  assert.equal(papersOf(lib, null).length, 0);
});

test('deleting a project and keeping its papers leaves them unfiled', () => {
  const out = libraryAfterDelete(lib, 'p1', false);
  assert.equal(out.length, 4);
  assert.deepEqual(out.filter((p) => !p.projectId).map((p) => p.id), ['a', 'b', 'd']);
  assert.equal(out.find((p) => p.id === 'c').projectId, 'p2');
});

test('no project id changes nothing', () => {
  assert.equal(libraryAfterDelete(lib, null, true).length, 4);
});

test('a deleted project\'s paper is removed once, wherever it was deleted', () => {
  // Deleted here (p1) and on another device (p2); p3 was deleted but saved again; p4 is done already.
  const ids = projectsToDrop({ dropped: ['p1'], gone: { p2: 1, p3: 1, p4: 1 }, live: ['p3', 'p9'], done: { p4: 5 } });
  assert.deepEqual(ids.sort(), ['p1', 'p2']);
  assert.deepEqual(projectsToDrop(), []);
});

test('per-project keys left for projects that no longer exist', () => {
  const keys = ['manuscriptText:p1', 'manuscriptText:p9', 'inserted:p1', 'library', 'projects'];
  assert.deepEqual(leftoverKeys(keys, ['p9'], ['manuscriptText:', 'inserted:']), ['manuscriptText:p1', 'inserted:p1']);
});
