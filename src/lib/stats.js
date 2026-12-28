// Advanced statistics engine, pure JS: distribution functions
// (incomplete beta/gamma), hypothesis tests with effect sizes and
// confidence intervals, regression, survival, diagnostic accuracy.
// Every function returns numbers a reviewer can reproduce.

/* ---------- distribution machinery ---------- */

const lnGamma = (x) => {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091,
    -1.231739572450155, 0.001208650973866179, -0.000005395239384953];
  let y = x;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (const coef of c) { y += 1; ser += coef / y; }
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
};

function betacf(a, b, x) {
  const MAXIT = 200; const EPS = 3e-12; const FPMIN = 1e-300;
  const qab = a + b; const qap = a + 1; const qam = a - 1;
  let c = 1; let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAXIT; m += 1) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d; h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

export function incompleteBeta(x, a, b) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b)
    + a * Math.log(x) + b * Math.log(1 - x));
  if (x < (a + 1) / (a + b + 2)) return (bt * betacf(a, b, x)) / a;
  return 1 - (bt * betacf(b, a, 1 - x)) / b;
}

export function incompleteGammaP(a, x) {
  if (x <= 0) return 0;
  if (x < a + 1) {
    let ap = a; let sum = 1 / a; let del = sum;
    for (let n = 0; n < 200; n += 1) {
      ap += 1; del *= x / ap; sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-12) break;
    }
    return sum * Math.exp(-x + a * Math.log(x) - lnGamma(a));
  }
  let b = x + 1 - a; let c = 1e300; let d = 1 / b; let h = d;
  for (let i = 1; i < 200; i += 1) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-12) break;
  }
  return 1 - Math.exp(-x + a * Math.log(x) - lnGamma(a)) * h;
}

export const normalCdf = (z) => 0.5 * (1 + erf(z / Math.SQRT2));
function erf(x) {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
  return sign * y;
}

export const tPValue = (t, df) => incompleteBeta(df / (df + t * t), df / 2, 0.5);
export const chiSquarePValue = (x, df) => 1 - incompleteGammaP(df / 2, x / 2);
export const fPValue = (f, d1, d2) => incompleteBeta(d2 / (d2 + d1 * f), d2 / 2, d1 / 2);
export const normalPValue = (z) => 2 * (1 - normalCdf(Math.abs(z)));

