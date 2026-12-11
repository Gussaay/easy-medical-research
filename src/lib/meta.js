// Meta-analysis engine: effect sizes, fixed + DerSimonian–Laird
// random effects, heterogeneity, Egger, leave-one-out. Pure — tested
// against hand-verified values.

const Z = 1.959964;

export function binaryEffect({ a, n1, c, n2 }, measure = 'OR') {
  // a events of n1 (intervention), c events of n2 (control); 0.5 correction
  let [e1, t1, e2, t2] = [a, n1, c, n2];
  if (e1 === 0 || e2 === 0 || e1 === t1 || e2 === t2) {
    e1 += 0.5; t1 += 1; e2 += 0.5; t2 += 1;
  }
  if (measure === 'RR') {
    const yi = Math.log((e1 / t1) / (e2 / t2));
    const vi = 1 / e1 - 1 / t1 + 1 / e2 - 1 / t2;
    return { yi, vi };
  }
  const yi = Math.log((e1 * (t2 - e2)) / ((t1 - e1) * e2));
  const vi = 1 / e1 + 1 / (t1 - e1) + 1 / e2 + 1 / (t2 - e2);
  return { yi, vi };
}

export function continuousEffect({ m1, sd1, n1, m2, sd2, n2 }, measure = 'MD') {
  if (measure === 'SMD') {
    const sp = Math.sqrt(((n1 - 1) * sd1 ** 2 + (n2 - 1) * sd2 ** 2) / (n1 + n2 - 2));
    const d = (m1 - m2) / sp;
    const j = 1 - 3 / (4 * (n1 + n2) - 9); // Hedges correction
    const yi = j * d;
    const vi = j * j * ((n1 + n2) / (n1 * n2) + (d * d) / (2 * (n1 + n2)));
    return { yi, vi };
  }
  return { yi: m1 - m2, vi: sd1 ** 2 / n1 + sd2 ** 2 / n2 };
}

/** Generic estimate with CI (ratio measures pass log=true). */
export function genericEffect(estimate, lower, upper, log = true) {
  const yi = log ? Math.log(estimate) : estimate;
  const se = log
    ? (Math.log(upper) - Math.log(lower)) / (2 * Z)
    : (upper - lower) / (2 * Z);
  return { yi, vi: se * se };
}

function poolFixed(studies) {
  const w = studies.map((s) => 1 / s.vi);
  const sw = w.reduce((x, y) => x + y, 0);
  const estimate = studies.reduce((sum, s, i) => sum + w[i] * s.yi, 0) / sw;
  return { estimate, se: Math.sqrt(1 / sw), weights: w.map((x) => (x / sw) * 100) };
}

export function metaAnalyse(studies) {
  // studies: [{label, yi, vi, group?}]
  const k = studies.length;
  const fixed = poolFixed(studies);
  const q = studies.reduce((sum, s) => sum + (1 / s.vi) * (s.yi - fixed.estimate) ** 2, 0);
  const df = k - 1;
  const c = studies.reduce((sum, s) => sum + 1 / s.vi, 0)
    - studies.reduce((sum, s) => sum + 1 / (s.vi * s.vi), 0)
      / studies.reduce((sum, s) => sum + 1 / s.vi, 0);
  const tau2 = df > 0 ? Math.max(0, (q - df) / c) : 0;
  const i2 = q > 0 ? Math.max(0, ((q - df) / q) * 100) : 0;

  const randomStudies = studies.map((s) => ({ ...s, vi: s.vi + tau2 }));
  const random = poolFixed(randomStudies);

  const withCi = (pool) => ({
    estimate: pool.estimate,
    se: pool.se,
    lower: pool.estimate - Z * pool.se,
    upper: pool.estimate + Z * pool.se,
    z: pool.estimate / pool.se,
    weights: pool.weights,
  });

  // Egger regression: yi/se ~ 1/se, intercept test (k>=3)
  let egger = null;
  if (k >= 3) {
    const x = studies.map((s) => 1 / Math.sqrt(s.vi));
    const y = studies.map((s) => s.yi / Math.sqrt(s.vi));
    const mx = x.reduce((a, b) => a + b, 0) / k;
    const my = y.reduce((a, b) => a + b, 0) / k;
    const sxx = x.reduce((sum, xi) => sum + (xi - mx) ** 2, 0);
    const sxy = x.reduce((sum, xi, i) => sum + (xi - mx) * (y[i] - my), 0);
    const slope = sxy / sxx;
    const intercept = my - slope * mx;
    const resid = y.map((yi, i) => yi - (intercept + slope * x[i]));
    const mse = resid.reduce((sum, r) => sum + r * r, 0) / (k - 2);
    const seIntercept = Math.sqrt(mse * (1 / k + (mx * mx) / sxx));
    egger = { intercept, se: seIntercept, t: intercept / seIntercept, df: k - 2 };
  }

  const leaveOneOut = studies.map((s, i) => {
    const rest = studies.filter((_, j) => j !== i);
    if (rest.length < 2) return { omitted: s.label, estimate: null };
    const sub = metaAnalyseShallow(rest);
    return { omitted: s.label, estimate: sub.estimate, lower: sub.lower, upper: sub.upper };
  });

  const prediction = k >= 3 && tau2 > 0
    ? {
      lower: random.estimate - Z * Math.sqrt(tau2 + random.se ** 2),
      upper: random.estimate + Z * Math.sqrt(tau2 + random.se ** 2),
    }
    : null;

  return {
    k, q, df, i2, tau2,
    fixed: withCi(fixed),
    random: withCi(random),
    egger,
    leaveOneOut,
    prediction,
    studies: studies.map((s, i) => ({
      ...s,
      se: Math.sqrt(s.vi),
      lower: s.yi - Z * Math.sqrt(s.vi),
      upper: s.yi + Z * Math.sqrt(s.vi),
      weightRandom: random.weights[i],
    })),
  };
}

function metaAnalyseShallow(studies) {
  const fixed = poolFixed(studies);
  const q = studies.reduce((sum, s) => sum + (1 / s.vi) * (s.yi - fixed.estimate) ** 2, 0);
  const df = studies.length - 1;
  const c = studies.reduce((sum, s) => sum + 1 / s.vi, 0)
    - studies.reduce((sum, s) => sum + 1 / (s.vi * s.vi), 0)
      / studies.reduce((sum, s) => sum + 1 / s.vi, 0);
  const tau2 = df > 0 ? Math.max(0, (q - df) / c) : 0;
  const random = poolFixed(studies.map((s) => ({ ...s, vi: s.vi + tau2 })));
  return {
    estimate: random.estimate,
    lower: random.estimate - Z * random.se,
    upper: random.estimate + Z * random.se,
  };
}
