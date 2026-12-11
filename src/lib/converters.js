// Meta-analysis data converters (Wan 2014, Luo 2018, Cochrane
// Handbook formulas). Pure — tested.

/** Median + IQR (q1, median, q3, n) → mean, SD (Wan et al. 2014). */
export function medianIqrToMeanSd({ q1, median, q3, n }) {
  const mean = (q1 + median + q3) / 3;
  // Wan: SD ≈ (q3-q1) / (2 * Φ^-1((0.75n-0.125)/(n+0.25)))
  const p = (0.75 * n - 0.125) / (n + 0.25);
  const sd = (q3 - q1) / (2 * inverseNormal(p));
  return { mean, sd };
}

/** Median + range (min, median, max, n) → mean, SD (Wan 2014). */
export function medianRangeToMeanSd({ min, median, max, n }) {
  const mean = n > 25 ? median : (min + 2 * median + max) / 4;
  const p = (n - 0.375) / (n + 0.25);
  const sd = (max - min) / (2 * inverseNormal(p));
  return { mean, sd };
}

/** Luo 2018 optimal mean from quartiles. */
export function luoMean({ q1, median, q3, n }) {
  const w = 2.2 / (2.2 + n ** 0.75);
  return (0.7 + 0.39 / n) * ((q1 + q3) / 2) + (0.3 - 0.39 / n) * median * (1 - w) + w * median;
}

export function ciToSd({ lower, upper, n }) {
  const se = (upper - lower) / (2 * 1.959964);
  return { se, sd: se * Math.sqrt(n) };
}

export function seToSd(se, n) {
  return se * Math.sqrt(n);
}

/** Combine two subgroups into one mean/SD (Cochrane Handbook). */
export function combineGroups(a, b) {
  const n = a.n + b.n;
  const mean = (a.n * a.mean + b.n * b.mean) / n;
  const sd = Math.sqrt((
    (a.n - 1) * a.sd ** 2 + (b.n - 1) * b.sd ** 2
    + (a.n * b.n / n) * (a.mean - b.mean) ** 2
  ) / (n - 1));
  return { n, mean, sd };
}

/** Odds ratio → standardised mean difference (Chinn 2000). */
export function orToSmd(or) {
  return Math.log(or) * (Math.sqrt(3) / Math.PI);
}

/** Acklam's inverse normal CDF approximation. */
export function inverseNormal(p) {
  const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02,
    1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
  const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02,
    6.680131188771972e+01, -1.328068155288572e+01];
  const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00,
    -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
  const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00,
    3.754408661907416e+00];
  const plow = 0.02425;
  const phigh = 1 - plow;
  let q;
  let r;
  if (p < plow) {
    q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5])
      / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > phigh) {
    q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5])
      / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  q = p - 0.5;
  r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q
    / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}
