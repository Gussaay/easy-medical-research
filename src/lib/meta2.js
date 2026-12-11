// Prevalence meta-analysis, subgroups, meta-regression,
// Hartung–Knapp, trim-and-fill. Pure — tested.
import { metaAnalyse } from './meta.js';

const Z = 1.959964;

/** Single proportions via logit or Freeman–Tukey double arcsine. */
export function prevalenceEffects(studies, method = 'logit') {
  return studies.map((study) => {
    const { events: x, n } = study;
    if (method === 'ft') {
      const yi = 0.5 * (Math.asin(Math.sqrt(x / (n + 1)))
        + Math.asin(Math.sqrt((x + 1) / (n + 1))));
      return { ...study, yi, vi: 1 / (4 * n + 2) };
    }
    const adjusted = x === 0 || x === n ? x + 0.5 : x;
    const total = x === 0 || x === n ? n + 1 : n;
    const p = adjusted / total;
    return { ...study, yi: Math.log(p / (1 - p)), vi: 1 / adjusted + 1 / (total - adjusted) };
  });
}

export function backTransformPrevalence(value, method = 'logit') {
  if (method === 'ft') return Math.sin(value) ** 2;
  return 1 / (1 + Math.exp(-value));
}

export function poolPrevalence(studies, method = 'logit') {
  const effects = prevalenceEffects(studies, method);
  const result = metaAnalyse(effects);
  return {
    ...result,
    method,
    pooled: backTransformPrevalence(result.random.estimate, method),
    pooledLower: backTransformPrevalence(result.random.lower, method),
    pooledUpper: backTransformPrevalence(result.random.upper, method),
  };
}

/** Subgroup analysis with test for subgroup differences (Q-between). */
export function subgroupAnalysis(studies) {
  const groups = new Map();
  for (const study of studies) {
    const key = study.group || 'All';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(study);
  }
  const overall = metaAnalyse(studies);
  const subgroups = [...groups.entries()].map(([name, members]) => ({
    name,
    k: members.length,
    result: members.length >= 2 ? metaAnalyse(members) : null,
    single: members.length === 1 ? members[0] : null,
  }));
  // Q-between = Q-total - sum Q-within (fixed-effect decomposition)
  const qWithin = subgroups.reduce(
    (sum, group) => sum + (group.result ? group.result.q : 0), 0,
  );
  const qBetween = Math.max(0, overall.q - qWithin);
  return { overall, subgroups, qBetween, dfBetween: groups.size - 1 };
}

/** Random-effects meta-regression, one covariate (method of moments). */
export function metaRegression(studies, covariate) {
  const x = studies.map((s) => Number(s[covariate]));
  if (x.some((v) => !Number.isFinite(v)) || studies.length < 4) return null;
  const base = metaAnalyse(studies);
  const weights = studies.map((s) => 1 / (s.vi + base.tau2));
  const sw = weights.reduce((a, b) => a + b, 0);
  const mx = x.reduce((sum, xi, i) => sum + weights[i] * xi, 0) / sw;
  const my = studies.reduce((sum, s, i) => sum + weights[i] * s.yi, 0) / sw;
  const sxx = x.reduce((sum, xi, i) => sum + weights[i] * (xi - mx) ** 2, 0);
  const sxy = x.reduce((sum, xi, i) => sum + weights[i] * (xi - mx) * (studies[i].yi - my), 0);
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  const seSlope = Math.sqrt(1 / sxx);
  return {
    intercept, slope, seSlope, z: slope / seSlope,
    lower: slope - Z * seSlope, upper: slope + Z * seSlope,
    tau2: base.tau2,
  };
}

/** Hartung–Knapp adjusted CI for the random-effects estimate. */
export function hartungKnapp(studies, result) {
  const k = studies.length;
  if (k < 2) return null;
  const weights = studies.map((s) => 1 / (s.vi + result.tau2));
  const sw = weights.reduce((a, b) => a + b, 0);
  const q = studies.reduce(
    (sum, s, i) => sum + weights[i] * (s.yi - result.random.estimate) ** 2, 0,
  ) / (k - 1);
  const se = Math.sqrt(Math.max(q, 1) / sw);
  // t critical approx via normal for large k; table for small df
  const tCrit = { 1: 12.706, 2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571, 6: 2.447, 7: 2.365, 8: 2.306, 9: 2.262, 10: 2.228 }[k - 1] || 1.96;
  return {
    estimate: result.random.estimate,
    lower: result.random.estimate - tCrit * se,
    upper: result.random.estimate + tCrit * se,
    se,
  };
}

/** Duval & Tweedie trim-and-fill (L0 estimator, simplified iteration). */
export function trimAndFill(studies) {
  if (studies.length < 4) return null;
  const sorted = [...studies].sort((a, b) => a.yi - b.yi);
  let trimmed = [];
  let working = [...sorted];
  for (let iteration = 0; iteration < 10; iteration += 1) {
    const centre = metaAnalyse(working).random.estimate;
    const deviations = working.map((s) => s.yi - centre);
    const ranks = deviations
      .map((d, i) => ({ i, abs: Math.abs(d), sign: Math.sign(d) }))
      .sort((a, b) => a.abs - b.abs)
      .map((entry, rank) => ({ ...entry, rank: rank + 1 }));
    const tRank = ranks.filter((r) => r.sign > 0).reduce((sum, r) => sum + r.rank, 0);
    const n = working.length;
    const l0 = Math.max(0, Math.round((4 * tRank - n * (n + 1)) / (2 * n - 1)));
    if (l0 === 0 || l0 >= n - 2) break;
    trimmed = working.slice(n - l0);
    working = working.slice(0, n - l0);
    if (trimmed.length === l0 && iteration > 0) break;
  }
  if (!trimmed.length) {
    return { filled: 0, adjusted: metaAnalyse(studies).random };
  }
  const centre = metaAnalyse(working).random.estimate;
  const filledStudies = trimmed.map((s) => ({
    label: `${s.label} (filled)`,
    yi: 2 * centre - s.yi,
    vi: s.vi,
  }));
  const adjusted = metaAnalyse([...studies, ...filledStudies]);
  return { filled: filledStudies.length, adjusted: adjusted.random };
}
