// Advanced meta-analysis: risk difference, REML, diagnostic accuracy,
// trial sequential analysis, network meta-analysis (frequentist).
// Published formulas, own implementation. Pure — tested.
import { metaAnalyse } from './meta.js';

const Z = 1.959964;

/** Risk difference effect for one 2x2 study. */
export function riskDifferenceEffect({ a, n1, c, n2 }) {
  const p1 = a / n1;
  const p2 = c / n2;
  return {
    yi: p1 - p2,
    vi: (p1 * (1 - p1)) / n1 + (p2 * (1 - p2)) / n2,
  };
}

/** REML estimate of tau² by Fisher scoring iteration. */
export function remlTau2(studies) {
  const k = studies.length;
  if (k < 2) return 0;
  let tau2 = metaAnalyse(studies).tau2;
  for (let iteration = 0; iteration < 100; iteration += 1) {
    const w = studies.map((s) => 1 / (s.vi + tau2));
    const sw = w.reduce((a, b) => a + b, 0);
    const mu = studies.reduce((sum, s, i) => sum + w[i] * s.yi, 0) / sw;
    const sw2 = w.reduce((sum, wi) => sum + wi * wi, 0);
    const sw3 = w.reduce((sum, wi) => sum + wi ** 3, 0);
    const score = -0.5 * (sw - sw2 / sw)
      + 0.5 * studies.reduce((sum, s, i) => sum + w[i] * w[i] * (s.yi - mu) ** 2, 0);
    const info = 0.5 * (sw2 - (2 * sw3) / sw + (sw2 * sw2) / (sw * sw));
    if (info <= 0) break;
    const step = score / info;
    tau2 = Math.max(0, tau2 + step);
    if (Math.abs(step) < 1e-8) break;
  }
  return tau2;
}

export function poolWithTau2(studies, tau2) {
  const w = studies.map((s) => 1 / (s.vi + tau2));
  const sw = w.reduce((a, b) => a + b, 0);
  const estimate = studies.reduce((sum, s, i) => sum + w[i] * s.yi, 0) / sw;
  const se = Math.sqrt(1 / sw);
  return { estimate, se, lower: estimate - Z * se, upper: estimate + Z * se, tau2 };
}

/** Diagnostic accuracy: pool sensitivity, specificity, DOR (logit). */
export function dtaMeta(studies) {
  const poolLogit = (pairs) => {
    const effects = pairs.map(({ x, n }) => {
      const adjusted = x === 0 || x === n ? x + 0.5 : x;
      const total = x === 0 || x === n ? n + 1 : n;
      const p = adjusted / total;
      return { yi: Math.log(p / (1 - p)), vi: 1 / adjusted + 1 / (total - adjusted) };
    });
    const result = metaAnalyse(effects);
    const back = (v) => 1 / (1 + Math.exp(-v));
    return {
      pooled: back(result.random.estimate),
      lower: back(result.random.lower),
      upper: back(result.random.upper),
      i2: result.i2,
    };
  };
  const sensitivity = poolLogit(studies.map((s) => ({ x: s.tp, n: s.tp + s.fn })));
  const specificity = poolLogit(studies.map((s) => ({ x: s.tn, n: s.tn + s.fp })));
  const dorEffects = studies.map((s) => {
    const tp = s.tp + 0.5; const fn = s.fn + 0.5; const fp = s.fp + 0.5; const tn = s.tn + 0.5;
    return {
      yi: Math.log((tp * tn) / (fp * fn)),
      vi: 1 / tp + 1 / fn + 1 / fp + 1 / tn,
    };
  });
  const dorResult = metaAnalyse(dorEffects);
  return {
    sensitivity,
    specificity,
    dor: {
      pooled: Math.exp(dorResult.random.estimate),
      lower: Math.exp(dorResult.random.lower),
      upper: Math.exp(dorResult.random.upper),
      i2: dorResult.i2,
    },
    srocPoints: studies.map((s) => ({
      fpr: s.fp / (s.fp + s.tn),
      sensitivity: s.tp / (s.tp + s.fn),
      label: s.label,
    })),
    note: 'Univariate pooling; bivariate/HSROC models need specialist software — '
      + 'report this limitation.',
  };
}

/**
 * Trial sequential analysis (simplified): required information size,
 * cumulative Z by study order, Lan–DeMets O'Brien–Fleming boundary.
 */