/** Inverse of the standard normal CDF (Acklam), for p in (0, 1). */
export function normalQuantile(p) {
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  let q; let r;
  if (p < lo) {
    q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - lo) {
    q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  q = p - 0.5; r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/**
 * Critical value of Student's t for a two-sided 95% (or other) interval.
 * Confidence intervals of means use this, not 1.96 (review of the Malaz
 * thesis: the milk difference CI with 1.96 was 8.805–25.302, Welch's t
 * gives 8.607–25.500).
 */
export function tCritical(df, level = 0.95) {
  if (!Number.isFinite(df) || df <= 0) return NaN;
  const alpha = 1 - level;
  let lo = 0; let hi = 1000;
  for (let i = 0; i < 200; i += 1) {
    const mid = (lo + hi) / 2;
    if (tPValue(mid, df) > alpha) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Shapiro–Wilk W test (Royston 1992/1995, as in R's shapiro.test and SPSS),
 * for 3 to 5000 values. Replaces Jarque–Bera, which is meant for large samples.
 */
export function shapiroWilk(values) {
  const x = values.map(numeric).filter(Number.isFinite).sort((p, q) => p - q);
  const n = x.length;
  if (n < 3 || n > 5000) return null;
  const range = x[n - 1] - x[0];
  if (range === 0) return { statistic: 1, p: 1 };
  const m = Array.from({ length: n }, (_, i) => normalQuantile((i + 1 - 0.375) / (n + 0.25)));
  const mm = m.reduce((acc, v) => acc + v * v, 0);
  const u = 1 / Math.sqrt(n);
  const a = new Array(n).fill(0);
  if (n === 3) {
    a[0] = -Math.SQRT1_2; a[2] = Math.SQRT1_2;
  } else {
    const poly = (cs, v) => cs.reduce((acc, coef, i) => acc + coef * v ** i, 0);
    const an = m[n - 1] / Math.sqrt(mm) + poly([0, 0.221157, -0.147981, -2.07119, 4.434685, -2.706056], u);
    let phi; let start;
    if (n > 5) {
      const an1 = m[n - 2] / Math.sqrt(mm) + poly([0, 0.042981, -0.293762, -1.752461, 5.682633, -3.582633], u);
      phi = (mm - 2 * m[n - 1] ** 2 - 2 * m[n - 2] ** 2) / (1 - 2 * an ** 2 - 2 * an1 ** 2);
      a[n - 1] = an; a[0] = -an; a[n - 2] = an1; a[1] = -an1; start = 2;
    } else {
      phi = (mm - 2 * m[n - 1] ** 2) / (1 - 2 * an ** 2);
      a[n - 1] = an; a[0] = -an; start = 1;
    }
    for (let i = start; i < n - start; i += 1) a[i] = m[i] / Math.sqrt(phi);
  }
  const mean = x.reduce((acc, v) => acc + v, 0) / n;
  const ss = x.reduce((acc, v) => acc + (v - mean) ** 2, 0);
  const W = Math.min(1, (a.reduce((acc, ai, i) => acc + ai * x[i], 0) ** 2) / ss);
  let p;
  if (n === 3) {
    p = Math.max(0, (6 / Math.PI) * (Math.asin(Math.sqrt(W)) - Math.asin(Math.sqrt(0.75))));
  } else if (n <= 11) {
    const gamma = -2.273 + 0.459 * n;
    const mu = 0.544 - 0.39978 * n + 0.025054 * n ** 2 - 0.0006714 * n ** 3;
    const sigma = Math.exp(1.3822 - 0.77857 * n + 0.062767 * n ** 2 - 0.0020322 * n ** 3);
    const w1 = -Math.log(gamma - Math.log(1 - W));
    p = 1 - normalCdf((w1 - mu) / sigma);
  } else {
    const ln = Math.log(n);
    const mu = -1.5861 - 0.31082 * ln - 0.083751 * ln ** 2 + 0.0038915 * ln ** 3;
    const sigma = Math.exp(-0.4803 - 0.082676 * ln + 0.0030302 * ln ** 2);
    p = 1 - normalCdf((Math.log(1 - W) - mu) / sigma);
  }
  return { statistic: W, p: Math.min(1, Math.max(0, p)) };
}

/* ---------- descriptives ---------- */

const numeric = v => v == null || (typeof v === 'string' && !v.trim()) || typeof v === 'object' ? NaN : Number(v);
const clean = (values) => values.map(numeric).filter(Number.isFinite);

export function describe(values) {
  const xs = clean(values).sort((a, b) => a - b);
  const n = xs.length;
  if (!n) return null;
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  const variance = n > 1 ? xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1) : 0;
  const sd = Math.sqrt(variance);
  const quantile = (q) => {
    const pos = (n - 1) * q;
    const base = Math.floor(pos);
    return xs[base] + (xs[base + 1] !== undefined ? (pos - base) * (xs[base + 1] - xs[base]) : 0);
  };
  const median = quantile(0.5);
  const q1 = quantile(0.25);
  const q3 = quantile(0.75);
  const skew = sd ? xs.reduce((a, b) => a + ((b - mean) / sd) ** 3, 0) / n : 0;
  const kurtosis = sd ? xs.reduce((a, b) => a + ((b - mean) / sd) ** 4, 0) / n - 3 : 0;
  // Shapiro–Wilk normality (3 to 5000 values); Jarque–Bera only beyond that.
  const sw = shapiroWilk(xs);
  const jb = (n / 6) * (skew ** 2 + (kurtosis ** 2) / 4);
  const normality = sw
    ? { test: 'Shapiro–Wilk', statistic: sw.statistic, p: sw.p, normal: sw.p > 0.05 }
    : { test: n > 5000 ? 'Jarque–Bera' : 'too few values', statistic: n > 5000 ? jb : NaN, p: n > 5000 ? chiSquarePValue(jb, 2) : 1, normal: true };
  const se = sd / Math.sqrt(n);
  const tc = n > 1 ? tCritical(n - 1) : NaN;
  return {
    n, mean, sd, median, q1, q3, iqr: q3 - q1,
    min: xs[0], max: xs[n - 1], skew, kurtosis,
    ci95: [mean - tc * se, mean + tc * se],
    normality,
  };
}

const ranks = (values) => {
  const sorted = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const out = new Array(values.length);
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1].v === sorted[i].v) j += 1;
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k += 1) out[sorted[k].i] = avgRank;
    i = j + 1;
  }
  return out;
};

