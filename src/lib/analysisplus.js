// One place that runs an analysis the way a careful statistician reports it:
// the right test for the table, the groups with their means, the direction of
// the association in words, the effect of flagged values, and a warning when a
// per-kg measure meets a weight-defined group. Pure functions over a dataset,
// so the Analysis page, "Run all" and the tests all use the same code.
// Built from the Malaz thesis review (Dec 2026): Fisher when expected < 5,
// t-based intervals, Haldane for zero cells, labels and SPSS order, event
// level for logistic models, trajectory checks for repeated weights.
import {
  anova, chiSquare, correlation, cronbachAlpha, describe, diagnosticAccuracy, exactRxC, fisherExact, kaplanMeier, kruskalWallis, logRank,
  linearRegression, logisticRegression, mannWhitney, oddsRiskRatios, rocAuc, tTestIndependent,
  tTestPaired, wilcoxon,
} from './stats.js';
import { geeRegression, jointP } from './gee.js';
import { innerGroup, isIdColumn, nameWords } from './studyroles.js';

const isEmpty = (v) => v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v));
const num = (v) => (isEmpty(v) || typeof v==='object' || (typeof v==='string' && !v.trim()) ? NaN : Number(v));

/** A number written for a reader: no 3.7699999999999996, no -0. */
export function nice(v, digits = 2) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return v === Infinity ? '∞' : String(v ?? '');
  if (v !== 0 && Math.abs(v) < 0.001) return v.toExponential(2);
  const s = Number(v.toFixed(digits)).toString();
  return s === '-0' ? '0' : s;
}
export const pText = (p) => (!Number.isFinite(p) ? 'p not available' : p < 0.001 ? 'p < 0.001' : `p = ${p.toFixed(3)}`);

/** Single public result for history, copy, checks and abstract summaries. Numeric
 * independence-based results remain accessible as explicitly labelled comparators. */
export function primaryInference(result) {
  const c=result?.view?.cluster;
  if(c) {
    const available=Number.isFinite(c.p);
    return {test:available?c.test:'Cluster-aware inference unavailable',p:available?c.p:NaN,
      summary:available?`${c.test}: ${c.effect || pText(c.p)}`:'Cluster-aware inference unavailable; p not available. Do not use independence-based p values.'};
  }
  return {test:result?.test,p:result?.p,summary:`${result?.test || 'Analysis'}${result?.p===undefined?'':`, ${pText(result.p)}`}`};
}

export const fieldOf = (dataset, name) => dataset.fields.find((f) => f.name === name) || { name, label: name, type: 'number', options: [] };
export const labelOf = (dataset, name) => fieldOf(dataset, name).label || name;
const lower1 = (s) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const upper1 = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);

/**
 * The levels of a categorical variable in the order SPSS (or the form) gives
 * them, not by how often they occur; values with no label come last and are
 * named as such.
 */
export function levelsOf(dataset, name) {
  const field = fieldOf(dataset, name);
  const present = [...new Set(dataset.records.map((r) => r.values[name]).filter((v) => !isEmpty(v)).map(String))];
  const options = (field.options || []).map(String);
  const known = options.filter((o) => present.includes(o));
  const extra = present.filter((v) => !options.includes(v)).sort((a, b) => (Number(a) - Number(b)) || a.localeCompare(b));
  return { levels: [...known, ...extra], unlabelled: options.length ? extra : [] };
}

/** Counts of one categorical variable against another, with row and column totals. */
export function crossTab(dataset, rowName, colName) {
  const { levels: allRows, unlabelled: ru } = levelsOf(dataset, rowName);
  const { levels: allCols, unlabelled: cu } = levelsOf(dataset, colName);
  const full = allRows.map(r=>allCols.map(c=>dataset.records.filter(rec=>String(rec.values[rowName])===r && String(rec.values[colName])===c).length));
  // A level observed only when the other variable is missing has no complete
  // pairs. Remove empty margins, otherwise chi-square divides by zero.
  const keepRows=allRows.map((_,i)=>i).filter(i=>full[i].some(v=>v>0));
  const keepCols=allCols.map((_,j)=>j).filter(j=>full.some(r=>r[j]>0));
  const rows=keepRows.map(i=>allRows[i]), cols=keepCols.map(j=>allCols[j]);
  const table=keepRows.map(i=>keepCols.map(j=>full[i][j]));
  const rowTotals=table.map(r=>r.reduce((a,b)=>a+b,0));
  const colTotals=cols.map((_,j)=>table.reduce((a,r)=>a+r[j],0));
  const total=rowTotals.reduce((a,b)=>a+b,0);
  return {rows,cols,table,rowTotals,colTotals,total,unlabelled:{rows:ru,cols:cu}};
}

/** The groups of a numeric variable split by a categorical one, in SPSS order. */
export function groupsOf(dataset, numericName, groupName) {
  const { levels } = levelsOf(dataset, groupName);
  return levels.map((level) => [level, dataset.records
    .filter((r) => String(r.values[groupName]) === level && Number.isFinite(num(r.values[numericName])))
    .map((r) => num(r.values[numericName]))]).filter(([, v]) => v.length);
}

const summaryOf = (label, values) => {
  const d = describe(values);
  return { label, n: d.n, mean: d.mean, sd: d.sd, median: d.median, q1: d.q1, q3: d.q3, normal: d.normality.normal, normalityP: d.normality.p };
};

/** Shared exploratory test-selection rule; prespecify the primary method based on design. */
export function comparisonPlan(dataset, numericName, groupName) {
  const g = groupsOf(dataset, numericName, groupName);
  const summaries = g.map(([k, v]) => summaryOf(k, v));
  return { g, summaries, normal: summaries.every((s) => s.n < 3 || s.normal) };
}

/* ---------- checks on the data ---------- */

const MONTH = /(jan\w*|feb\w*|mar\w*|apr\w*|may|jun\w*|jul\w*|aug\w*|sep\w*|oct\w*|nov\w*|dec\w*|baseline|followup|follow_up|visit|week|wk|day|month|time|t(?=\d)|v(?=\d))/g;
export const stemOf = (name) => String(name).toLowerCase().replace(MONTH, '').replace(/\d+/g, '').replace(/_+/g, '_').replace(/^_|_$/g, '');

/** Numeric variables measured again at later visits (weight 15 Jan, 29 Jan, 15 Feb), in file order. */
export function repeatedFamilies(fields) {
  const numeric = fields.filter((f) => f.type === 'number' || f.type === 'scale');
  const byStem = new Map();
  for (const f of numeric) {
    if (!/\d/.test(f.name) && !MONTH.test(f.name.toLowerCase())) { MONTH.lastIndex = 0; continue; }
    MONTH.lastIndex = 0;
    const stem = stemOf(f.name);
    if (!stem || stem.length < 2) continue;
    if (!byStem.has(stem)) byStem.set(stem, []);
    byStem.get(stem).push(f);
  }
  return [...byStem.values()].filter((family) => family.length >= 3);
}

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/**
 * Values that jump away and straight back across visits (2.60 → 5.86 → 3.19 kg):
 * the middle value is almost certainly a typing error. Each change is compared
 * with how much everyone else changed over the same interval.
 */
