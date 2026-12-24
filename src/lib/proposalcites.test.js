import test from 'node:test';
import assert from 'node:assert/strict';
import { citedIn, isCited, listedPapers, numberCitations, numberList, numbersIn, withoutMarks } from './proposalcites.js';

const P = [
  { id: 'a', title: 'Compliance with referral advice in one state of the country', authors: [{ family: 'Al Fadil' }], year: 2003 },
  { id: 'b', title: 'Mentoring and quality improvement in rural health centres', authors: [{ family: 'Magge' }], year: 2015, doi: '10.1000/b' },
  { id: 'c', title: 'Health system factors that affect implementation', authors: [{ family: 'Pandya' }], year: 2018 },
  { id: 'd', title: 'Never cited anywhere in the text', authors: [{ family: 'Zed' }], year: 2020 },
];
const listed = listedPapers(['1. Magge H. Mentoring. 2015. doi:10.1000/b', '2. Pandya H. Health system factors that affect implementation. 2018'], P);

test('names and numbers become one numbering, by first use', () => {
  const r = numberCitations([
    'Only 56% reached hospital (Al Fadil et al., 2003). Practice slips (Pandya et al., 2018; Magge, 2015).',
    'Mentoring helped [1]. Barriers remain [1,2]. Al Fadil et al. (2003) agree.',
  ], { listed, papers: P, format: (p) => p.title });
  assert.equal(r.texts[0], 'Only 56% reached hospital [1]. Practice slips [2,3].');
  assert.equal(r.texts[1], 'Mentoring helped [3]. Barriers remain [2,3]. Al Fadil et al. [1] agree.');
  assert.deepEqual(r.cited.map((p) => p.id), ['a', 'c', 'b']);
  assert.match(r.refs[0], /^1\. Compliance/);
  assert.deepEqual(r.unknown, []);
});

test('a citation with no paper behind it is left as it is, and named', () => {
  const r = numberCitations(['Seen before (Nobody, 1999) and [9]. In (March 2027) we start; Sudan (2023) too.'], { listed, papers: P });
  assert.match(r.texts[0], /\(Nobody, 1999\) and \[9\]/);
  assert.match(r.texts[0], /\(March 2027\)/);
  assert.ok(r.unknown.includes('(Nobody, 1999)') && r.unknown.includes('[9]'));
  assert.ok(!r.unknown.some((x) => /March|Sudan/.test(x)), r.unknown.join());
});

test('lists of numbers, and the sentence without its marks', () => {
  assert.deepEqual(numbersIn('2-4, 7'), [2, 3, 4, 7]);
  assert.equal(numberList([7, 2, 3, 4]), '2-4,7');
  assert.equal(numberList([1, 2]), '1,2');
  assert.equal(withoutMarks('No study was done here [1, 2].'), 'No study was done here.');
  assert.equal(withoutMarks('It rose (Magge, 2015) in 6 months (95% CI 1 to 3).'), 'It rose in 6 months (95% CI 1 to 3).');
  assert.ok(isCited('It rose [3].') && !isCited('It rose in 2015 (95% CI 1 to 3).'));
  assert.deepEqual(citedIn('It rose [1].', { listed, papers: P }).map((p) => p.id), ['b']);
});