const tieCorrection = (values) => {
  const counts = new Map();
  values.forEach((v) => counts.set(v, (counts.get(v) || 0) + 1));
  return [...counts.values()].reduce((acc, t) => acc + (t ** 3 - t), 0);
};

/* ---------- group comparisons ---------- */

export function tTestIndependent(a, b, welch = true) {
  const A = clean(a); const B = clean(b);
  const da = describe(A); const db = describe(B);
  const diff = da.mean - db.mean;
  let t; let df; let se;
  if (welch) {
    se = Math.sqrt(da.sd ** 2 / da.n + db.sd ** 2 / db.n);
    t = diff / se;
    df = (da.sd ** 2 / da.n + db.sd ** 2 / db.n) ** 2
      / ((da.sd ** 2 / da.n) ** 2 / (da.n - 1) + (db.sd ** 2 / db.n) ** 2 / (db.n - 1));
  } else {
    const pooled = ((da.n - 1) * da.sd ** 2 + (db.n - 1) * db.sd ** 2) / (da.n + db.n - 2);
    se = Math.sqrt(pooled * (1 / da.n + 1 / db.n));
    t = diff / se;
    df = da.n + db.n - 2;
  }
  const pooledSd = Math.sqrt(((da.n - 1) * da.sd ** 2 + (db.n - 1) * db.sd ** 2) / (da.n + db.n - 2));
  return {
    test: welch ? "Welch's independent t-test" : "Student's independent t-test",
    statistic: t, df, p: tPValue(t, df),
    meanDifference: diff, ci95: [diff - tCritical(df) * se, diff + tCritical(df) * se],
    cohensD: pooledSd ? diff / pooledSd : 0,
    groups: [da, db],
  };
}

export function tTestPaired(a, b) {
  const pairs = a.map((v, i) => [numeric(v), numeric(b[i])]).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  const diffs = pairs.map(([x, y]) => x - y);
  const d = describe(diffs);
  const se = d.sd / Math.sqrt(d.n);
  const t = d.mean / se;
  return {
    test: 'Paired t-test', statistic: t, df: d.n - 1, p: tPValue(t, d.n - 1),
    meanDifference: d.mean, ci95: [d.mean - tCritical(d.n - 1) * se, d.mean + tCritical(d.n - 1) * se],
    cohensD: d.sd ? d.mean / d.sd : 0, n: d.n,
  };
}

export function mannWhitney(a, b) {
  const A = clean(a); const B = clean(b);
  const all = [...A, ...B];
  const r = ranks(all);
  const rankSumA = r.slice(0, A.length).reduce((x, y) => x + y, 0);
  const U = rankSumA - (A.length * (A.length + 1)) / 2;
  const meanU = (A.length * B.length) / 2;
  const tie = tieCorrection(all);
  const sdU = Math.sqrt((A.length * B.length * (all.length + 1) / 12)
    - (A.length * B.length * tie) / (12 * all.length * (all.length - 1)));
  const z = (U - meanU) / sdU;
  return {
    test: 'Mann–Whitney U test', statistic: U, z, p: normalPValue(z),
    rankBiserial: 1 - (2 * U) / (A.length * B.length),
    medians: [describe(A).median, describe(B).median], ns: [A.length, B.length],
  };
}

export function wilcoxon(a, b) {
  const diffs = a.map((v, i) => numeric(v) - numeric(b[i]))
    .filter((d) => Number.isFinite(d) && d !== 0);
  const r = ranks(diffs.map(Math.abs));
  const wPlus = diffs.reduce((acc, d, i) => acc + (d > 0 ? r[i] : 0), 0);
  const n = diffs.length;
  const meanW = (n * (n + 1)) / 4;
  const sdW = Math.sqrt((n * (n + 1) * (2 * n + 1)) / 24 - tieCorrection(diffs.map(Math.abs)) / 48);
  const z = (wPlus - meanW) / sdW;
  return { test: 'Wilcoxon signed-rank test', statistic: wPlus, z, p: normalPValue(z), n };
}

