import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  anova, chiSquare, correlation, cronbachAlpha, describe, fisherExact,
  kaplanMeier, linearRegression, logisticRegression, mannWhitney,
  rocAuc, tTestIndependent, tTestPaired,
} from './stats.js';

const near = (actual, expected, tol = 0.001) =>
  assert.ok(Math.abs(actual - expected) < tol, `${actual} ≉ ${expected}`);

test('descriptives and normality', () => {
  const d = describe([1, 2, 3, 4, 5]);
  near(d.mean, 3); near(d.sd, 1.5811); near(d.median, 3);
});

test('paired t-test matches R sleep data', () => {
  // R: t.test(extra ~ group, paired=TRUE) -> t = -4.0621, df = 9, p = 0.002833
  const g1 = [0.7, -1.6, -0.2, -1.2, -0.1, 3.4, 3.7, 0.8, 0.0, 2.0];
  const g2 = [1.9, 0.8, 1.1, 0.1, -0.1, 4.4, 5.5, 1.6, 4.6, 3.4];
  const r = tTestPaired(g1, g2);
  near(r.statistic, -4.0621, 0.001);
  near(r.p, 0.002833, 0.0005);
});

test('independent t, Mann-Whitney, ANOVA agree on clear separation', () => {
  const a = [23, 25, 28, 30, 32, 27, 29];
  const b = [15, 17, 19, 21, 18, 20, 16];
  assert.ok(tTestIndependent(a, b).p < 0.001);
  assert.ok(mannWhitney(a, b).p < 0.01);
  assert.ok(anova([a, b, [40, 42, 44, 41, 43]]).p < 0.001);
});

test('chi-square and Fisher match textbook values', () => {
  const chi = chiSquare([[10, 20], [20, 10]]);
  near(chi.statistic, 6.6667);
  near(chi.p, 0.00982, 0.0005);
  // R fisher.test(matrix(c(1,9,11,3),2)) p = 0.002759
  near(fisherExact([[1, 9], [11, 3]]).p, 0.002759, 0.0005);
});

test('correlation', () => {
  const r = correlation([1, 2, 3, 4, 5], [2, 4, 5, 4, 5]);
  near(r.r, 0.7746);
});

test('linear regression recovers exact line and multiple model', () => {
  const exact = linearRegression([3, 5, 7, 9, 11], [[1, 2, 3, 4, 5]], ['x']);
  near(exact.terms[1].coef, 2, 1e-6);
  near(exact.r2, 1, 1e-9);
  const multi = linearRegression(
    [10, 12, 14, 16, 18, 20, 22, 24],
    [[1, 2, 3, 4, 5, 6, 7, 8], [2, 2, 2, 2, 2, 2, 2, 2].map((v, i) => v + (i % 2))],
    ['x1', 'x2'],
  );
  assert.ok(multi.r2 > 0.9);
});

test('logistic regression finds strong predictor', () => {
  const y = [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 0, 1];
  const x = [1, 2, 2, 3, 3, 7, 8, 8, 9, 10, 4, 6];
  const r = logisticRegression(y, [x], ['dose']);
  assert.ok(r.terms[1].oddsRatio > 1.5);
  assert.ok(r.auc > 0.9);
});

test('alpha, AUC, Kaplan-Meier', () => {
  near(cronbachAlpha([[1, 2, 3, 4], [1, 2, 3, 4], [2, 3, 4, 5]]).alpha, 1, 0.01);
  near(rocAuc([0, 0, 1, 1], [0.1, 0.2, 0.8, 0.9]).auc, 1);
  const km = kaplanMeier([1, 2, 3, 4], [1, 1, 0, 1]);
  near(km.steps[0].survival, 0.75);
  assert.equal(km.medianSurvival, 2);
});

test('mean difference CI uses t, not 1.96 (owner check on 1.0.65)', async () => {
  const { tCritical } = await import('./stats.js');
  assert.ok(Math.abs(tCritical(51.5) - 2.0071) < 1e-3);
  const se = 17.053 / 4.052;
  const low = 17.053 - tCritical(51.5) * se; const high = 17.053 + tCritical(51.5) * se;
  assert.ok(Math.abs(low - 8.606) < 0.01 && Math.abs(high - 25.5) < 0.01);
});

test('a zero cell gives finite OR with the Haldane correction, and an empty table is refused', async () => {
  const { oddsRiskRatios, fisherExact, chiSquare } = await import('./stats.js');
  const r = oddsRiskRatios([[0, 10], [3, 7]]);
  assert.ok(Number.isFinite(r.oddsRatio) && Number.isFinite(r.orCi95[0]) && r.haldane);
  assert.ok(Number.isFinite(fisherExact([[0, 10], [3, 7]]).ci95[0]));
  assert.equal(oddsRiskRatios([[2, 2], [2, 2]]).nnt, null);
  assert.throws(() => chiSquare([[0, 0], [0, 0]]));
  assert.throws(() => chiSquare([[4]]));
});
