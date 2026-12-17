import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chapterChecks, chapterCitations, citedNumbers } from './chapters.js';
import { locatePassage } from './originality.js';

const PAPER = `Growth of infants in an orphanage: a cross-sectional study
Abstract
Background: Failure to thrive is common. Methods: A cross-sectional study of 120 infants. Results: The prevalence was 34.5%. Conclusion: It is high.
Keywords: failure to thrive; infants
Introduction
Failure to thrive is a major public health problem in low-income countries [1]. Earlier studies found high rates in institutions [2, 3]. Studies have shown that institutional care affects the growth of infants in many settings.
Little is known about growth in orphanages in Sudan.
The objective of this study was to determine the prevalence of failure to thrive.
Methods
This was a cross-sectional study conducted at the orphanage from January 2023 to June 2023.
Results
Of 120 infants, 41 (34.5%) had failure to thrive (Table 1).
Discussion
This rate is higher than that reported in Egypt [3]. A limitation of this study is its single centre.
Conclusion
In conclusion, failure to thrive was common. We recommend monthly growth monitoring.
References
1. Smith J. Growth faltering. Lancet. 2023;1:1-5.
2. Brown A. Orphanage care. BMJ. 2010;2:2-6.
3. Ali M. Infants in Egypt. EMHJ. 2022;3:3-9.
`;
const refs = [{ number: 1, year: 2023 }, { number: 2, year: 2010 }, { number: 3, year: 2022 }];

test('reads cited numbers, ranges and recency', () => {
  assert.deepEqual(citedNumbers('a [1] b [2, 4-6] c'), [1, 2, 4, 5, 6]);
  assert.deepEqual(citedNumbers('n (70) and 12 (45%)'), []);
  const c = chapterCitations('x [1] y [2, 3]', refs, new Date('2026-12-01'));
  assert.equal(c.count, 3);
  assert.equal(c.recent, 2);
});

test('introduction: finds problem, gap and objectives, and the uncited claim', () => {
  const ch = chapterChecks('introduction', PAPER, { references: refs, design: { guideline: 'STROBE' } });
  const by = Object.fromEntries(ch.items.map((i) => [i.id, i.ok]));
  assert.equal(by.problem, true);
  assert.equal(by.gap, true);
  assert.equal(by.objectives, true);
  assert.equal(by.background, true);
  assert.equal(by.rationale, false);
  assert.ok(ch.items.find((i) => i.id === 'rationale').draft);
  assert.equal(ch.claims.length, 1);
});

test('methods: STROBE items 4 to 12 and ethics; discussion comparison; conclusion', () => {
  const m = chapterChecks('methods', PAPER, { references: refs, design: { guideline: 'STROBE' } });
  assert.equal(m.checklist.length, 9);
  assert.equal(m.items.find((i) => i.id === 'ethics').ok, false);
  const d = chapterChecks('discussion', PAPER, { references: refs, design: { guideline: 'STROBE' } });
  assert.equal(d.items.find((i) => i.id === 'compare').ok, true);
  const c = chapterChecks('conclusion', PAPER, { references: refs });
  assert.ok(c.items.every((i) => i.ok));
  const a = chapterChecks('abstract', PAPER, { references: refs });
  assert.ok(a.items.every((i) => i.ok), JSON.stringify(a.items));
});

test('locates a matched passage in the paper', () => {
  const s = locatePassage(PAPER, 'earlier studies found high rates in institutions 2 3');
  assert.match(s, /^Earlier studies found/);
});

test('a conclusion that states the finding counts, however it is worded', () => {
  const paper = (conclusion) => PAPER.replace('In conclusion, failure to thrive was common. We recommend monthly growth monitoring.', conclusion);
  for (const words of [
    'This study reveals a very high rate of anaemia among school children. We recommend iron supplements.',
    'Our findings show that hand washing was rare. Schools should be supplied with soap.',
    'Stunting is markedly common in this district. Further research is needed.',
  ]) {
    const c = chapterChecks('conclusion', paper(words), { references: refs });
    assert.equal(c.items.find((i) => i.id === 'conclusion').ok, true, words);
  }
  const none = chapterChecks('conclusion', paper('We recommend monthly growth monitoring for every child.'), { references: refs });
  assert.equal(none.items.find((i) => i.id === 'conclusion').ok, false);
});