export function trajectoryIssues(fields, records) {
  const issues = [];
  for (const family of repeatedFamilies(fields)) {
    for (let k = 1; k < family.length - 1; k += 1) {
      const [f0, f1, f2] = [family[k - 1], family[k], family[k + 1]];
      const steps = records.map((r) => [num(r.values[f0.name]), num(r.values[f1.name]), num(r.values[f2.name])]);
      const d1 = steps.map(([a, b]) => b - a).filter(Number.isFinite);
      const d2 = steps.map(([, b, c]) => c - b).filter(Number.isFinite);
      if (d1.length < 8) continue;
      const scale = (ds) => { const m = median(ds); const mad = median(ds.map((v) => Math.abs(v - m))) * 1.4826; return [m, mad || 1e-9]; };
      const [m1, s1] = scale(d1); const [m2, s2] = scale(d2);
      records.forEach((r, i) => {
        const [a, b, c] = steps[i];
        if (![a, b, c].every(Number.isFinite)) return;
        const z1 = (b - a - m1) / s1; const z2 = (c - b - m2) / s2;
        if (Math.sign(z1) !== Math.sign(z2) && Math.abs(z1) > 5 && Math.abs(z2) > 5) {
          issues.push({
            severity: 'high', field: f1.name, record: i + 1,
            values: [a, b, c],
            message: `Record ${i + 1}: ${f1.label} = ${nice(b)} jumps from ${nice(a)} (${f0.label}) and back to ${nice(c)} (${f2.label}). Other records changed by about ${nice(m1)} and ${nice(m2)} over the same visits. Check this value against the source sheet.`,
          });
        }
      });
    }
  }
  return issues;
}

/** Labelled categorical variables that hold a code with no label (agegroup code 5). */
export function unlabelledCodes(dataset) {
  const out = [];
  for (const f of dataset.fields) {
    if (!['choice', 'yesno'].includes(f.type) || !f.valueLabels?.length) continue;
    const { unlabelled } = levelsOf(dataset, f.name);
    for (const code of unlabelled) {
      const n = dataset.records.filter((r) => String(r.values[f.name]) === code).length;
      out.push({ severity: 'medium', field: f.name, message: `${upper1(f.label)}: ${n} record${n === 1 ? '' : 's'} hold the code ${code}, which has no label in the SPSS file. Add the label or correct the code before reporting this variable.` });
    }
  }
  return out;
}

/** Records with a value beyond 1.5×IQR, or a trajectory jump, in any of the named numeric variables. */
export function flaggedRecords(dataset, names) {
  const flagged = new Set();
  for (const name of names) {
    const field = fieldOf(dataset, name);
    if (field.type !== 'number' && field.type !== 'scale') continue;
    const vals = dataset.records.map((r) => num(r.values[name]));
    const present = vals.filter(Number.isFinite);
    if (present.length < 8) continue;
    const d = describe(present);
    vals.forEach((v, i) => { if (Number.isFinite(v) && (v < d.q1 - 1.5 * d.iqr || v > d.q3 + 1.5 * d.iqr)) flagged.add(i); });
  }
  for (const issue of trajectoryIssues(dataset.fields, dataset.records)) {
    if (names.includes(issue.field)) flagged.add(issue.record - 1);
  }
  return [...flagged].sort((a, b) => a - b);
}

const PER_KG = /(\/\s*kg|per\s*kg|ml\s*\/\s*kg|mg\s*\/\s*kg|kcal\s*\/\s*kg|\bkg\s*-?1\b|لكل\s*كيلو|\/\s*كجم)/i;
const WEIGHT = /(^|[^a-z])(weight|wt|body\s*mass|وزن)/i;

/** A variable measured per kg of body weight, from its label (or name). */
export const isPerKg = (field) => PER_KG.test(`${field.label || ''} ${field.name || ''} ${(field.options || []).join(' ')}`);
/** The first body-weight variable in the file, used to adjust per-kg comparisons. */
export function weightField(dataset) {
  return dataset.fields.find((f) => (f.type === 'number' || f.type === 'scale') && WEIGHT.test(`${f.label} ${f.name}`) && !isPerKg(f)) || null;
}

/* ---------- the run itself ---------- */

const groupWord = (dataset, name, level) => `${lower1(level)}`;

function compareDirection(dataset, spec, groups, out) {
  const label = lower1(labelOf(dataset, spec.varA));
  if (groups.length !== 2) {
    const ranked = [...groups].sort((a, b) => b.mean - a.mean);
    return out.p < 0.05
      ? `${label} differed between the groups: highest in ${ranked[0].label} (mean ${nice(ranked[0].mean)}) and lowest in ${ranked[ranked.length - 1].label} (mean ${nice(ranked[ranked.length - 1].mean)}).`
      : `No clear difference in ${label} between the groups (${pText(out.p)}).`;
  }
  const [g1, g2] = groups;
  const useMedian = out.medians !== undefined;
  const v1 = useMedian ? g1.median : g1.mean; const v2 = useMedian ? g2.median : g2.mean;
  const hi = v1 >= v2 ? g1 : g2; const lo = hi === g1 ? g2 : g1;
  const what = useMedian ? 'median' : 'mean';
  const measure = new RegExp(`^${what}\\b`, 'i').test(label) ? label : `${what} ${label}`;
  if (out.p >= 0.05) return `No clear difference in ${label} between "${g1.label}" and "${g2.label}" (${what} ${nice(v1)} vs ${nice(v2)}, ${pText(out.p)}).`;
  return `The "${hi.label}" group had a higher ${measure} than the "${lo.label}" group (${nice(useMedian ? hi.median : hi.mean)} vs ${nice(useMedian ? lo.median : lo.mean)}, ${pText(out.p)}).`;
}

/**
 * Runs one analysis. spec: { test, varA, varB, predictors, diag, event }.
 * Returns the test result with `view`: { table, groups, direction, notes, sensitivity, adjusted }.
 */
