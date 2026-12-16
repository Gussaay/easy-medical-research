import test from 'node:test';
import assert from 'node:assert/strict';
import { uniqueWorks } from './recordQuality.js';

test('the same paper in several folders counts once (v1.0.59: All 336 = 69+99+69+99)', () => {
  const paper = (id, folder, extra = {}) => ({ id, projectId: folder, title: 'Failure to thrive in orphanage infants', year: 2020, ...extra });
  const list = [paper('a', 'p1', { doi: '10.1/x' }), paper('b', 'p2', { doi: 'https://doi.org/10.1/X' }), paper('c', null), { id: 'd', title: 'Another paper about growth', year: 2019 }];
  assert.equal(uniqueWorks(list).length, 2);
  assert.equal(uniqueWorks(list)[0].id, 'a');
});

test('papers with no DOI and a short title stay separate', () => {
  assert.equal(uniqueWorks([{ id: 'a', title: 'FTT' }, { id: 'b', title: 'FTT' }]).length, 2);
});
