import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wilson, percentMismatches, sampleStatements, dateProblems, prevalenceWithoutCi, methodChecks, stigmaWords } from './methodcheck.js';
import { analyseManuscript } from './manuscript.js';

test('Wilson interval matches the worked example 45/70', () => {
  const w = wilson(45, 70);
  assert.equal(w.p.toFixed(1), '64.3');
  assert.equal(w.low.toFixed(1), '52.6');
  assert.equal(w.high.toFixed(1), '74.5');
});

test('a percent that does not match its numbers is caught, a rounded one is not', () => {
  const out = percentMismatches('Of these, 45/70 (54.3%) were stunted and 12 of 70 (17.1%) were wasted.');
  assert.equal(out.length, 1);
  assert.equal(out[0].real, 64.3);
});

test('different participant numbers are found', () => {
  const s = sampleStatements('The sample size was 70. A total of 71 children were enrolled. 70 children were included in the analysis.');
  assert.deepEqual([...new Set(s.map((x) => x.n))].sort(), [70, 71]);
});

test('impossible and backwards dates, and two different study periods', () => {
  const d = dateProblems('Data were collected on 31/06/2023. The study ran from March 2023 to January 2023. It ran from March 2023 to June 2023. Data were collected in May 2023.');
  assert.ok(d.some((x) => x.why === 'impossible'));
  assert.ok(d.some((x) => x.why === 'backwards'));
  assert.ok(d.some((x) => x.why === 'differ'));
  assert.equal(dateProblems('From 1 March 2023 to 30 June 2023, on 15/04/2023.').length, 0);
});

test('prevalence without a CI gets one worked out; with a CI it is left alone', () => {
  assert.equal(prevalenceWithoutCi('The prevalence of stunting was 45/70 (64.3%).').length, 1);
  assert.equal(prevalenceWithoutCi('The prevalence of stunting was 45/70 (64.3%, 95% CI 52.6 to 74.5).').length, 0);
});

test('cross-sectional causal wording, census vs sample, Fisher, p definition and flow', () => {
  const text = [
    'Methods', 'This cross-sectional study was conducted in a single orphanage. All eligible children were included. The sample size was calculated using the Cochran formula. Data were analysed with chi-square.',
    'Results', 'Stunting was found in 3 (4.3%) and wasting in 2 (2.9%). The association was significant (p = 0.03).',
    'Discussion', 'Poor feeding practice led to stunting, a significant factor in this group.',
  ].join('\n');
  const ids = methodChecks(text, { sections: { methods: text, results: text, discussion: 'Poor feeding practice led to stunting, a significant factor in this group.' }, design: 'cross-sectional', kind: 'draft' }).map((g) => g.id);
  for (const id of ['method-causal', 'method-census', 'method-fisher', 'method-p', 'method-single-site', 'method-flow']) assert.ok(ids.includes(id), id);
});

test('a clean paper gets none of the method warnings', () => {
  const text = 'Methods\nThis cohort study followed 120 infants. Stunting was defined as a length-for-age z-score below -2. A p value under 0.05 was considered significant. Twelve were excluded.\nResults\nOf 120, 30/120 (25.0%) were stunted (95% CI 18.1 to 33.4). Findings may not generalise.\nDiscussion\nStunting was associated with low birth weight.';
  const ids = analyseManuscript(text).gaps.filter((g) => g.id.startsWith('method-')).map((g) => g.id);
  assert.deepEqual(ids, []);
});

test('prevalence written as "45 (64.3%)" uses the study number for the interval', () => {
  const p = prevalenceWithoutCi('This research studied 70 infants.\nPrevalence of failure to thrive\nWe found that 45 (64.3%) had failure to thrive.');
  assert.equal(p.length, 1);
  assert.equal(`${p[0].low.toFixed(1)}-${p[0].high.toFixed(1)}`, '52.6-74.5');
});

test('a p value defined as the chance the result is true is flagged; a date far from the study period too', () => {
  const t = 'Methods\nThe study was conducted in January and February 2023. P value (Probability that the result is true) of <0.05 was considered significant.\nResults\nWeighed on 15 February 2024.';
  const ids = methodChecks(t, { sections: { methods: t, results: t }, kind: 'draft' }).map((g) => g.id);
  assert.ok(ids.includes('method-p-meaning'));
  assert.ok(ids.includes('method-date-outside'));
  assert.ok(!ids.includes('method-p'));
});

test('stigmatising wording in the text is named with a plainer phrase; the reference list is left out', () => {
  assert.equal(stigmaWords('Most are the result of illegitimate pregnancies.')[0].en, 'births outside marriage');
  assert.equal(stigmaWords('Text.\nReferences\n1. Growth of retarded children. 1980.').length, 0);
});

test('page footers inside the reference list are not read as part of a reference', async () => {
  const { parseReferenceList } = await import('./verifier.js');
  const refs = parseReferenceList('1. Frank DA. Failure to thrive. Pediatr Clin North Am. 1988;35:1187-206.\n71 | P a g e\n2. Cole SZ. Failure to thrive: an update. AFP. 2011;83:829-34.');
  assert.equal(refs.length, 2);
  assert.ok(!/P a g e/.test(refs[0].raw));
});