export function runAnalysis(dataset, spec, options = {}) {
  const { test, varA, varB } = spec;
  const predictors = [...(spec.predictors || [])];
  const records = options.records || dataset.records;
  const ds = records === dataset.records ? dataset : { ...dataset, records };
  const column = (name) => records.map((r) => r.values[name]);
  const view = { notes: [] };
  let out = null;

  if (test === 'compare') {
    if (!varA || !varB) throw new Error('Pick a numeric outcome and a grouping variable.');
    const { g, summaries, normal } = comparisonPlan(ds, varA, varB);
    if (g.length < 2) throw new Error('Pick a numeric outcome and a grouping variable with at least two groups.');
    const values = g.map(([, v]) => v);
    out = g.length === 2
      ? (normal ? tTestIndependent(values[0], values[1]) : mannWhitney(values[0], values[1]))
      : (normal ? anova(values) : kruskalWallis(values));
    view.groups = summaries;
    view.normality = `Shapiro–Wilk in each group: ${summaries.map((s) => `${s.label} ${pText(s.normalityP)}`).join(', ')}. ${normal ? 'No eligible group flagged non-normality, so a parametric test is used for this exploratory comparison; this does not establish normality.' : 'At least one group departs from normal, so a rank-based test is used.'}`;
    if (g.length === 2 && normal) view.notes.push(`The mean difference is ${summaries[0].label} minus ${summaries[1].label}. Welch’s test need not agree with ordinary equal-variance ANOVA (F equals t squared for the corresponding equal-variance test).`);
    view.direction = compareDirection(ds, spec, summaries, out);
  } else if (test === 'paired') {
    const a = column(varA); const b = column(varB);
    const diffs = a.map((v, i) => num(v) - num(b[i])).filter(Number.isFinite);
    if (diffs.length < 2) throw new Error('At least two complete numeric pairs are needed.');
    const normal = describe(diffs).normality.normal;
    out = normal ? tTestPaired(a, b) : wilcoxon(a, b);
    const pairs = a.map((v,i)=>[num(v),num(b[i])]).filter(pair=>pair.every(Number.isFinite));
    const aa=pairs.map(p=>p[0]); const bb=pairs.map(p=>p[1]);
    const da=describe(aa); const db=describe(bb);
    view.groups=[summaryOf(labelOf(ds,varA),aa),summaryOf(labelOf(ds,varB),bb)];
    const up = db.mean > da.mean;
    view.direction = out.p < 0.05
      ? `${labelOf(ds, varB)} was ${up ? 'higher' : 'lower'} than ${lower1(labelOf(ds, varA))} (mean ${nice(db.mean)} vs ${nice(da.mean)}, ${pText(out.p)}).`
      : `No clear change from ${lower1(labelOf(ds, varA))} to ${lower1(labelOf(ds, varB))} (${pText(out.p)}).`;
    if (out.meanDifference !== undefined) view.notes.push(`The mean difference is ${lower1(labelOf(ds, varA))} minus ${lower1(labelOf(ds, varB))}.`);
  } else if (test === 'categorical') {
    if (!varA || !varB) throw new Error('Pick two categorical variables.');
    const ct = crossTab(ds, varA, varB);
    if (ct.rows.length < 2 || ct.cols.length < 2) throw new Error('Each variable needs at least two groups.');
    const chi = chiSquare(ct.table);
    view.table = { ...ct, rowLabel: labelOf(ds, varA), colLabel: labelOf(ds, varB) };
    for (const u of [...ct.unlabelled.rows.map((c) => [varA, c]), ...ct.unlabelled.cols.map((c) => [varB, c])]) {
      view.notes.push(`${labelOf(ds, u[0])} has records coded ${u[1]}, a code with no label in the file.`);
    }
    if (ct.rows.length === 2 && ct.cols.length === 2) {
      // Reference: the first level (lowest SPSS code); event: the second.
      const t = [[ct.table[1][1], ct.table[1][0]], [ct.table[0][1], ct.table[0][0]]];
      const fisher = fisherExact(t);
      const ratios = oddsRiskRatios(t);
      const useFisher = chi.minExpected < 5;
      out = {
        ...chi,
        test: useFisher ? "Fisher's exact test" : 'Chi-square test of independence',
        p: useFisher ? fisher.p : chi.p,
        chiSquareP: chi.p, fisherP: fisher.p,
        statistic: useFisher ? undefined : chi.statistic, df: useFisher ? undefined : chi.df,
        oddsRatio: ratios.oddsRatio, ci95: ratios.orCi95,
        warning: useFisher ? `${chi.expectedBelow5} of 4 expected counts are below 5, so Fisher's exact test is reported (chi-square would give ${pText(chi.p)}).` : '',
      };
      const event = ct.cols[1]; const exposed = ct.rows[1]; const ref = ct.rows[0];
      const pctExp = (ct.table[1][1] / ct.rowTotals[1]) * 100; const pctRef = (ct.table[0][1] / ct.rowTotals[0]) * 100;
      view.effect = {
        event, exposed, reference: ref, haldane: ratios.haldane,
        oddsRatio: ratios.oddsRatio, orCi95: ratios.orCi95,
        riskRatio: ratios.riskRatio, rrCi95: ratios.rrCi95, riskDifference: ratios.riskDifference, nnt: ratios.nnt,
      };
      view.notes.push(`Odds ratio: odds of "${event}" in ${exposed} compared with ${ref} (reference).${ratios.haldane ? ' A cell is zero, so 0.5 was added to every cell (Haldane–Anscombe correction) for the ratios and their intervals.' : ''}`);
      const rd = ratios.riskDifference;
      const p1 = pctExp / 100; const p0 = pctRef / 100;
      const rdSE = Math.sqrt(p1*(1-p1)/ct.rowTotals[1] + p0*(1-p0)/ct.rowTotals[0]);
      const rdCI = [rd-1.96*rdSE, rd+1.96*rdSE];
      view.effect = { ...view.effect, rdCi95:rdCI, nnt:null };
      view.notes.push(`Observed proportions: ${ct.table[1][1]}/${ct.rowTotals[1]} (${nice(pctExp,1)}%) in "${exposed}" versus ${ct.table[0][1]}/${ct.rowTotals[0]} (${nice(pctRef,1)}%) in "${ref}". ${dataset.records.length-ct.total} records have missing values in the selected variables and are excluded from this table.`);
      view.notes.push(`Risk (or prevalence) difference ${nice(100*rd,1)} percentage points (approximate Wald 95% CI ${nice(100*rdCI[0],1)} to ${nice(100*rdCI[1],1)}), ratio ${nice(ratios.riskRatio)} (95% CI ${nice(ratios.rrCi95[0])} to ${nice(ratios.rrCi95[1])}). Estimates and intervals are reported regardless of statistical significance. For case-control sampling, risk/prevalence estimates can be invalid; interpret measures according to design. The association is not a treatment effect; NNT/NNH requires a causal effect estimate and specified follow-up.`);
      // Groups named by their variable too, so "yes" and "no" read clearly.
      const grp = (level) => `the "${level}" group of ${lower1(labelOf(ds, varA))}`;
      view.direction = out.p < 0.05
        ? `${upper1(`"${event}"`)} was ${pctExp > pctRef ? 'more' : 'less'} common in ${grp(exposed)} (${nice(pctExp, 1)}%) than in ${grp(ref)} (${nice(pctRef, 1)}%), ${pText(out.p)}.`
        : `No clear association: "${event}" was seen in ${nice(pctExp, 1)}% of ${grp(exposed)} and ${nice(pctRef, 1)}% of ${grp(ref)} (${pText(out.p)}).`;
    } else {
      out = { ...chi };
      if (chi.minExpected < 5) {
        const exact = exactRxC(ct.table);
        out = { ...out, exact, test: exact.test, p: exact.p, chiSquareP: chi.p, statistic: undefined, df: undefined, warning: `${chi.expectedBelow5} of ${ct.rows.length * ct.cols.length} expected counts are below 5, so the Monte Carlo estimate of the exact p value (Fisher–Freeman–Halton, 10,000 random tables, fixed seed) is reported; chi-square alone would give ${pText(chi.p)}.` };
      }
      view.direction = out.p < 0.05
        ? `${labelOf(ds, varB)} was distributed differently across ${lower1(labelOf(ds, varA))} (${pText(out.p)}); see the column percentages.`
        : `No clear association between ${lower1(labelOf(ds, varA))} and ${lower1(labelOf(ds, varB))} (${pText(out.p)}).`;
    }
  } else if (test === 'correlation') {
    const x = column(varA); const y = column(varB);
    const pairs = x.map((v,i)=>[num(v),num(y[i])]).filter(pair=>pair.every(Number.isFinite));
    if (pairs.length < 3) throw new Error('At least three complete numeric pairs are needed.');
    const normal = describe(pairs.map(p=>p[0])).normality.normal && describe(pairs.map(p=>p[1])).normality.normal;
    out = correlation(x, y, normal ? 'pearson' : 'spearman');
    const strength = Math.abs(out.r) >= 0.7 ? 'strong' : Math.abs(out.r) >= 0.4 ? 'moderate' : 'weak';
    view.direction = out.p < 0.05
      ? `A ${strength} ${out.r > 0 ? 'positive' : 'negative'} correlation: as ${lower1(labelOf(ds, varA))} rises, ${lower1(labelOf(ds, varB))} tends to ${out.r > 0 ? 'rise' : 'fall'} (r = ${nice(out.r)}, ${pText(out.p)}).`
      : `No clear correlation between ${lower1(labelOf(ds, varA))} and ${lower1(labelOf(ds, varB))} (r = ${nice(out.r)}, ${pText(out.p)}).`;
  } else if (test === 'linear' || test === 'logistic') {
    if (!predictors.length) throw new Error('Tick at least one predictor.');
    const { X, names } = designOf(ds, predictors);
    // Records that come in groups (patients of one centre) get the model that knows the groups.
    const groups = spec.cluster ? column(spec.cluster) : null;
    if (test === 'linear') {
      out = groups ? geeRegression(column(varA).map(num), X, names, groups) : linearRegression(column(varA), X, names);
    } else {
      const { levels } = levelsOf(ds, varA);
      if (levels.length !== 2) throw new Error('Logistic outcome must have exactly two levels.');
      const event = spec.event && levels.includes(spec.event) ? spec.event : levels[1];
      const other = levels.find((l) => l !== event);
      const y = column(varA).map((v) => (String(v) === event ? 1 : String(v) === other ? 0 : NaN));
      out = groups ? geeRegression(y, X, names, groups, { logistic: true }) : logisticRegression(y, X, names);
      out = { ...out, event, reference: other };
      view.notes.push(`Outcome modelled: ${labelOf(ds, varA)} = "${event}" (vs "${other}"). Odds ratios above 1 mean higher odds of "${event}".`);
      view.notes.push(`Complete-case model: ${out.n} of ${records.length} records analysed. Missing outcomes or predictors are not recoded as non-events. Distinguish competing events, record unresolved outcomes and assess selection and sensitivity.`);
      const events = y.filter((v) => v === 1).length; const nonEvents = y.filter((v) => v === 0).length;
      const epv = Math.min(events, nonEvents) / names.length;
      if (epv < 10) view.notes.push(`Only ${nice(epv, 1)} events in the smaller outcome group per model parameter (rough diagnostic): instability or separation may be a concern. This is not a universal minimum. Review the targeted precision, number of parameters, sparse levels and model assumptions.`);
      const terms = out.terms.filter((t) => t.name !== '(Intercept)');
      view.direction = terms.map(t => `${t.name}: adjusted odds ratio for "${event}" ${nice(t.oddsRatio)}, 95% CI ${nice(t.ci95[0])} to ${nice(t.ci95[1])}. ${t.ci95[0] <= 1 && t.ci95[1] >= 1 ? 'Interval includes 1. ' : ''}`).join(' ') + 'These are associations, not necessarily causal effects.';
    }
    if (test === 'linear') {
      const sig = out.terms.filter((t) => t.name !== '(Intercept)' && t.p < 0.05);
      view.direction = sig.length
        ? sig.map((t) => (isLevel(t.name) ? `${upper1(labelOf(ds, varA))} was ${nice(Math.abs(t.coef))} ${t.coef > 0 ? 'higher' : 'lower'} in ${t.name}, other predictors held equal.` : `Each one-unit increase in ${t.name} goes with a ${t.coef > 0 ? 'rise' : 'fall'} of ${nice(Math.abs(t.coef))} in ${lower1(labelOf(ds, varA))}, other predictors held equal.`)).join(' ')
        : `None of the predictors is clearly linked to ${lower1(labelOf(ds, varA))}.`;
    }
    if (groups) view.notes.push(clusterNote(ds, spec.cluster, out));
  } else if (test === 'alpha') {
    if(predictors.length < 2) throw new Error('Tick at least two scale items.');
    out = cronbachAlpha(predictors.map(column));
    view.notes.push(`Complete-case item analysis: ${out.n} of ${records.length} records.`);
  } else if (test === 'roc') {
    const {levels}=levelsOf(ds,varA);
    if(levels.length!==2) throw new Error('Outcome must have exactly two levels.');
    const event=spec.event && levels.includes(spec.event) ? spec.event : levels[1];
    const reference=levels.find(l=>l!==event);
    const y=column(varA).map(v=>String(v)===event?1:String(v)===reference?0:NaN);
    out={test:'ROC analysis',...rocAuc(y,column(varB)),event,reference};
    if(!out.nPos || !out.nNeg) throw new Error('Both classes need complete outcome/score pairs.');
    view.notes.push(`Positive class: ${event}; higher scores predict this event. ${out.nPos+out.nNeg} of ${records.length} complete pairs.`);
  } else if (test === 'diagnostic') {
    const counts=['tp','fp','fn','tn'].map(k=>spec.diag?.[k]);
    if(counts.some(v=>v==null || v==='' || !Number.isInteger(Number(v)) || Number(v)<0) || !counts.some(v=>Number(v)>0)) throw new Error('Enter four non-negative integer counts, with at least one observation.');
    out={test:'Diagnostic accuracy',...diagnosticAccuracy(...counts.map(Number))};
    view.notes.push('A measure is undefined when its denominator is zero.');
  } else if (test === 'survival') {
    const t=column(varA); const e=column(varB);
    const complete=t.map((v,i)=>[num(v),num(e[i]),i]).filter(([time,event])=>Number.isFinite(time)&&time>=0&&[0,1].includes(event));
    if(!complete.length) throw new Error('No valid time/event pairs; use non-negative time and event 0/1.');
    if(predictors.length>1) throw new Error('Pick only one grouping variable for a two-group log-rank test.');
    if(predictors.length) {
      const g=column(predictors[0]); const groups=new Map();
      for(const [time,event,i] of complete) { if(isEmpty(g[i])) continue;const key=String(g[i]);if(!groups.has(key))groups.set(key,{times:[],events:[]});groups.get(key).times.push(time);groups.get(key).events.push(event); }
      if(groups.size!==2) throw new Error('Log-rank currently requires exactly two groups with complete records.');
      const [a,b]=groups.values();
      out={...logRank(a.times,a.events,b.times,b.events),n:a.times.length+b.times.length};
      view.notes.push(`Groups: ${[...groups.keys()].join(' vs ')}. Event 1; censor 0.`);
    } else out={test:'Kaplan–Meier',...kaplanMeier(complete.map(r=>r[0]),complete.map(r=>r[1]))};
    view.notes.push(`${out.n} of ${records.length} complete valid records analysed. Censoring must be appropriate to the research question.`);
  } else {
    throw new Error('This test runs on the Analysis page.');
  }
  // A comparison of two variables whose records come in groups: the p value that respects them goes first.
  if (spec.cluster && !options.inner && ['compare', 'categorical','correlation'].includes(test)) {
    const outcome = spec.outcome === varA || (['compare','correlation'].includes(test) && spec.outcome !== varB) ? varA : varB;
    const field = outcome === varA ? varB : varA;
    const c = clusterTest(ds, field, outcome, spec.cluster);
    view.cluster = c;
    view.simple = view.direction; view.direction = Number.isFinite(c.p) ? c.direction : 'Cluster-aware inference unavailable; do not report the independence-based p value as the result.';
    view.notes.unshift(c.p === undefined ? c.note : `${c.note} The ${out.test} below (${pText(out.p)}) treats every record as separate, so do not report it as the result.`);
  }

  // A per-kg measure compared across groups that differ in weight: show the weight-adjusted model.
  if (!options.inner) {
    const adj = spec.cluster ? null : weightCheck(ds, spec, out);
    if (adj) view.adjusted = adj;
    // Flagged values: run again without them, keeping the data as they are.
    const involved = [varA, varB, ...predictors].filter(Boolean);
    const flagged = flaggedRecords(ds, involved);
    // Only where the test has one overall p value to compare.
    if (!spec.cluster && flagged.length && flagged.length < records.length / 4 && Number.isFinite(out.p) && ['compare', 'paired', 'categorical', 'correlation'].includes(test)) {
      try {
        const kept = records.filter((_, i) => !flagged.includes(i));
        const again = runAnalysis(dataset, spec, { records: kept, inner: true });
        view.sensitivity = {
          removed: flagged.map((i) => i + 1),
          p: again.p, direction: again.view.direction,
          same: (again.p < 0.05) === (out.p < 0.05),
        };
      } catch { /* not enough data without them */ }
    }
  }
  return { ...out, view, _spec: { ...spec, predictors } };
}