export function anova(groups) {
  const cleaned = groups.map(clean).filter((g) => g.length);
  const all = cleaned.flat();
  const grand = all.reduce((a, b) => a + b, 0) / all.length;
  let ssBetween = 0; let ssWithin = 0;
  for (const group of cleaned) {
    const mean = group.reduce((a, b) => a + b, 0) / group.length;
    ssBetween += group.length * (mean - grand) ** 2;
    ssWithin += group.reduce((a, b) => a + (b - mean) ** 2, 0);
  }
  const dfBetween = cleaned.length - 1;
  const dfWithin = all.length - cleaned.length;
  const F = (ssBetween / dfBetween) / (ssWithin / dfWithin);
  return {
    test: 'One-way ANOVA', statistic: F, df: [dfBetween, dfWithin],
    p: fPValue(F, dfBetween, dfWithin),
    etaSquared: ssBetween / (ssBetween + ssWithin),
    groupSummaries: cleaned.map(describe),
  };
}

export function kruskalWallis(groups) {
  const cleaned = groups.map(clean).filter((g) => g.length);
  const all = cleaned.flat();
  const r = ranks(all);
  let offset = 0;
  let H = 0;
  for (const group of cleaned) {
    const rankSum = r.slice(offset, offset + group.length).reduce((a, b) => a + b, 0);
    H += (rankSum ** 2) / group.length;
    offset += group.length;
  }
  H = (12 / (all.length * (all.length + 1))) * H - 3 * (all.length + 1);
  const tie = 1 - tieCorrection(all) / (all.length ** 3 - all.length);
  H /= tie;
  const df = cleaned.length - 1;
  return {
    test: 'Kruskal–Wallis test', statistic: H, df, p: chiSquarePValue(H, df),
    groupSummaries: cleaned.map(describe),
  };
}

/* ---------- categorical ---------- */

export function chiSquare(table) {
  const rows = table.length;
  const cols = table[0]?.length || 0;
  const cells = table.flat().reduce((a, b) => a + b, 0);
  if (rows < 2 || cols < 2 || !cells) {
    throw new Error('These two variables give no table to test: each needs at least two answers with data in the selected rows.');
  }
  const rowTotals = table.map((r) => r.reduce((a, b) => a + b, 0));
  const colTotals = Array.from({ length: cols }, (_, j) => table.reduce((a, r) => a + r[j], 0));
  const total = rowTotals.reduce((a, b) => a + b, 0);
  if(rowTotals.includes(0) || colTotals.includes(0)) throw new Error('Remove rows or columns with no observations before testing the table.');
  let chi2 = 0;
  let minExpected = Infinity;
  for (let i = 0; i < rows; i += 1) {
    for (let j = 0; j < cols; j += 1) {
      const expected = (rowTotals[i] * colTotals[j]) / total;
      minExpected = Math.min(minExpected, expected);
      chi2 += ((table[i][j] - expected) ** 2) / expected;
    }
  }
  const df = (rows - 1) * (cols - 1);
  return {
    test: 'Chi-square test of independence', statistic: chi2, df,
    p: chiSquarePValue(chi2, df),
    cramersV: Math.sqrt(chi2 / (total * Math.min(rows - 1, cols - 1))),
    minExpected, total,
    warning: minExpected < 5
      ? (rows === 2 && cols === 2
        ? 'Some expected counts are below 5, so Fisher\'s exact test is the one to report.'
        : 'Some expected counts are below 5, so use a Fisher–Freeman–Halton test with exact calculation or labeled Monte Carlo approximation.')
      : '',
    expectedBelow5: (() => {
      let k = 0;
      for (let i = 0; i < rows; i += 1) for (let j = 0; j < cols; j += 1) if ((rowTotals[i] * colTotals[j]) / total < 5) k += 1;
      return k;
    })(),
  };
}

/** Seeded random numbers, so an exact p value by simulation is the same every time. */
function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Fisher–Freeman–Halton exact test for an r×c table, by Monte Carlo
 * (random tables with the same row and column totals, as SPSS Exact Tests
 * does). Tables as probable or less probable than the observed one count.
 */
