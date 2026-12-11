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
