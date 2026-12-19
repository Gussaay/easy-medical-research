import test from 'node:test';
import assert from 'node:assert/strict';
import { coverageGroups, coverageWords, plural, readOf, readWords, unreadOf, unreadWords } from './coverage.js';

// The report the tester hit on 1.0.174: 69 references, 41 abstracts read, 8 web pages skipped
// with a reason, 20 not found. The card said 41, the exact figure said 28 unread, and the
// breakdown read as if the 8 web pages counted.
const REPORT = {
  refs: 69, full: 0, abstracts: 41, missing: 28,
  status: [
    ...Array.from({ length: 41 }, (_, i) => ({ number: i + 1, state: 'abstract', why: '' })),
    ...Array.from({ length: 8 }, (_, i) => ({ number: 42 + i, state: 'website', why: 'a web page, not a paper' })),
    ...Array.from({ length: 20 }, (_, i) => ({ number: 50 + i, state: 'not-found', why: 'no DOI, and the title was not found' })),
  ],
};

test('one definition of read: 41 of 69, and 28 not read, on every surface', () => {
  assert.equal(readOf(REPORT), 41);
  assert.equal(unreadOf(REPORT), 28);
  const w = coverageWords(REPORT);
  assert.equal(w.read, 41);
  assert.equal(w.unread, 28);
  assert.match(w.en, /^Read 41 of 69 references: 41 abstracts, 0 full texts · Not read 28: 8 web pages, 20 not found$/);
  assert.match(w.ar, /قُرئ 41 من 69 مرجعًا/);
});

test('the groups add up to the list, and each says whether it was read', () => {
  const groups = coverageGroups(REPORT);
  assert.deepEqual(groups.map((g) => [g.state, g.n, g.read]), [['abstract', 41, true], ['website', 8, false], ['not-found', 20, false]]);
  assert.equal(groups.reduce((n, g) => n + g.n, 0), REPORT.refs);
  assert.equal(groups.filter((g) => g.read).reduce((n, g) => n + g.n, 0), readOf(REPORT));
});

test('the read groups are named even at zero, because they are the definition', () => {
  assert.deepEqual(readWords({ abstracts: 41, full: 0 }), { en: '41 abstracts, 0 full texts', ar: '41 ملخص، 0 نص كامل' });
  assert.deepEqual(readWords({ abstracts: 0, full: 1 }).en, '0 abstracts, 1 full text');
});

test('a report with no per-reference states still gives a count', () => {
  const old = { refs: 69, full: 2, abstracts: 12, missing: 55 };
  assert.equal(unreadWords(old).en, '55 references');
  assert.match(coverageWords(old).en, /Not read 55: 55 references$/);
});

test('singular, dual and plural are written properly', () => {
  assert.equal(plural(1, 'abstract', 'abstracts'), 'abstract');
  assert.equal(plural(2, 'abstract', 'abstracts'), 'abstracts');
  assert.equal(plural(41, 'abstract', 'abstracts'), 'abstracts');
  const one = { refs: 1, full: 0, abstracts: 1, status: [{ number: 1, state: 'abstract' }] };
  assert.equal(coverageWords(one).en, 'Read 1 of 1 reference: 1 abstract, 0 full texts');
  const two = { refs: 2, full: 0, abstracts: 2, status: [{ number: 1, state: 'abstract' }, { number: 2, state: 'abstract' }] };
  assert.equal(coverageWords(two).ar, 'قُرئ 2 من 2 مرجعًا: 2 ملخصان، 0 نص كامل');
  const web = { refs: 3, full: 0, abstracts: 2, status: [{ number: 1, state: 'abstract' }, { number: 2, state: 'abstract' }, { number: 3, state: 'website' }] };
  assert.equal(coverageWords(web).en, 'Read 2 of 3 references: 2 abstracts, 0 full texts · Not read 1: 1 web page');
  assert.equal(coverageWords(web).ar, 'قُرئ 2 من 3 مرجعًا: 2 ملخصان، 0 نص كامل · لم يُقرأ 1: 1 صفحة ويب');
  const ten = { refs: 10, full: 0, abstracts: 10, status: Array.from({ length: 10 }, (_, i) => ({ number: i + 1, state: 'abstract' })) };
  assert.match(ten && coverageWords(ten).ar, /10 ملخصات/);
  const many = { refs: 11, full: 0, abstracts: 11, status: Array.from({ length: 11 }, (_, i) => ({ number: i + 1, state: 'abstract' })) };
  assert.match(coverageWords(many).ar, /11 ملخص/);
});

test('nothing read and nothing to read do not invent a group', () => {
  assert.equal(coverageWords({ refs: 0 }).en, 'Read 0 of 0 references: 0 abstracts, 0 full texts');
  assert.equal(coverageWords({ refs: 4 }).en, 'Read 0 of 4 references: 0 abstracts, 0 full texts · Not read 4: 4 references');
});