export function exactRxC(input, simulations = 10000, seed = 20261216) {
  // One orientation for every table, so A x B and B x A draw the same random
  // tables and give the same p value (the Analysis page and the Results check
  // put the outcome on different sides).
  const flip = (t) => t[0].map((_, j) => t.map((row) => row[j]));
  const flipped = flip(input);
  const table = input.length > flipped.length || (input.length === flipped.length && JSON.stringify(input) > JSON.stringify(flipped)) ? flipped : input;
  const rows = table.length; const cols = table[0].length;
  const rowLabels = []; const colLabels = [];
  table.forEach((row, i) => row.forEach((count, j) => {
    for (let k = 0; k < count; k += 1) { rowLabels.push(i); colLabels.push(j); }
  }));
  const N = rowLabels.length;
  const lnProb = (t) => t.reduce((acc, row) => acc - row.reduce((s, v) => s + lnGamma(v + 1), 0), 0);
  const observed = lnProb(table);
  const rand = seededRandom(seed);
  const cols2 = colLabels.slice();
  let atLeast = 0;
  for (let s = 0; s < simulations; s += 1) {
    for (let i = N - 1; i > 0; i -= 1) {
      const j = Math.floor(rand() * (i + 1));
      [cols2[i], cols2[j]] = [cols2[j], cols2[i]];
    }
    const t = Array.from({ length: rows }, () => new Array(cols).fill(0));
    for (let i = 0; i < N; i += 1) t[rowLabels[i]][cols2[i]] += 1;
    if (lnProb(t) <= observed + 1e-7) atLeast += 1;
  }
  // Include the observed table in the Monte Carlo rank test; never report p=0.
  const p = (atLeast + 1) / (simulations + 1);
  // Wilson uncertainty for the underlying simulation probability, including extremes.
  const raw = atLeast / simulations; const z = 2.576;
  const denom = 1 + z*z/simulations;
  const centre = (raw+z*z/(2*simulations))/denom;
  const half = z*Math.sqrt(raw*(1-raw)/simulations+z*z/(4*simulations*simulations))/denom;
  return { test: 'Fisher–Freeman–Halton exact test (Monte Carlo)', p, ci99: [Math.max(0, centre-half), Math.min(1, centre+half)], simulations, exceedances:atLeast, seed };
}

const lnFactorial = (n) => lnGamma(n + 1);

export function fisherExact([[a, b], [c, d]]) {
  const row1 = a + b; const row2 = c + d; const col1 = a + c; const total = row1 + row2;
  const prob = (x) => Math.exp(
    lnFactorial(row1) + lnFactorial(row2) + lnFactorial(col1) + lnFactorial(total - col1)
    - lnFactorial(total) - lnFactorial(x) - lnFactorial(row1 - x)
    - lnFactorial(col1 - x) - lnFactorial(row2 - col1 + x),
  );
  const pObserved = prob(a);
  let p = 0;
  const lo = Math.max(0, col1 - row2);
  const hi = Math.min(row1, col1);
  for (let x = lo; x <= hi; x += 1) {
    if (prob(x) <= pObserved * (1 + 1e-9)) p += prob(x);
  }
  // A zero cell makes the odds ratio infinite or undefined: add 0.5 to every
  // cell (Haldane–Anscombe correction) for the ratio and its interval.
  const haldane = [a, b, c, d].some((v) => v === 0);
  const [A, B, C, D] = haldane ? [a, b, c, d].map((v) => v + 0.5) : [a, b, c, d];
  const oddsRatio = (A * D) / (B * C);
  const se = Math.sqrt(1 / A + 1 / B + 1 / C + 1 / D);
  return {
    test: "Fisher's exact test", p,
    oddsRatio, ci95: [Math.exp(Math.log(oddsRatio) - 1.96 * se), Math.exp(Math.log(oddsRatio) + 1.96 * se)],
    haldane,
  };
}

