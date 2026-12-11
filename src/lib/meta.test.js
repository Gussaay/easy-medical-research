import { test } from 'node:test';
import assert from 'node:assert/strict';
import { binaryEffect, continuousEffect, genericEffect, metaAnalyse } from './meta.js';

const close = (a, b, eps = 1e-3) => assert.ok(Math.abs(a - b) < eps, `${a} !≈ ${b}`);

test('binary OR and RR', () => {
  close(binaryEffect({ a: 10, n1: 100, c: 20, n2: 100 }, 'OR').yi, Math.log(0.4444), 1e-3);
  close(binaryEffect({ a: 10, n1: 100, c: 20, n2: 100 }, 'RR').yi, Math.log(0.5), 1e-9);
});

test('continuous MD and SMD', () => {
  close(continuousEffect({ m1: 5, sd1: 2, n1: 50, m2: 7, sd2: 2, n2: 50 }, 'MD').yi, -2, 1e-9);
  const smd = continuousEffect({ m1: 5, sd1: 2, n1: 50, m2: 7, sd2: 2, n2: 50 }, 'SMD');
  close(smd.yi, -0.992, 0.01);
});

test('generic effect from CI', () => {
  const g = genericEffect(0.5, 0.25, 1.0, true);
  close(g.yi, Math.log(0.5), 1e-9);
  close(Math.sqrt(g.vi), (Math.log(1) - Math.log(0.25)) / 3.919928, 1e-6);
});

test('pooling: Q, I2, tau2, random effects (hand-verified)', () => {
  const result = metaAnalyse([
    { label: 'A', yi: 0, vi: 0.04 },
    { label: 'B', yi: 0.5, vi: 0.04 },
  ]);
  close(result.fixed.estimate, 0.25, 1e-9);
  close(result.q, 3.125, 1e-9);
  close(result.i2, 68, 0.1);
  close(result.tau2, 0.085, 1e-9);
  close(result.random.estimate, 0.25, 1e-9);
  close(result.random.se, 0.25, 1e-9);
  close(result.studies[0].weightRandom, 50, 1e-6);
});

test('identical studies: no heterogeneity', () => {
  const result = metaAnalyse([
    { label: 'A', yi: 0.3, vi: 0.05 },
    { label: 'B', yi: 0.3, vi: 0.05 },
    { label: 'C', yi: 0.3, vi: 0.05 },
  ]);
  close(result.i2, 0, 1e-9);
  close(result.tau2, 0, 1e-9);
  assert.ok(result.egger);
  assert.equal(result.leaveOneOut.length, 3);
});
