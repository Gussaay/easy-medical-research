import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReferenceList } from './verifier.js';
import { referenceFlaws } from './submitCheck.js';

// Made-up references laid out the way PDFs and Word lists export them.
const BARE_NUMBERS = [
  '1.', '', 'Alpha A, Beta B. A made-up title about growth in children. Example J Paediatr. 2019. pp.',
  '1187–1206. doi:10.0000/example.1', '',
  '2.', '', 'Gamma C. Another made-up title for testing. Example J. 2010;24: 370–',
  '382.', '',
  '3.', '', '[5. Delta D. A third made-up title. Example J. 2014. pp. 1–',
  '7. doi:10.0000/example.3', '',
  '4.', '', 'Epsilon E. A fourth made-up title. Example J. 2020;3:1-8.',
].join('\n');

test('a number alone on its line opens the reference under it', () => {
  const refs = parseReferenceList(BARE_NUMBERS);
  assert.deepEqual(refs.map((r) => r.number), [1, 2, 3, 4]);
  assert.match(refs[0].raw, /^Alpha A/);
  assert.equal(refs[0].doi, '10.0000/example.1');
});

test('a wrapped page number or "7. doi" stays with the reference above it', () => {
  const refs = parseReferenceList(BARE_NUMBERS);
  assert.match(refs[1].raw, /370– 382\.$/);
  assert.match(refs[2].raw, /7\. doi:10\.0000\/example\.3$/);
  assert.equal(refs[2].doi, '10.0000/example.3');
});

test('a second number inside the reference text is kept and reported', () => {
  const refs = parseReferenceList(BARE_NUMBERS);
  assert.equal(refs[2].markedAs, 5);
  const { refs: listed, flaws } = referenceFlaws(BARE_NUMBERS);
  assert.equal(listed.length, 4);
  assert.deepEqual(flaws.map((f) => [f.kind, f.index]), [['numbering', 3]]);
});

test('Before you submit reads wrapped references as one each', () => {
  const wrapped = [
    '1. Alpha A, Beta B. A made-up title about growth in children that runs over',
    'two lines. Example J. 2019;1:1-5.',
    '2. Gamma C. Another made-up title. Example J. 2020;2:6-9.',
  ].join('\n');
  const { refs, flaws } = referenceFlaws(wrapped);
  assert.equal(refs.length, 2);
  assert.deepEqual(flaws, []);
});

test('a list that skips a number still starts a reference at the skipped number', () => {
  const refs = parseReferenceList('1. Alpha A. One made-up title. Example J. 2019;1:1-5.\n4. Gamma C. Too short');
  assert.deepEqual(refs.map((r) => r.number), [1, 4]);
});