export function oddsRiskRatios(table) {
  const haldane = table.flat().some((v) => v === 0);
  const [[a, b], [c, d]] = haldane ? table.map((row) => row.map((v) => v + 0.5)) : table;
  const or = (a * d) / (b * c);
  const seOr = Math.sqrt(1 / a + 1 / b + 1 / c + 1 / d);
  const rr = (a / (a + b)) / (c / (c + d));
  const seRr = Math.sqrt(1 / a - 1 / (a + b) + 1 / c - 1 / (c + d));
  return {
    haldane,
    oddsRatio: or, orCi95: [Math.exp(Math.log(or) - 1.96 * seOr), Math.exp(Math.log(or) + 1.96 * seOr)],
    riskRatio: rr, rrCi95: [Math.exp(Math.log(rr) - 1.96 * seRr), Math.exp(Math.log(rr) + 1.96 * seRr)],
    // Risk difference and number needed from the counts as they are.
    riskDifference: table[0][0] / (table[0][0] + table[0][1]) - table[1][0] / (table[1][0] + table[1][1]),
    // No NNT when the two risks are the same (1 / 0).
    nnt: (() => { const rd = table[0][0] / (table[0][0] + table[0][1]) - table[1][0] / (table[1][0] + table[1][1]); return rd ? Math.abs(1 / rd) : null; })(),
  };
}

export function mcnemar(b, c) {
  const chi2 = ((Math.abs(b - c) - 1) ** 2) / (b + c);
  return { test: "McNemar's test", statistic: chi2, df: 1, p: chiSquarePValue(chi2, 1) };
}

/* ---------- correlation ---------- */

export function correlation(x, y, method = 'pearson') {
  const pairs = x.map((v, i) => [numeric(v), numeric(y[i])])
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
  let xs = pairs.map((p) => p[0]);
  let ys = pairs.map((p) => p[1]);
  if (method === 'spearman') { xs = ranks(xs); ys = ranks(ys); }
  const n = pairs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  const num = xs.reduce((acc, v, i) => acc + (v - mx) * (ys[i] - my), 0);
  const den = Math.sqrt(
    xs.reduce((acc, v) => acc + (v - mx) ** 2, 0)
    * ys.reduce((acc, v) => acc + (v - my) ** 2, 0),
  );
  const r = num / den;
  const t = r * Math.sqrt((n - 2) / (1 - r * r));
  const z = 0.5 * Math.log((1 + r) / (1 - r));
  const seZ = 1 / Math.sqrt(n - 3);
  const back = (v) => (Math.exp(2 * v) - 1) / (Math.exp(2 * v) + 1);
  return {
    test: method === 'spearman' ? "Spearman's rho" : "Pearson's r",
    r, n, p: tPValue(t, n - 2),
    ci95: [back(z - 1.96 * seZ), back(z + 1.96 * seZ)],
  };
}

/* ---------- regression ---------- */

export function invertMatrix(matrix) {
  const n = matrix.length;
  const aug = matrix.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < n; row += 1) {
      if (Math.abs(aug[row][col]) > Math.abs(aug[pivot][col])) pivot = row;
    }
    [aug[col], aug[pivot]] = [aug[pivot], aug[col]];
    const divisor = aug[col][col];
    if (Math.abs(divisor) < 1e-12) throw new Error('Predictors are collinear — remove one and retry.');
    aug[col] = aug[col].map((v) => v / divisor);
    for (let row = 0; row < n; row += 1) {
      if (row === col) continue;
      const factor = aug[row][col];
      aug[row] = aug[row].map((v, j) => v - factor * aug[col][j]);
    }
  }
  return aug.map((row) => row.slice(n));
}

const matVec = (matrix, vector) => matrix.map((row) => row.reduce((a, v, i) => a + v * vector[i], 0));

