import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evidenceCoverage, sameWork } from './evidence.js';

const paper = (id, doi, title, extra = {}) => ({ id, doi, title, year: 2020, ...extra });

test('Claim to source counts papers, not copies, the way Home does', () => {
  const library = [
    paper('a1', '10.1/aaa', 'Growth faltering among institutionalised infants', { projectId: 'p1' }),
    paper('a2', '10.1/aaa', 'Growth faltering among institutionalised infants', { projectId: 'p2', abstract: 'Some abstract text.' }),
    paper('b1', '10.1/bbb', 'Feeding practice in residential care for babies', { projectId: 'p1' }),
    paper('b2', '10.1/bbb', 'Feeding practice in residential care for babies', { projectId: 'p2' }),
    paper('c1', '', 'Nutrition of orphans under five in an urban home', { abstract: 'Text.' }),
  ];
  const c = evidenceCoverage(library, {});
  assert.equal(c.works, 3);
  assert.equal(c.readable.length, 2, 'a paper is readable when any copy has its abstract');
  assert.deepEqual(c.without.map((p) => p.doi), ['10.1/bbb'], 'a paper with an abstract on another copy is not listed as missing one');
});

test('text the originality check read makes a paper readable, and the result repeats', () => {
  const library = [paper('x', '10.2/x', 'A long enough title for the test paper'), paper('y', '10.2/x', 'A long enough title for the test paper')];
  const one = evidenceCoverage(library, { y: 'what was read' });
  assert.equal(one.readable.length, 1);
  assert.equal(one.without.length, 0);
  assert.deepEqual(evidenceCoverage(library, { y: 'what was read' }), one);
});

test('sameWork matches copies by DOI or by title and year', () => {
  assert.ok(sameWork(paper('a', '10.3/z', 'One title here for testing'), paper('b', 'https://doi.org/10.3/Z', 'Other')));
  assert.ok(sameWork(paper('a', '', 'Same title of a paper, year 2020'), paper('b', '', 'Same title of a paper, year 2020')));
  assert.ok(!sameWork(paper('a', '10.3/z', 'One title here for testing'), paper('b', '10.3/q', 'Another title entirely here')));
});