// A predictor that is one level of a category ("Sex: Male (vs Female)"), not a number.
const isLevel = (name) => / \(vs .*\)$/.test(name);

/** What the groups are, for a sentence: "facility_id" with 36 groups is "36 facilities". */
/** One sentence when a smaller group sits inside the one the test uses: it is covered, and the reader is told. */
export function innerNote(dataset, cluster) {
  const f = innerGroup(dataset, cluster);
  if (!f) return '';
  const bare = (n) => placesOf(dataset, n, 2).replace(/^2 /, '');
  return `Each of the ${bare(f.name)} belongs to only one of the ${bare(cluster)}, so grouping by the ${bare(cluster)} also covers records of the same one of the ${bare(f.name)}: the robust standard errors hold for any likeness inside the outer group.`;
}
export function placesOf(dataset, cluster, n) {
  const bare = labelOf(dataset, cluster).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase().replace(/\b(?:id|identifier|code|serial|number|no\.?|name)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (!bare) return `${n} groups`;
  return `${n} ${/[^aeiou]y$/.test(bare) ? bare.replace(/y$/, 'ies') : /s$/.test(bare) ? bare : `${bare}s`}`;
}
const clusterNote = (dataset, cluster, out) => `The ${out.n} records come from ${placesOf(dataset, cluster, out.clusters)}, ${out.clusterSizes[0]} to ${out.clusterSizes[1]} records each, and records of the same one are alike (correlation ${nice(out.icc)}). The model takes this into account: GEE with an exchangeable correlation, and robust standard errors corrected for a small number of groups.${out.clusters < 10 ? ' With fewer than 10 groups even this result is uncertain.' : ''} GEE estimates population-averaged associations. A multilevel model generally estimates conditional, cluster-specific effects (especially for logistic regression), so its coefficients need not coincide.${innerNote(dataset, cluster) ? ` ${innerNote(dataset, cluster)}` : ''} Name in your methods the one you used.`;
const said = (x) => lower1(String(x).replace(/_/g, ' '));

/**
 * One variable against the outcome when the records come in groups: { p, n, clusters, effect, direction,
 * note }, or { note } alone when the model cannot be made for these data.
 */
export function clusterTest(dataset, field, outcome, cluster) {
  const f = fieldOf(dataset, field); const o = fieldOf(dataset, outcome);
  const isNum = (x) => ['number', 'scale'].includes(x.type);
  const cannot = (why) => ({ note: `The records come in groups (${said(labelOf(dataset, cluster))}), and ${why}. The independence-based p value does not account for within-cluster dependence and must not be reported as primary.` });
  const levels = isNum(o) ? [] : levelsOf(dataset, outcome).levels;
  if (!isNum(o) && levels.length !== 2) return cannot('an outcome with more than two levels has no such model here');
  const y = dataset.records.map((r) => (isNum(o) ? num(r.values[outcome]) : isEmpty(r.values[outcome]) ? NaN : Number(String(r.values[outcome]) === levels[1])));
  const { X, names } = designOf(dataset, [field]);
  let m;
  try { m = geeRegression(y, X, names, dataset.records.map((r) => r.values[cluster]), { logistic: !isNum(o) }); } catch { return cannot('the model for them could not be made on these numbers'); }
  let p;
  try { p=jointP(m,1,m.terms.length-1); } catch {return cannot('the joint model test was not estimable');}
  if(!Number.isFinite(p)) return cannot('the joint model test was not estimable');
  const t = m.terms[1];
  const single = m.terms.length === 2;
  const [name, value] = isNum(o) ? ['mean difference', t.coef] : ['odds ratio', t.oddsRatio];
  const effect = single ? `${name} ${nice(value)}, 95% CI ${nice(t.ci95[0])} to ${nice(t.ci95[1])}, ${pText(p)}` : pText(p);
  const label = said(f.label || field); const of = said(o.label || outcome);
  const after = `after allowing for the ${placesOf(dataset, cluster, m.clusters)} the records come from`;
  let seen;
  if (isNum(f)) seen = isNum(o) ? `${upper1(of)} against ${label}.` : `${upper1(of)} ("${levels[1]}") against ${label}.`;
  else {
    const parts = levelsOf(dataset, field).levels.map((l) => {
      const ys = y.filter((v, i) => Number.isFinite(v) && String(dataset.records[i].values[field]) === l);
      const mean = ys.reduce((a, b) => a + b, 0) / ys.length;
      return isNum(o) ? `${nice(mean)} in the "${l}" group` : `${nice(mean * 100, 1)}% of the "${l}" group`;
    });
    const all = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0];
    seen = `${isNum(o) ? `The mean ${of} was ${all}` : `${upper1(of)} was "${levels[1]}" in ${all}`} of ${label}.`;
  }
  const what = isNum(f) ? 'association' : 'difference';
  const direction = p < 0.05
    ? `${seen} The ${what} is statistically significant ${after} (${effect}).`
    : `${seen} There is no clear ${what} ${after} (${effect}).`;
  return { p, n: m.n, clusters: m.clusters, icc: m.icc, model: m, effect, direction, note: clusterNote(dataset, cluster, m), test: `${isNum(o) ? 'Linear' : 'Logistic'} GEE` };
}

