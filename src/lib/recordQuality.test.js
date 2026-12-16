import test from 'node:test';
import assert from 'node:assert/strict';
import { recordIssues, needsReview, cleanTags, duplicateGroups, mergeDuplicates } from './recordQuality.js';

const good = { id: 'a', title: 'Zinc supplementation for acute diarrhoea in children', authors: [{ given: 'Amal', family: 'Osman' }], year: 2019, doi: '10.1/x' };

test('a complete record has no issues', () => {
  assert.deepEqual(recordIssues(good), []);
});

test('QA examples are flagged', () => {
  assert.ok(recordIssues({ ...good, title: 'Website' }).includes('placeholderTitle'));
  assert.ok(recordIssues({ ...good, authors: [{ given: '', family: 'Am' }] }).includes('fragmentAuthor'));
  assert.ok(recordIssues({ ...good, year: '2012, pp. 6-' }).includes('badYear'));
  assert.ok(recordIssues({ ...good, title: 'Malaria' }).includes('shortTitle'));
  assert.ok(needsReview({ ...good, title: '' }));
});

test('missing year is not an issue', () => {
  assert.deepEqual(recordIssues({ ...good, year: null }), []);
});

test('tags are cleaned', () => {
  assert.deepEqual(cleanTags(['#Malaria', 'malaria ', 'Sudan', '', ' sudan']), ['Malaria', 'Sudan']);
});

test('duplicates by DOI and by title plus year', () => {
  const list = [
    good,
    { id: 'b', title: 'Another paper', doi: 'https://doi.org/10.1/X', tags: ['zinc'] },
    { id: 'c', title: 'Severe pneumonia in Sudanese children', year: 2020, tags: ['ari'] },
    { id: 'd', title: 'Severe Pneumonia in Sudanese Children.', year: 2020, abstract: 'text', tags: ['ARI', 'sudan'] },
    { id: 'e', title: 'Severe pneumonia in Sudanese children', year: 2021 },
  ];
  const groups = duplicateGroups(list);
  assert.equal(groups.length, 2);
  const { list: out, merged } = mergeDuplicates(list);
  assert.equal(merged, 2);
  assert.equal(out.length, 3);
  const pn = out.find((p) => p.id === 'd');
  assert.deepEqual(pn.tags, ['ARI', 'sudan']);
  assert.ok(out.find((p) => p.id === 'e'));
});

test('the same paper in two projects is not a duplicate, and merging keeps both folders', () => {
  const paper = { title: 'Failure to thrive in Sudanese infants', year: 2019, doi: '10.1/ftt' };
  const list = [
    { ...paper, id: 'a1', projectId: 'p1' },
    { ...paper, id: 'a2', projectId: 'p1', abstract: 'fuller' },
    { ...paper, id: 'b1', projectId: 'p2' },
    { ...paper, id: 'c1' },
  ];
  const groups = duplicateGroups(list);
  assert.equal(groups.length, 1, 'only the two copies in project p1');
  assert.deepEqual(groups[0].map((p) => p.id), ['a2', 'a1']);
  const { list: out, merged } = mergeDuplicates(list);
  assert.equal(merged, 1);
  assert.deepEqual(out.map((p) => `${p.id}:${p.projectId || ''}`), ['a2:p1', 'b1:p2', 'c1:']);
  const dupCount = groups.reduce((n, g) => n + g.length - 1, 0);
  assert.ok(dupCount < list.length, 'never more duplicates than papers');
});
