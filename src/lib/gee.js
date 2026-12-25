// Regression for records that come in groups: many patients of one health centre, many visits of one
// nurse. Records of one group are alike, so an ordinary model counts them as more information than they
// are and gives p values that are too small. This is a GEE with an exchangeable correlation inside each
// group, robust standard errors with the small-sample correction of Mancl and DeRouen, and t tests with
// (groups - coefficients) degrees of freedom. Checked against statsmodels in gee.test.js.
import { fPValue, invertMatrix, tCritical, tPValue } from './stats.js';

const zeros = (k) => Array.from({ length: k }, () => new Array(k).fill(0));
const times = (m, v) => m.map((row) => row.reduce((a, x, i) => a + x * v[i], 0));
const mul = (a, b) => a.map((row) => b[0].map((_, j) => row.reduce((s, x, k) => s + x * b[k][j], 0)));

/**
 * y: numbers (0/1 when `logistic`); X: columns; names; groups: the group of each record.
 * Rows with a missing value anywhere are left out.
 */
export function geeRegression(y, X, names, groups, { logistic = false } = {}) {
  const rows = y.map((v, i) => ({ y: Number(v), x: [1, ...X.map((c) => Number(c[i]))], g: groups[i] }))
    .filter((r) => !Number.isNaN(r.y) && r.x.every((v) => !Number.isNaN(v)) && r.g !== null && r.g !== undefined && r.g !== '');
  const byGroup = new Map();
  for (const r of rows) { const k = String(r.g); if (!byGroup.has(k)) byGroup.set(k, []); byGroup.get(k).push(r); }
  const sets = [...byGroup.values()];
  const n = rows.length; const k = X.length + 1; const G = sets.length;
  if (G <= k) throw new Error(`There are ${G} groups of records for ${k} terms, which is too few for a model that respects the groups. Take out some predictors.`);
  const biggest = Math.max(...sets.map((s) => s.length));
  if (biggest < 2) throw new Error('Every record is in a group of its own, so an ordinary model fits.');
  const mean = (eta) => (logistic ? 1 / (1 + Math.exp(-eta)) : eta);
  const spread = (mu) => (logistic ? Math.max(mu * (1 - mu), 1e-9) : 1);
  let beta = new Array(k).fill(0);
  let alpha = 0; let scale = 1;

  // One group's part: D'V⁻¹D and D'V⁻¹r. With the canonical link D = v·x, so everything reduces to
  // z = √v·x and e = r/√v with the exchangeable matrix between them.
  const part = (set) => {
    const m = set.length;
    const own = 1 / (1 - alpha); const share = alpha / (1 + (m - 1) * alpha);
    const z = []; const e = [];
    for (const r of set) {
      const mu = mean(r.x.reduce((a, v, i) => a + v * beta[i], 0)); const s = Math.sqrt(spread(mu));
      z.push(r.x.map((v) => v * s)); e.push((r.y - mu) / s);
    }
    const zs = z[0].map((_, j) => z.reduce((a, row) => a + row[j], 0)); const es = e.reduce((a, b) => a + b, 0);
    const B = zeros(k); const u = new Array(k).fill(0);
    for (let i = 0; i < k; i += 1) {
      for (let j = 0; j < k; j += 1) B[i][j] = own * (z.reduce((a, row) => a + row[i] * row[j], 0) - share * zs[i] * zs[j]);
      u[i] = own * (z.reduce((a, row, q) => a + row[i] * e[q], 0) - share * zs[i] * es);
    }
    return { B, u, z, e };
  };
  const total = (parts) => {
    const A = zeros(k); const U = new Array(k).fill(0);
    for (const p of parts) for (let i = 0; i < k; i += 1) { U[i] += p.u[i]; for (let j = 0; j < k; j += 1) A[i][j] += p.B[i][j]; }
    return { A, U };
  };
  let settled = false;
  for (let iter = 0; iter < 200 && !settled; iter += 1) {
    const { A, U } = total(sets.map(part));
    const step = times(invertMatrix(A), U);
    beta = beta.map((b, i) => b + step[i]);
    let squares = 0; let pairs = 0; let count = 0;
    for (const set of sets) {
      const { e } = part(set);
      const s = e.reduce((a, b) => a + b, 0); const ss = e.reduce((a, b) => a + b * b, 0);
      squares += ss; pairs += (s * s - ss) / 2; count += (set.length * (set.length - 1)) / 2;
    }
    scale = squares / (n - k);
    const next = Math.min(0.99, Math.max(-0.95 / (biggest - 1), pairs / (scale * (count - k))));
    settled = Math.max(...step.map(Math.abs)) < 1e-9 && Math.abs(next - alpha) < 1e-9;
    alpha = Number.isFinite(next) ? next : 0;
    if (beta.some((b) => !Number.isFinite(b) || (logistic && Math.abs(b) > 40))) break;
  }
  if (!settled) throw new Error('The model that respects the groups of records did not settle. One group of a predictor may have no events: take that predictor out.');
  const parts = sets.map(part);
  const { A } = total(parts);
  const bread = invertMatrix(A);
  // Mancl-DeRouen: each group's residuals are r + D(A - B)⁻¹D'V⁻¹r, so its score is u + B(A - B)⁻¹u.
  const meat = zeros(k);
  for (const p of parts) {
    const rest = invertMatrix(A.map((row, i) => row.map((v, j) => v - p.B[i][j])));
    const add = times(p.B, times(rest, p.u));
    const s = p.u.map((v, i) => v + add[i]);
    for (let i = 0; i < k; i += 1) for (let j = 0; j < k; j += 1) meat[i][j] += s[i] * s[j];
  }
  const covariance = mul(mul(bread, meat), bread);
  const df = G - k; const t95 = tCritical(df);
  const terms = beta.map((coef, i) => {
    const se = Math.sqrt(covariance[i][i]); const t = coef / se;
    const ci = [coef - t95 * se, coef + t95 * se];
    return {
      name: i === 0 ? '(Intercept)' : names[i - 1], coef, se, t, p: tPValue(t, df),
      ...(logistic ? { oddsRatio: Math.exp(coef), ci95: ci.map(Math.exp) } : { ci95: ci }),
    };
  });
  if (terms.some((t) => !Number.isFinite(t.se) || !Number.isFinite(t.p))) throw new Error('The model that respects the groups of records could not be estimated on these data.');
  return {
    test: `${logistic ? 'Logistic' : 'Linear'} regression for clustered records (GEE)`,
    n, clusters: G, clusterSizes: [Math.min(...sets.map((s) => s.length)), biggest], df, terms, covariance, icc: alpha,
  };
}

/** One p value for all the columns of a predictor with several groups (Wald F on the robust covariance). */
export function jointP(model, from, to) {
  if (from === to) return model.terms[from].p;
  const at = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const inverse = invertMatrix(at.map((i) => at.map((j) => model.covariance[i][j])));
  const b = at.map((i) => model.terms[i].coef);
  const wald = b.reduce((a, v, i) => a + v * times(inverse, b)[i], 0);
  return fPValue(wald / at.length, at.length, model.df);
}