/** Predictor columns, with categorical ones as 0/1 columns against their first level. */
export function designOf(dataset, predictors) {
  const X = []; const names = [];
  for (const name of predictors) {
    const field = fieldOf(dataset, name);
    if (field.type === 'number' || field.type === 'scale') {
      X.push(dataset.records.map((r) => num(r.values[name])));
      names.push(field.label || name);
    } else {
      const { levels } = levelsOf(dataset, name);
      for (const level of levels.slice(1)) {
        X.push(dataset.records.map((r) => (isEmpty(r.values[name]) ? NaN : String(r.values[name]) === level ? 1 : 0)));
        names.push(`${field.label || name}: ${level} (vs ${levels[0]})`);
      }
    }
  }
  return { X, names };
}

function weightCheck(dataset, spec, out) {
  const w = weightField(dataset);
  if (!w || !Number.isFinite(out?.p)) return null;
  const a = fieldOf(dataset, spec.varA); const b = spec.varB ? fieldOf(dataset, spec.varB) : null;
  if ([spec.varA, spec.varB].includes(w.name)) return null;
  // Per kg by its label or options, or a numeric measure that falls as weight rises
  // (r ≤ −0.4), the mark of a value divided by body weight.
  const weights = dataset.records.map((r) => num(r.values[w.name]));
  const tied = (f) => {
    if (!f || !['number', 'scale'].includes(f.type) || stemOf(f.name) === stemOf(w.name) || WEIGHT.test(`${f.label} ${f.name}`)) return false;
    try { return correlation(weights, dataset.records.map((r) => num(r.values[f.name]))).r <= -0.4; } catch { return false; }
  };
  const perKg = [a, b].find((f) => f && isPerKg(f)) || [a, b].find((f) => tied(f));
  if (!perKg) return null;
  const other = perKg === a ? b : a;
  if (!other) return null;
  const otherIsGroup = !['number', 'scale'].includes(other.type);
  // Only when the groups really differ in weight.
  if (otherIsGroup) {
    const wg = groupsOf(dataset, w.name, other.name).map(([, v]) => v);
    if (wg.length < 2 || anova(wg).p >= 0.05) return null;
  }
  const perKgIsNumber = ['number', 'scale'].includes(perKg.type);
  let model; let term;
  try {
    if (perKgIsNumber && otherIsGroup) {
      const { levels } = levelsOf(dataset, other.name);
      if (levels.length !== 2) return null;
      const { X, names } = designOf(dataset, [other.name, w.name]);
      model = linearRegression(dataset.records.map((r) => num(r.values[perKg.name])), X, names);
      term = model.terms[1];
      const unadjusted = out.meanDifference !== undefined ? -out.meanDifference : null;
      const r = correlation(weights, dataset.records.map((rec) => num(rec.values[perKg.name]))).r;
      return {
        weight: w.label, kind: 'linear', term,
        message: `${upper1(perKg.label)} ${isPerKg(perKg) ? 'is measured per kg of body weight' : `is tied to ${lower1(w.label)} (r = ${nice(r)})`}, and the "${lower1(other.label)}" groups differ in weight, so part of the difference may come from weight alone. Adjusted for ${lower1(w.label)}, the difference between "${levels[1]}" and "${levels[0]}" is ${nice(term.coef)} (95% CI ${nice(term.ci95[0])} to ${nice(term.ci95[1])}, ${pText(term.p)})${unadjusted !== null ? `, compared with ${nice(unadjusted)} before adjustment` : ''}.${(term.p < 0.05) === (out.p < 0.05) ? ' The conclusion holds after adjustment.' : ' The conclusion changes after adjustment: report the adjusted result as well.'}`,
      };
    }
    if (!perKgIsNumber && otherIsGroup) {
      const { levels } = levelsOf(dataset, perKg.name);
      if (levels.length !== 2) return null;
      const y = dataset.records.map((r) => (String(r.values[perKg.name]) === levels[1] ? 1 : String(r.values[perKg.name]) === levels[0] ? 0 : NaN));
      const { X, names } = designOf(dataset, [other.name, w.name]);
      model = logisticRegression(y, X, names);
      term = model.terms[1];
      if (!Number.isFinite(term.ci95[1]) || term.oddsRatio > 1e4 || term.oddsRatio < 1e-4) {
        return { weight: w.label, kind: 'logistic', term: null, message: `${upper1(perKg.label)} is a per-kg measure, and the "${lower1(other.label)}" groups differ in weight. A weight-adjusted model cannot be estimated here because one of the groups is too small; interpret this association with care.` };
      }
      return {
        weight: w.label, kind: 'logistic', term,
        message: `${upper1(perKg.label)} is a per-kg measure, and the "${lower1(other.label)}" groups differ in weight, so lighter participants pass a per-kg cut-off more easily. Adjusted for ${lower1(w.label)}, the odds ratio for "${levels[1]}" is ${nice(term.oddsRatio)} (95% CI ${nice(term.ci95[0])} to ${nice(term.ci95[1])}, ${pText(term.p)}), compared with ${nice(out.oddsRatio ?? NaN)} before adjustment.${(term.p < 0.05) === (out.p < 0.05) ? ' The conclusion holds after adjustment.' : ' The conclusion changes after adjustment: report the adjusted result as well.'}`,
      };
    }
  } catch { return null; }
  return null;
}