/** OLS multiple linear regression. X: array of predictor columns. */
export function linearRegression(y, X, names) {
  const rows = y.map((v, i) => [numeric(v), ...X.map((col) => numeric(col[i]))])
    .filter((row) => row.every(Number.isFinite));
  const n = rows.length;
  const design = rows.map((row) => [1, ...row.slice(1)]);
  const outcome = rows.map((row) => row[0]);
  const k = design[0].length;
  const xtx = Array.from({ length: k }, (_, i) =>
    Array.from({ length: k }, (_, j) => design.reduce((acc, row) => acc + row[i] * row[j], 0)));
  const xty = Array.from({ length: k }, (_, i) =>
    design.reduce((acc, row, r) => acc + row[i] * outcome[r], 0));
  const xtxInv = invertMatrix(xtx);
  const beta = matVec(xtxInv, xty);
  const fitted = design.map((row) => row.reduce((a, v, i) => a + v * beta[i], 0));
  const residuals = outcome.map((v, i) => v - fitted[i]);
  const meanY = outcome.reduce((a, b) => a + b, 0) / n;
  const ssRes = residuals.reduce((a, b) => a + b ** 2, 0);
  const ssTot = outcome.reduce((a, b) => a + (b - meanY) ** 2, 0);
  const df = n - k;
  const mse = ssRes / df;
  const terms = beta.map((coef, i) => {
    const se = Math.sqrt(mse * xtxInv[i][i]);
    const t = coef / se;
    return {
      name: i === 0 ? '(Intercept)' : names[i - 1],
      coef, se, t, p: tPValue(t, df),
      ci95: [coef - tCritical(df) * se, coef + tCritical(df) * se],
    };
  });
  const r2 = 1 - ssRes / ssTot;
  const F = ((ssTot - ssRes) / (k - 1)) / mse;
  return {
    test: 'Multiple linear regression', n, terms,
    r2, adjR2: 1 - (1 - r2) * ((n - 1) / df),
    F, fP: fPValue(F, k - 1, df), residualSd: Math.sqrt(mse),
  };
}

/** Logistic regression by IRLS. y: 0/1, X: predictor columns. */
export function logisticRegression(y, X, names) {
  const rows = y.map((v, i) => [numeric(v), ...X.map((col) => numeric(col[i]))])
    .filter((row) => row.every(Number.isFinite));
  const design = rows.map((row) => [1, ...row.slice(1)]);
  const outcome = rows.map((row) => row[0]);
  const k = design[0].length;
  let beta = new Array(k).fill(0);
  let covariance = null;
  for (let iter = 0; iter < 50; iter += 1) {
    const eta = design.map((row) => row.reduce((a, v, i) => a + v * beta[i], 0));
    const p = eta.map((e) => 1 / (1 + Math.exp(-e)));
    const w = p.map((v) => Math.max(v * (1 - v), 1e-9));
    const xtwx = Array.from({ length: k }, (_, i) =>
      Array.from({ length: k }, (_, j) =>
        design.reduce((acc, row, r) => acc + row[i] * w[r] * row[j], 0)));
    const gradient = Array.from({ length: k }, (_, i) =>
      design.reduce((acc, row, r) => acc + row[i] * (outcome[r] - p[r]), 0));
    covariance = invertMatrix(xtwx);
    const step = matVec(covariance, gradient);
    beta = beta.map((b, i) => b + step[i]);
    if (Math.max(...step.map(Math.abs)) < 1e-8) break;
  }
  const eta = design.map((row) => row.reduce((a, v, i) => a + v * beta[i], 0));
  const p = eta.map((e) => 1 / (1 + Math.exp(-e)));
  const logLik = outcome.reduce((acc, v, i) => acc + v * Math.log(p[i]) + (1 - v) * Math.log(1 - p[i]), 0);
  const pBar = outcome.reduce((a, b) => a + b, 0) / outcome.length;
  const nullLogLik = outcome.length * (pBar * Math.log(pBar) + (1 - pBar) * Math.log(1 - pBar));
  const terms = beta.map((coef, i) => {
    const se = Math.sqrt(covariance[i][i]);
    const z = coef / se;
    return {
      name: i === 0 ? '(Intercept)' : names[i - 1],
      coef, se, z, p: normalPValue(z),
      oddsRatio: Math.exp(coef),
      ci95: [Math.exp(coef - 1.96 * se), Math.exp(coef + 1.96 * se)],
    };
  });
  return {
    test: 'Logistic regression', n: rows.length, terms,
    pseudoR2: 1 - logLik / nullLogLik,
    auc: rocAuc(outcome, p).auc,
  };
}

/* ---------- diagnostic accuracy & reliability ---------- */

