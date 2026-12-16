import test from 'node:test';
import assert from 'node:assert/strict';
import { countPapers, countOf } from './plural.js';

test('English papers count', () => {
  assert.equal(countPapers(1), '1 paper');
  assert.equal(countPapers(0), '0 papers');
  assert.equal(countPapers(5), '5 papers');
});

test('Arabic papers count uses dual and plural forms', () => {
  assert.equal(countPapers(1, true), 'ورقة واحدة');
  assert.equal(countPapers(2, true), 'ورقتان');
  assert.equal(countPapers(3, true), '3 أوراق');
  assert.equal(countPapers(10, true), '10 أوراق');
  assert.equal(countPapers(11, true), '11 ورقة');
  assert.equal(countPapers(103, true), '103 أوراق');
});

test('generic count', () => {
  assert.equal(countOf(1, ['tag', 'tags']), '1 tag');
  assert.equal(countOf(3, ['tag', 'tags']), '3 tags');
});