/* ---------- the plan around one outcome ---------- */

/** Holm's step-down adjustment of a list of p values. */
export function holm(ps) {
  const order = ps.map((p, i) => [p, i]).sort((a, b) => a[0] - b[0]);
  const out = new Array(ps.length);
  let running = 0;
  order.forEach(([p, i], rank) => {
    running = Math.max(running, Math.min(1, p * (ps.length - rank)));
    out[i] = running;
  });
  return out;
}

/**
 * The plan for one main outcome: the outcome against each other variable,
 * leaving out variables that repeat or define the outcome (the visit
 * diagnoses that make up overall FTT) and exact duplicates. `roles` (studyroles.js) says which
 * column is the exposure, which one groups the records, and what the proposal calls the outcome.
 */
export function outcomePlan(dataset, outcome, roles = {}) {
  const of = fieldOf(dataset, outcome);
  const outcomeIsCat = !['number', 'scale'].includes(of.type);
  const plan = []; const skipped = [];
  const seenColumns = new Map();
  const definers = new Set();
  for (const f of dataset.fields) {
    if (f.name === outcome || f.type === 'date' || f.type === 'text') continue;
    // A number that only tells records or places apart is not a finding.
    if (f.name === roles.cluster) { skipped.push({ field: f, why: 'it says which records belong together, and the analysis uses it for that' }); continue; }
    if (isIdColumn(f) && new Set(dataset.records.map((r) => String(r.values[f.name] ?? ''))).size > 10) { skipped.push({ field: f, why: 'it only tells the records apart' }); continue; }
    if ((roles.otherOutcomes || []).includes(f.name)) { skipped.push({ field: f, why: 'your proposal names it as another outcome, so it is not a cause to test against the main one' }); continue; }
    const key = dataset.records.map((r) => String(r.values[f.name] ?? '')).join('|');
    if (seenColumns.has(key)) { skipped.push({ field: f, why: `same values as ${seenColumns.get(key)}` }); continue; }
    seenColumns.set(key, f.label);
    const given = dataset.records.filter((r) => !isEmpty(r.values[f.name]));
    if (given.length > 1 && new Set(given.map((r) => String(r.values[f.name]))).size === 1) { skipped.push({ field: f, why: 'everyone has the same answer, so there is nothing to compare' }); continue; }
    // "Correct technique" is asked only when hands were cleaned: it cannot explain whether they were.
    if (outcomeIsCat && f.name !== roles.exposure && onlyWhenDone(dataset, f, outcome)) { skipped.push({ field: f, why: 'it exists only when the outcome happened, so it cannot be a cause of it' }); continue; }
    const isNum = ['number', 'scale'].includes(f.type);
    let spec;
    if (outcomeIsCat && isNum) spec = { test: 'compare', varA: f.name, varB: outcome };
    else if (outcomeIsCat && !isNum) spec = { test: 'categorical', varA: f.name, varB: outcome };
    else if (!outcomeIsCat && isNum) spec = { test: 'correlation', varA: f.name, varB: outcome };
    else spec = { test: 'compare', varA: outcome, varB: f.name };
    // Derived from or defining the outcome: near-perfect agreement.
    try {
      if (spec.test === 'categorical') {
        const chi = chiSquare(crossTab(dataset, spec.varA, spec.varB).table);
        if (chi.cramersV >= 0.75) { skipped.push({ field: f, why: `nearly the same as the outcome (Cramér's V ${nice(chi.cramersV)}), probably part of its definition` }); continue; }
        const ct = crossTab(dataset, spec.varA, spec.varB);
        if (ct.rows.length === 2 && ct.cols.length === 2 && ct.table.flat().includes(0) && chi.cramersV >= 0.5) {
          skipped.push({ field: f, why: `every "${ct.cols[1]}" record falls in one of its groups, so it is part of the outcome's definition` }); continue;
        }
        // Weaker agreement, but nobody has the outcome without it, and it speaks of the same thing as the
        // outcome ("correct assessment" of "correct assessment and treatment"): one of its parts.
        if (f.name !== roles.exposure && partOf(ct, f, of, roles.about)) {
          skipped.push({ field: f, why: `nobody in one of its groups has the outcome "${ct.cols[1]}", so it is one of the parts that make up the outcome` }); continue;
        }
      } else if (spec.test === 'compare' && outcomeIsCat) {
        const { levels } = levelsOf(dataset, outcome);
        if (levels.length === 2) {
          const y = dataset.records.map((r) => (String(r.values[outcome]) === levels[1] ? 1 : 0));
          const auc = rocAuc(y, dataset.records.map((r) => num(r.values[f.name]))).auc;
          if (Math.max(auc, 1 - auc) >= 0.9) { definers.add(stemOf(f.name)); skipped.push({ field: f, why: `it separates the outcome groups almost perfectly (AUC ${nice(Math.max(auc, 1 - auc))}), so it probably defines the outcome` }); continue; }
        }
      }
    } catch { /* keep it */ }
    plan.push({ field: f, spec });
  }
  // Later visits of a measure that defines the outcome go with it.
  const keep = [];
  for (const step of plan) {
    if (/\d/.test(step.field.name) && definers.has(stemOf(step.field.name))) skipped.push({ field: step.field, why: 'another visit of a measure that defines the outcome' });
    else keep.push(step);
  }
  return { outcome: of, plan: keep, skipped };
}

