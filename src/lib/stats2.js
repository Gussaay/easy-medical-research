// Round-2 models: Cox regression, Poisson rates, Friedman,
// repeated-measures ANOVA, Cohen kappa, ICC. Pure — tested.
import { chiSquarePValue as chiSquareP, fPValue as fP } from './stats.js';

const Z = 1.959964;

/** Cox proportional hazards (Breslow ties), Newton-Raphson. */
export function coxRegression(times, events, covariates) {
  // covariates: array of predictor arrays
  const p = covariates.length;
  const n = times.length;
  let beta = new Array(p).fill(0);
  const order = times.map((t, i) => i).sort((a, b) => times[b] - times[a]);
  for (let iteration = 0; iteration < 50; iteration += 1) {
    const gradient = new Array(p).fill(0);
    const hessian = Array.from({ length: p }, () => new Array(p).fill(0));
    let riskWeight = 0;
    const riskX = new Array(p).fill(0);
    const riskXX = Array.from({ length: p }, () => new Array(p).fill(0));
    let i = 0;
    while (i < n) {
      const time = times[order[i]];
      let j = i;
      const group = [];
      while (j < n && times[order[j]] === time) { group.push(order[j]); j += 1; }
      for (const idx of group) {
        const eta = covariates.reduce((sum, cov, k) => sum + cov[idx] * beta[k], 0);
        const w = Math.exp(eta);
        riskWeight += w;
        for (let a = 0; a < p; a += 1) {
          riskX[a] += w * covariates[a][idx];
          for (let b = 0; b < p; b += 1) riskXX[a][b] += w * covariates[a][idx] * covariates[b][idx];
        }
      }
      const deaths = group.filter((idx) => events[idx] === 1);
      if (deaths.length && riskWeight > 0) {
        const meanX = riskX.map((v) => v / riskWeight);
        for (const idx of deaths) {
          for (let a = 0; a < p; a += 1) gradient[a] += covariates[a][idx] - meanX[a];
        }
        for (let a = 0; a < p; a += 1) {
          for (let b = 0; b < p; b += 1) {
            hessian[a][b] -= deaths.length
              * (riskXX[a][b] / riskWeight - meanX[a] * meanX[b]);
          }
        }
      }
      i = j;
    }
    const inverse = invert(hessian.map((row) => row.map((v) => -v)));
    if (!inverse) return null;
    const step = inverse.map((row) => row.reduce((sum, v, k) => sum + v * gradient[k], 0));
    beta = beta.map((b, k) => b + step[k]);
    if (Math.max(...step.map(Math.abs)) < 1e-8) {
      return {
        coefficients: beta.map((b, k) => {
          const se = Math.sqrt(Math.max(0, inverse[k][k]));
          return {
            beta: b, se, hazardRatio: Math.exp(b),
            lower: Math.exp(b - Z * se), upper: Math.exp(b + Z * se),
            z: se ? b / se : 0,
          };
        }),
        events: events.reduce((a, b) => a + b, 0),
        n,
      };
    }
  }
  return null;
}

/** Poisson rate comparison (two groups). */
export function poissonRates(events1, personTime1, events2, personTime2) {
  const rate1 = events1 / personTime1;
  const rate2 = events2 / personTime2;
  const irr = rate1 / rate2;
  const se = Math.sqrt(1 / events1 + 1 / events2);
  return {
    rate1, rate2, irr,
    lower: Math.exp(Math.log(irr) - Z * se),
    upper: Math.exp(Math.log(irr) + Z * se),
    z: Math.log(irr) / se,
  };
}

