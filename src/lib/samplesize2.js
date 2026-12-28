// More sample-size types (published formulas). Pure — tested.
import { inverseNormal } from './converters.js';

const z = (p) => inverseNormal(p);

/** Correlation: n to detect r with power. */
export function sampleCorrelation(r, alpha = 0.05, power = 0.8) {
  const c = 0.5 * Math.log((1 + r) / (1 - r));
  return Math.ceil(((z(1 - alpha / 2) + z(power)) / c) ** 2 + 3);
}

/** Diagnostic accuracy (Buderer 1996): n for sensitivity precision. */
export function sampleDiagnostic({ sensitivity, prevalence, precision = 0.1, alpha = 0.05 }) {
  const diseased = (z(1 - alpha / 2) ** 2 * sensitivity * (1 - sensitivity)) / precision ** 2;
  return Math.ceil(diseased / prevalence);
}

/** Cluster design effect inflation. */
export function clusterInflate(n, clusterSize, icc) {
  const deff = 1 + (clusterSize - 1) * icc;
  return { deff, n: Math.ceil(n * deff), clusters: Math.ceil((n * deff) / clusterSize) };
}

/** Non-inferiority, two proportions, one-sided alpha. */
export function sampleNonInferiority({ pControl, margin, alpha = 0.025, power = 0.8 }) {
  const p = pControl;
  const numerator = (z(1 - alpha) + z(power)) ** 2 * 2 * p * (1 - p);
  return Math.ceil(numerator / margin ** 2);
}

/** Survival: required events (Freedman), then n from event probability. */
export function sampleSurvival({ hazardRatio, eventProbability, alpha = 0.05, power = 0.8 }) {
  const events = ((z(1 - alpha / 2) + z(power)) ** 2)
    * ((hazardRatio + 1) / (hazardRatio - 1)) ** 2;
  return { events: Math.ceil(events), n: Math.ceil(events / eventProbability) };
}

/** One-way ANOVA approximation via effect size f (Cohen). */
export function sampleAnova({ groups, f, alpha = 0.05, power = 0.8 }) {
  // Approximation: total N from noncentrality λ ≈ (zα+zβ)² adjusted by df
  const lambda = (z(1 - alpha / 2) + z(power)) ** 2 + (groups - 1);
  const total = Math.ceil(lambda / f ** 2);
  return { total, perGroup: Math.ceil(total / groups) };
}

/** More people for those who will be lost: n / (1 - loss). dropout is a share, 0.1 for 10%. */
export const withLoss = (n, dropout = 0) => Number.isFinite(n) && n>=0 && Number.isFinite(Number(dropout)) && Number(dropout)>=0 && Number(dropout)<1 ? Math.ceil(n/(1-Number(dropout))-1e-9) : NaN;

/** One proportion measured in clusters: Cochran's n, times the design effect, with those who will be lost added. */
export function clusterSurvey({ n, clusterSize, icc, dropout = 0 }) {
  const base = clusterInflate(n, clusterSize, icc);
  const total = withLoss(base.n, dropout);
  return { deff: base.deff, n: base.n, withDropout: total, clusters: Math.ceil(total / clusterSize) };
}

/**
 * A two-arm cluster trial: the number per arm for individuals, times the design effect
 * 1 + (m - 1) x ICC, with loss added, in whole clusters.
 */
export function clusterTwoArm({ perArm, clusterSize, icc, dropout = 0 }) {
  const m = Math.max(1, Number(clusterSize) || 1);
  const deff = 1 + (m - 1) * icc;
  const people = Math.ceil(perArm * deff - 1e-9);
  const clustersPerArm = Math.max(2, Math.ceil(withLoss(people, dropout) / m));
  return { deff, people, clustersPerArm, clusters: clustersPerArm * 2, perArm: clustersPerArm * m, total: clustersPerArm * 2 * m };
}

/**
 * A stepped-wedge trial with new people measured in every cluster at every period, one period
 * before the first step (Hussey and Hughes 2007). variance is the total variance of the outcome,
 * m the people measured in one cluster in one period. Clusters are added, the same number at every
 * step, until the power is reached.
 */
export function steppedWedge({ difference, variance, clusterSize, icc, steps = 4, dropout = 0, alpha = 0.05, power = 0.8 }) {
  const k = Math.max(2, Math.round(steps));
  const T = k + 1;
  const m = Math.max(1, (Number(clusterSize) || 1) * (1 - (Number(dropout) || 0)));
  const tau2 = icc * variance;
  const s2 = ((1 - icc) * variance) / m;
  const need = z(1 - alpha / 2) + z(power);
  for (let c = 1; c <= 500; c += 1) {
    const I = c * k;
    // The clusters that start at step j have T - j treated periods, j = 1..k.
    let U = 0; let V = 0; let W = 0;
    for (let j = 1; j <= k; j += 1) { const on = T - j; U += c * on; V += c * on * on; }
    for (let t = 1; t <= k; t += 1) W += (c * t) ** 2;
    const v = (I * s2 * (s2 + T * tau2)) / ((I * U - W) * s2 + (U * U + I * T * U - T * W - I * V) * tau2);
    if (Math.abs(difference) / Math.sqrt(v) >= need) return { perStep: c, clusters: I, steps: k, periods: T, total: I * T * (Number(clusterSize) || 1) };
  }
  return null;
}