const OF_THE_ACT = /technique|correct|duration|\bsteps?\b|quality|\btype of\b|\bkind of\b|\bproduct\b|\bmethod\b|how (?:long|well)|agent used|\bused\b/i;
/** Is this answered, or ever yes, only in the records where the two-level outcome happened? */
function onlyWhenDone(dataset, field, outcome) {
  const { levels } = levelsOf(dataset, outcome);
  if (levels.length !== 2) return false;
  const none = dataset.records.filter((r) => String(r.values[outcome]) === levels[0]);
  const done = dataset.records.filter((r) => String(r.values[outcome]) === levels[1]);
  if (none.length < 5 || done.length < 5) return false;
  const v = (r) => String(r.values[field.name] ?? '').trim();
  const empty = (x) => !x || /^(?:n\/?a|not applicable|-+)$/i.test(x);
  if (none.every((r) => empty(v(r))) && done.filter((r) => !empty(v(r))).length >= done.length / 2) return true;
  return OF_THE_ACT.test(`${field.label} ${String(field.name).replace(/_/g, ' ')}`) && none.every((r) => empty(v(r)) || /^(?:no|0|false)$/i.test(v(r))) && done.some((r) => !empty(v(r)) && !/^(?:no|0|false)$/i.test(v(r)));
}

/** Is this 2 x 2 table that of an outcome (columns) and one of its own parts (rows)? */
function partOf(ct, field, outcome, about = '') {
  const rows = ct.table.map(([, yes], i) => ({ yes, n: ct.rowTotals[i] }));
  const empty = rows.find((r) => r.yes === 0);
  if (!empty || (empty.n * ct.colTotals[1]) / ct.total < 5) return false;
  const theirs = new Set([...nameWords(outcome.label), ...nameWords(outcome.name), ...nameWords(about)]);
  return [...nameWords(field.label), ...nameWords(field.name)].some((w) => theirs.has(w));
}

/**
 * Runs every step of the outcome plan. The exposure the study is about is the main test and keeps its
 * own p value; Holm corrects the others among themselves, because they only explore (report of
 * 25 Dec 2026, P4). With a grouping column every p value is from the model that knows the groups.
 * The main exposure also gets its model adjusted for what may confuse it: `model`.
 */
export function runAll(dataset, outcome, roles = {}) {
  const { plan, skipped, outcome: of } = outcomePlan(dataset, outcome, roles);
  const main = plan.some((s) => s.field.name === roles.exposure) ? roles.exposure : '';
  if (main) plan.sort((a, b) => Number(b.field.name === main) - Number(a.field.name === main));
  const rows = plan.map(({ field, spec }) => {
    const primary = field.name === main;
    try {
      const own = roles.cluster ? {...spec, cluster:roles.cluster, outcome} : spec;
      const r = runAnalysis(dataset, own);
      if (roles.cluster) {
        const c = r.view.cluster || clusterTest(dataset, field.name, outcome, roles.cluster);
        // No p value that respects the groups: the simple one is shown as what it is, and proves nothing.
        if (!Number.isFinite(c.p)) return { field, spec: own, primary, test: r.test, p: NaN, simpleP: r.p, simpleTest: r.test, direction: '', warning: c.note, adjusted: '', sensitivity: null };
        return { field, spec: own, primary, test: c.test, p: c.p, simpleP: r.p, simpleTest: r.test, clusters: c.clusters, place: labelOf(dataset, roles.cluster), direction: c.direction, warning: '', adjusted: '', sensitivity: null };
      }
      return { ...(primary ? { primary } : {}), field, spec, test: r.test, p: r.p, direction: r.view.direction, warning: r.warning || '', adjusted: r.view.adjusted?.message || '', sensitivity: r.view.sensitivity || null };
    } catch (e) { return { field, spec, ...(primary ? { primary } : {}), error: e.message, p: NaN }; }
  });
  const explored = rows.filter((r) => !r.primary);
  const adj = holm(explored.map((r) => (Number.isFinite(r.p) ? r.p : 1)));
  explored.forEach((r, i) => { r.holmP = Number.isFinite(r.p) ? adj[i] : NaN; });
  rows.filter((r) => r.primary).forEach((r) => { r.holmP = r.p; });
  const model = main ? adjustedModel(dataset, outcome, roles) : null;
  const missing = dataset.fields.map((f) => ({ label: f.label, missing: dataset.records.filter((r) => isEmpty(r.values[f.name])).length }));
  return { outcome: of, rows, skipped, missing, n: dataset.records.length, ...(model ? { model } : {}) };
}