/** Friedman test: rows = subjects, columns = conditions. */
export function friedmanTest(matrix) {
  const n = matrix.length;
  const k = matrix[0].length;
  const rankSums = new Array(k).fill(0);
  for (const row of matrix) {
    const sorted = row.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
    const ranks = new Array(k);
    let i = 0;
    while (i < k) {
      let j = i;
      while (j + 1 < k && sorted[j + 1][0] === sorted[i][0]) j += 1;
      const avg = (i + j) / 2 + 1;
      for (let m = i; m <= j; m += 1) ranks[sorted[m][1]] = avg;
      i = j + 1;
    }
    ranks.forEach((r, idx) => { rankSums[idx] += r; });
  }
  const statistic = (12 / (n * k * (k + 1)))
    * rankSums.reduce((sum, r) => sum + r * r, 0) - 3 * n * (k + 1);
  return { statistic, df: k - 1, p: chiSquareP(statistic, k - 1), rankSums };
}

/** One-way repeated-measures ANOVA. */
export function repeatedMeasuresAnova(matrix) {
  const n = matrix.length;
  const k = matrix[0].length;
  const grand = matrix.flat().reduce((a, b) => a + b, 0) / (n * k);
  const conditionMeans = Array.from({ length: k }, (_, j) =>
    matrix.reduce((sum, row) => sum + row[j], 0) / n);
  const subjectMeans = matrix.map((row) => row.reduce((a, b) => a + b, 0) / k);
  const ssCondition = n * conditionMeans.reduce((sum, m) => sum + (m - grand) ** 2, 0);
  const ssSubject = k * subjectMeans.reduce((sum, m) => sum + (m - grand) ** 2, 0);
  const ssTotal = matrix.flat().reduce((sum, v) => sum + (v - grand) ** 2, 0);
  const ssError = ssTotal - ssCondition - ssSubject;
  const dfCondition = k - 1;
  const dfError = (n - 1) * (k - 1);
  const f = (ssCondition / dfCondition) / (ssError / dfError);
  return { f, dfCondition, dfError, p: fP(f, dfCondition, dfError), conditionMeans };
}

/** Cohen's kappa for two raters' category arrays. */
export function cohenKappa(rater1, rater2) {
  const n = rater1.length;
  const categories = [...new Set([...rater1, ...rater2])];
  const observed = rater1.filter((v, i) => v === rater2[i]).length / n;
  let expected = 0;
  for (const category of categories) {
    const p1 = rater1.filter((v) => v === category).length / n;
    const p2 = rater2.filter((v) => v === category).length / n;
    expected += p1 * p2;
  }
  const kappa = expected === 1 ? 1 : (observed - expected) / (1 - expected);
  const label = kappa < 0 ? 'poor' : kappa < 0.2 ? 'slight' : kappa < 0.4 ? 'fair'
    : kappa < 0.6 ? 'moderate' : kappa < 0.8 ? 'substantial' : 'almost perfect';
  return { kappa, observed, expected, label, n };
}

/** ICC(2,1): two-way random, absolute agreement, single measure. */
export function icc(matrix) {
  const n = matrix.length;
  const k = matrix[0].length;
  const grand = matrix.flat().reduce((a, b) => a + b, 0) / (n * k);
  const rowMeans = matrix.map((row) => row.reduce((a, b) => a + b, 0) / k);
  const colMeans = Array.from({ length: k }, (_, j) =>
    matrix.reduce((sum, row) => sum + row[j], 0) / n);
  const ssRows = k * rowMeans.reduce((sum, m) => sum + (m - grand) ** 2, 0);
  const ssCols = n * colMeans.reduce((sum, m) => sum + (m - grand) ** 2, 0);
  const ssTotal = matrix.flat().reduce((sum, v) => sum + (v - grand) ** 2, 0);
  const ssError = ssTotal - ssRows - ssCols;
  const msRows = ssRows / (n - 1);
  const msCols = ssCols / (k - 1);
  const msError = ssError / ((n - 1) * (k - 1));
  const value = (msRows - msError)
    / (msRows + (k - 1) * msError + (k / n) * (msCols - msError));
  return { icc: value, n, raters: k };
}

function invert(matrix) {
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