export function trialSequential(studies, { alpha = 0.05, power = 0.8 } = {}) {
  const sorted = [...studies];
  const cumulative = [];
  let accrued = 0;
  for (let i = 0; i < sorted.length; i += 1) {
    const subset = sorted.slice(0, i + 1);
    const pooled = subset.length >= 2
      ? metaAnalyse(subset).random
      : { estimate: subset[0].yi, se: Math.sqrt(subset[0].vi) };
    accrued += sorted[i].n || 0;
    cumulative.push({
      label: sorted[i].label,
      accrued,
      z: pooled.estimate / pooled.se,
      estimate: pooled.estimate,
    });
  }
  const totalN = accrued;
  const diversity = sorted.length >= 2 ? Math.min(0.95, metaAnalyse(sorted).i2 / 100) : 0;
  // RIS for a standardised effect of the observed pooled size
  const pooledAll = metaAnalyse(sorted).random;
  const effect = Math.abs(pooledAll.estimate) || 0.2;
  const zAlpha = 1.959964;
  const zBeta = power === 0.9 ? 1.281552 : 0.841621;
  const risUnadjusted = (2 * (zAlpha + zBeta) ** 2) / (effect ** 2) * 2;
  const ris = Math.ceil(risUnadjusted / (1 - diversity));
  const boundary = (fraction) => {
    if (fraction <= 0) return Infinity;
    // Lan-DeMets OBF spending approximation
    return zAlpha / Math.sqrt(Math.min(1, fraction));
  };
  return {
    cumulative: cumulative.map((row) => ({
      ...row,
      fraction: totalN ? row.accrued / ris : 0,
      boundary: boundary(totalN ? row.accrued / ris : 0),
      crossed: Math.abs(row.z) >= boundary(totalN ? row.accrued / ris : 0),
    })),
    ris,
    diversity,
    reachedRis: totalN >= ris,
    note: 'Simplified TSA: RIS from observed effect, diversity-adjusted; '
      + 'boundaries are Lan–DeMets O\'Brien–Fleming approximations.',
  };
}

/**
 * Frequentist network meta-analysis from pairwise contrasts
 * [{treat1, treat2, effect, se}] — weighted least squares with the
 * first treatment as reference; league table + P-scores.
 */
export function networkMeta(contrasts) {
  const treatments = [...new Set(contrasts.flatMap((c) => [c.treat1, c.treat2]))];
  if (treatments.length < 3) return null;
  const reference = treatments[0];
  const params = treatments.slice(1);
  const p = params.length;
  // Design matrix rows: effect(t2 vs t1) = d[t2] - d[t1], d[ref]=0
  const X = contrasts.map((c) => params.map((t) => (c.treat2 === t ? 1 : 0) - (c.treat1 === t ? 1 : 0)));
  const y = contrasts.map((c) => c.effect);
  const w = contrasts.map((c) => 1 / (c.se * c.se));
  // Normal equations (X'WX) d = X'Wy
  const A = Array.from({ length: p }, () => new Array(p).fill(0));
  const b = new Array(p).fill(0);
  for (let i = 0; i < contrasts.length; i += 1) {
    for (let r = 0; r < p; r += 1) {
      b[r] += w[i] * X[i][r] * y[i];
      for (let col = 0; col < p; col += 1) A[r][col] += w[i] * X[i][r] * X[i][col];
    }
  }
  const inverse = invertMatrix(A);
  if (!inverse) return null;
  const d = inverse.map((row) => row.reduce((sum, v, i) => sum + v * b[i], 0));
  const effects = { [reference]: { estimate: 0, se: 0 } };
  params.forEach((t, i) => {
    effects[t] = { estimate: d[i], se: Math.sqrt(Math.max(0, inverse[i][i])) };
  });
  const league = treatments.map((rowT) => treatments.map((colT) => {
    if (rowT === colT) return null;
    const diff = effects[colT].estimate - effects[rowT].estimate;
    const iRow = params.indexOf(rowT);
    const iCol = params.indexOf(colT);
    let variance = 0;
    if (iCol >= 0) variance += inverse[iCol][iCol];
    if (iRow >= 0) variance += inverse[iRow][iRow];
    if (iCol >= 0 && iRow >= 0) variance -= 2 * inverse[iCol][iRow];
    const se = Math.sqrt(Math.max(0, variance));
    return { effect: diff, se, lower: diff - Z * se, upper: diff + Z * se };
  }));
  // P-scores (higher effect = better; state direction to user)
  const normalCdf = (z) => 0.5 * (1 + erf(z / Math.SQRT2));
  const pScores = treatments.map((t, i) => {
    const others = treatments.filter((o) => o !== t);
    const score = others.reduce((sum, o) => {
      const cell = league[i][treatments.indexOf(o)];
      return sum + normalCdf(-cell.effect / (cell.se || 1e-9));
    }, 0) / others.length;
    return { treatment: t, pScore: score };
  }).sort((a, b2) => b2.pScore - a.pScore);
  return { treatments, reference, effects, league, pScores };
}

function erf(x) {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
  return sign * y;
}

function invertMatrix(matrix) {
  const n = matrix.length;
  const augmented = matrix.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < n; row += 1) {
      if (Math.abs(augmented[row][col]) > Math.abs(augmented[pivot][col])) pivot = row;
    }
    if (Math.abs(augmented[pivot][col]) < 1e-12) return null;
    [augmented[col], augmented[pivot]] = [augmented[pivot], augmented[col]];
    const divisor = augmented[col][col];
    augmented[col] = augmented[col].map((v) => v / divisor);
    for (let row = 0; row < n; row += 1) {
      if (row === col) continue;
      const factor = augmented[row][col];
      augmented[row] = augmented[row].map((v, i) => v - factor * augmented[col][i]);
    }
  }
  return augmented.map((row) => row.slice(n));
}