export function diagnosticAccuracy(tp, fp, fn, tn) {
  const sens = tp / (tp + fn);
  const spec = tn / (tn + fp);
  return {
    sensitivity: sens, specificity: spec,
    ppv: tp / (tp + fp), npv: tn / (tn + fn),
    lrPlus: sens / (1 - spec), lrMinus: (1 - sens) / spec,
    accuracy: (tp + tn) / (tp + fp + fn + tn),
  };
}

export function rocAuc(outcomes, scores) {
  const pairs = outcomes.map((v, i) => [numeric(v), numeric(scores[i])])
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
  const positives = pairs.filter(([v]) => v === 1).map(([, s]) => s);
  const negatives = pairs.filter(([v]) => v === 0).map(([, s]) => s);
  let wins = 0;
  for (const p of positives) {
    for (const n of negatives) {
      wins += p > n ? 1 : p === n ? 0.5 : 0;
    }
  }
  return { auc: wins / (positives.length * negatives.length), nPos: positives.length, nNeg: negatives.length };
}

export function cronbachAlpha(itemColumns) {
  const rows = itemColumns[0].map((_, i) => itemColumns.map((col) => numeric(col[i])))
    .filter((row) => row.every(Number.isFinite));
  const k = itemColumns.length;
  if (rows.length < 2 || k < 2) throw new Error("Cronbach alpha requires at least two items and two complete records.");
  const itemVars = itemColumns.map((_, i) => describe(rows.map(r=>r[i])).sd ** 2);
  const totals = rows.map((row) => row.reduce((a, b) => a + b, 0));
  const totalVar = describe(totals).sd ** 2;
  return {
    test: "Cronbach's alpha",
    alpha: (k / (k - 1)) * (1 - itemVars.reduce((a, b) => a + b, 0) / totalVar),
    items: k, n: rows.length,
  };
}

/* ---------- survival ---------- */

export function kaplanMeier(times, events) {
  const pairs = times.map((t, i) => [numeric(t), numeric(events[i])])
    .filter(([t, e]) => Number.isFinite(t) && t >= 0 && [0,1].includes(e))
    .sort((a, b) => a[0] - b[0]);
  const steps = [];
  let atRisk = pairs.length;
  let survival = 1;
  let i = 0;
  while (i < pairs.length) {
    const time = pairs[i][0];
    let deaths = 0; let censored = 0;
    while (i < pairs.length && pairs[i][0] === time) {
      if (pairs[i][1] === 1) deaths += 1; else censored += 1;
      i += 1;
    }
    if (deaths) {
      survival *= 1 - deaths / atRisk;
      steps.push({ time, atRisk, deaths, censored, survival });
    }
    atRisk -= deaths + censored;
  }
  const medianStep = steps.find((s) => s.survival <= 0.5);
  return { steps, medianSurvival: medianStep ? medianStep.time : null, n: pairs.length };
}

export function logRank(timesA, eventsA, timesB, eventsB) {
  const pairs = [
    ...timesA.map((t, i) => ({ t: numeric(t), e: numeric(eventsA[i]), g: 0 })),
    ...timesB.map((t, i) => ({ t: numeric(t), e: numeric(eventsB[i]), g: 1 })),
  ].filter((p) => Number.isFinite(p.t) && p.t >= 0 && [0,1].includes(p.e)).sort((a, b) => a.t - b.t);
  let observedA = 0; let expectedA = 0; let variance = 0;
  let i = 0;
  while (i < pairs.length) {
    const time = pairs[i].t;
    const atRisk = pairs.filter((p) => p.t >= time);
    const atRiskA = atRisk.filter((p) => p.g === 0).length;
    const atRiskB = atRisk.length - atRiskA;
    let deaths = 0; let deathsA = 0;
    while (i < pairs.length && pairs[i].t === time) {
      if (pairs[i].e === 1) { deaths += 1; if (pairs[i].g === 0) deathsA += 1; }
      i += 1;
    }
    if (!deaths) continue;
    const n = atRisk.length;
    observedA += deathsA;
    expectedA += (deaths * atRiskA) / n;
    if (n > 1) variance += (atRiskA * atRiskB * deaths * (n - deaths)) / (n * n * (n - 1));
  }
  const chi2 = ((observedA - expectedA) ** 2) / variance;
  return { test: 'Log-rank test', statistic: chi2, df: 1, p: chiSquarePValue(chi2, 1) };
}