/** The columns of the main model: the exposure first and always, then what may confuse it, as far as the events allow. */
export function modelPredictors(dataset, outcome, roles = {}, others = []) {
  if (!roles.exposure) return [];
  const same = new Set([roles.exposure, outcome, roles.cluster, ...(roles.sameAsExposure || []), ...(roles.otherOutcomes || [])]);
  const wanted = [...new Set([...(roles.adjust || []), ...others])].filter((n) => !same.has(n));
  const o = fieldOf(dataset, outcome);
  let room = Math.floor(dataset.records.length / 10);
  if (!['number', 'scale'].includes(o.type)) {
    const { levels } = levelsOf(dataset, outcome);
    const count = levels.map((l) => dataset.records.filter((r) => String(r.values[outcome]) === l).length);
    room = Math.floor(Math.min(...count) / 10);
  }
  if (roles.cluster) room = Math.min(room, Math.floor(new Set(dataset.records.map((r) => String(r.values[roles.cluster] ?? ''))).size / 3));
  const terms = (n) => designOf(dataset, [n]).names.length;
  let used = terms(roles.exposure);
  const kept = [roles.exposure]; const left = [];
  // A variable that the others already determine (every place of one region is in the same group)
  // cannot be told apart from them: it is left out by name, and the model is still made.
  const tied = [];
  for (const n of wanted) {
    if (!(roles.adjust || []).includes(n) && used + terms(n) > room) left.push(n);
    else if (!independent(dataset, [...kept, n])) tied.push(n);
    else { kept.push(n); used += terms(n); }
  }
  kept.left = left; kept.tied = tied;
  return kept;
}

/** Do these variables each bring something of their own to a model? */
function independent(dataset, names) {
  const { X } = designOf(dataset, names);
  const rows = dataset.records.map((_, i) => X.map((c) => c[i])).filter((r) => r.every(Number.isFinite));
  if (rows.length < 3) return true;
  const k = X.length;
  // Each column in units of its own spread, with the constant beside them.
  const Z = [Array(rows.length).fill(1)];
  for (let j = 0; j < k; j += 1) {
    const c = rows.map((r) => r[j]); const m = c.reduce((a, b) => a + b, 0) / c.length;
    const sd = Math.sqrt(c.reduce((a, b) => a + (b - m) ** 2, 0) / c.length);
    if (!sd) return false;
    Z.push(c.map((v) => (v - m) / sd));
  }
  // What is left of each column after those before it.
  const base = [];
  for (const z of Z) {
    let v = [...z];
    for (const b of base) { const d = v.reduce((a, x, i) => a + x * b[i], 0); v = v.map((x, i) => x - d * b[i]); }
    const len = Math.sqrt(v.reduce((a, x) => a + x * x, 0));
    if (len / Math.sqrt(v.length) < 1e-6) return false;
    base.push(v.map((x) => x / len));
  }
  return true;
}

function adjustedModel(dataset, outcome, roles) {
  const predictors = modelPredictors(dataset, outcome, roles);
  if (predictors.length < 2) return null;
  const o = fieldOf(dataset, outcome);
  const test = ['number', 'scale'].includes(o.type) ? 'linear' : 'logistic';
  if (test === 'logistic' && levelsOf(dataset, outcome).levels.length !== 2) return null;
  const spec = { test, varA: outcome, varB: '', predictors, event: '', ...(roles.cluster ? { cluster: roles.cluster } : {}) };
  try {
    const r = runAnalysis(dataset, spec);
    const mine = r.terms.slice(1, 1 + designOf(dataset, [roles.exposure]).names.length);
    const others = predictors.slice(1).map((n) => said(labelOf(dataset, n)));
    const and = others.length > 1 ? `${others.slice(0, -1).join(', ')} and ${others[others.length - 1]}` : others[0];
    const effects = mine.map((t) => `${mine.length > 1 ? `${t.name}: ` : ''}${test === 'logistic' ? `odds ratio ${nice(t.oddsRatio)}` : `difference ${nice(t.coef)}`}, 95% CI ${nice(t.ci95[0])} to ${nice(t.ci95[1])}, ${pText(t.p)}`).join('; ');
    return {
      spec, test: r.test, terms: mine, p: mine.length === 1 ? mine[0].p : undefined, left: predictors.left.map((n) => labelOf(dataset, n)), tied: predictors.tied.map((n) => labelOf(dataset, n)),
      direction: `Adjusted for ${and}${roles.cluster ? `, and allowing for the ${placesOf(dataset, roles.cluster, r.clusters)},` : ','} the result for ${said(labelOf(dataset, roles.exposure))} is: ${effects}.`,
    };
  } catch (e) { return { spec, error: e.message }; }
}

/** Version of the statistics methods; raise it when a test, a rule or a rounding changes. */
export const STATS_VERSION = 4;
/** The fixed seed of the exact test that is simulated for tables larger than 2 x 2. */
export const STATS_SEED = 20261216;

const hash36 = (text) => {
  let h = 5381;
  for (let i = 0; i < text.length; i += 1) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
  return h.toString(36).padStart(7, '0');
};

/**
 * A fingerprint for one statistics result: what went in (the method version, the
 * test, the variables, and their values in the data) and what came out. The same
 * data and the same choice always give the same two codes, so two runs, two
 * devices or two people can tell at a glance whether they got the same result.
 */
export function resultFingerprint(dataset, spec = {}, out = {}) {
  const used = [spec.varA, spec.varB, ...(spec.predictors || []), spec.cluster, spec.diag].filter(Boolean);
  const records = dataset?.records || [];
  const data = records.map((r) => used.map((n) => String(r.values?.[n] ?? '')).join('\u0001')).join('\u0002');
  const input = hash36(JSON.stringify([STATS_VERSION, spec.test || '', spec.varA || '', spec.varB || '', spec.predictors || [], spec.event || '', spec.diag || '', ...(spec.cluster ? [spec.cluster, spec.outcome || ''] : []), hash36(data)]));
  const clean = (v) => (typeof v === 'number' ? (Number.isFinite(v) ? Number(v.toPrecision(10)) : String(v)) : v);
  const kept = Object.fromEntries(Object.entries(out || {}).filter(([k]) => !k.startsWith('_')).sort(([a], [b]) => a.localeCompare(b)));
  const result = hash36(JSON.stringify(kept, (_, v) => clean(v)));
  return { input, result, version: STATS_VERSION, seed: STATS_SEED, records: records.length };
}
