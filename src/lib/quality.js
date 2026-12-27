// Data quality audit, cleaning operations, and a rule-based
// suggested analysis plan. Pure functions over a dataset.
import { describe } from './stats.js';
import { modelPredictors, outcomePlan, placesOf, runAnalysis, stemOf } from './analysisplus.js';
import { isIdColumn } from './studyroles.js';

const isEmpty = (v) => v === null || v === undefined || v === ''
  || (Array.isArray(v) && !v.length);

// An outcome that is read from a measurement, and the measurement it is read from.
const READ_FROM = [
  [/\bFTT\b|failure to thrive|growth falter|underweight|\bwasting\b|\bwasted\b|malnutrition|malnourish|overweight|obes/i, /\bweight\b|\bwt\b|\bBMI\b|\bWAZ\b|\bWHZ\b|z.?score|\bMUAC\b|percentile/i],
  [/\bstunt/i, /\bheight\b|\blength\b|\bHAZ\b|z.?score/i], [/\ban(?:a)?emi/i, /h(?:a)?emoglobin|\bhb\b/i],
  [/hypertensi/i, /blood pressure|systolic|diastolic|\b[sd]bp\b/i], [/low birth ?weight|\bLBW\b/i, /birth ?weight/i],
  [/\bfever|febrile/i, /temperature/i], [/hypoglyc|hyperglyc|diabet/i, /glucose|sugar|hba1c/i], [/hypox/i, /spo2|saturation/i], [/preterm|prematur/i, /gestation/i],
];
/** Is this outcome worked out from this measurement? Birth weight is a cause of failure to thrive, not its definition. */
export function definedBy(outcome, field, about = '') {
  const o = `${outcome?.label || ''} ${outcome?.name || ''} ${about || ''}`.replace(/_/g, ' '); const m = `${field?.label || ''} ${field?.name || ''}`.replace(/_/g, ' ');
  const birth = /birth|maternal|mother|gain/i.test(m) && !/low birth ?weight|\bLBW\b/i.test(o);
  return !birth && READ_FROM.some(([a, b]) => a.test(o) && b.test(m));
}
/** The issues of the audit without those the list of unlabelled codes says better: one fault, one line. */
export const saidOnce = (issues, codes = []) => issues.filter((x) => !(x.kind === 'option' && codes.some((c) => c.field === x.field)));

/** Full quality audit: missingness, duplicates, outliers, ranges,
 *  straight-lining, constant columns, type violations. */
export function auditData(fields, records) {
  const issues = [];
  const n = records.length;

  for (const field of fields) {
    const values = records.map((r) => r.values[field.name]);
    const missing = values.filter(isEmpty).length;
    if (missing) {
      issues.push({
        severity: missing / Math.max(1, n) > 0.2 ? 'high' : 'medium',
        field: field.name,
        message: `${field.label}: ${missing} missing (${Math.round((missing / Math.max(1, n)) * 100)}%)`,
      });
    }
    const present = values.filter((v) => !isEmpty(v));
    if (present.length && new Set(present.map(String)).size === 1) {
      issues.push({ severity: 'medium', field: field.name, message: `${field.label}: constant value "${present[0]}" — carries no information` });
    }
    if (field.type === 'number' || field.type === 'scale') {
      const nums = present.map(Number).filter((v) => !Number.isNaN(v));
      const nonNumeric = present.length - nums.length;
      if (nonNumeric) {
        issues.push({ severity: 'high', field: field.name, message: `${field.label}: ${nonNumeric} non-numeric values in a number field` });
      }
      if (nums.length >= 8) {
        const d = describe(nums);
        const lo = d.q1 - 1.5 * d.iqr;
        const hi = d.q3 + 1.5 * d.iqr;
        const outliers = nums.filter((v) => v < lo || v > hi);
        if (outliers.length) {
          issues.push({
            severity: 'medium', field: field.name,
            message: `${field.label}: ${outliers.length} outlier${outliers.length === 1 ? '' : 's'} beyond 1.5×IQR (${outliers.slice(0, 5).join(', ')}${outliers.length > 5 ? '…' : ''})`,
          });
        }
      }
      if (field.min !== '' && field.min != null) {
        const below = nums.filter((v) => v < Number(field.min)).length;
        if (below) issues.push({ severity: 'high', field: field.name, message: `${field.label}: ${below} values below the allowed minimum ${field.min}` });
      }
      if (field.max !== '' && field.max != null) {
        const above = nums.filter((v) => v > Number(field.max)).length;
        if (above) issues.push({ severity: 'high', field: field.name, message: `${field.label}: ${above} values above the allowed maximum ${field.max}` });
      }
    }
    if ((field.type === 'choice') && field.options?.length) {
      const invalid = present.filter((v) => !field.options.includes(String(v)));
      if (invalid.length) {
        issues.push({
          severity: 'high', field: field.name, kind: 'option',
          message: `${field.label}: ${invalid.length} values outside the option list (${[...new Set(invalid.map(String))].slice(0, 4).join(', ')})`,
        });
      }
    }
  }

  // Exact duplicate records
  const seen = new Map();
  let duplicates = 0;
  for (const record of records) {
    const key = fields.map((f) => String(record.values[f.name] ?? '')).join('|');
    if (seen.has(key)) duplicates += 1;
    seen.set(key, true);
  }
  if (duplicates) {
    issues.push({ severity: 'high', field: null, message: `${duplicates} exact duplicate record${duplicates === 1 ? '' : 's'}` });
  }

  // Duplicate IDs on the first field when it looks like an identifier
  const idField = fields.find((f) => /id|code|number/i.test(f.name));
  if (idField) {
    const ids = records.map((r) => String(r.values[idField.name] ?? '')).filter(Boolean);
    const dupIds = ids.length - new Set(ids).size;
    if (dupIds) {
      issues.push({ severity: 'high', field: idField.name, message: `${idField.label}: ${dupIds} duplicated identifier${dupIds === 1 ? '' : 's'}` });
    }
  }

  // Straight-lining across scale items
  const scaleFields = fields.filter((f) => f.type === 'scale');
  if (scaleFields.length >= 4) {
    const straight = records.filter((r) => {
      const vals = scaleFields.map((f) => r.values[f.name]).filter((v) => !isEmpty(v));
      return vals.length >= 4 && new Set(vals.map(String)).size === 1;
    }).length;
    if (straight) {
      issues.push({ severity: 'medium', field: null, message: `${straight} record${straight === 1 ? '' : 's'} straight-line all scale items (same answer throughout)` });
    }
  }

  const score = Math.max(0, 100
    - issues.filter((i) => i.severity === 'high').length * 12
    - issues.filter((i) => i.severity === 'medium').length * 5);
  return { issues, score, records: n };
}

/** Cleaning operations — each returns {records, log}. */
export const CLEAN_OPS = [
  { id: 'dedupe', name: 'Remove exact duplicate records' },
  { id: 'trim', name: 'Trim spaces & normalise text case in choices' },
  { id: 'impute-median', name: 'Impute missing numbers with the median' },
  { id: 'impute-mode', name: 'Impute missing choices with the mode' },
  { id: 'winsorize', name: 'Winsorise outliers to 1.5×IQR fences' },
  { id: 'drop-outliers', name: 'Drop records with numeric outliers' },
  { id: 'drop-missing', name: 'Drop records missing any required field' },
];

export function cleanData(fields, records, opId) {
  const log = [];
  let out = records.map((r) => ({ ...r, values: { ...r.values } }));

  if (opId === 'dedupe') {
    const seen = new Set();
    out = out.filter((r) => {
      const key = fields.map((f) => String(r.values[f.name] ?? '')).join('|');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    log.push(`Removed ${records.length - out.length} duplicate records`);
  }

  if (opId === 'trim') {
    let changed = 0;
    for (const record of out) {
      for (const field of fields) {
        const value = record.values[field.name];
        if (typeof value !== 'string') continue;
        let next = value.trim().replace(/\s+/g, ' ');
        if (field.type === 'choice' && field.options?.length) {
          const match = field.options.find((o) => o.toLowerCase() === next.toLowerCase());
          if (match) next = match;
        }
        if (next !== value) { record.values[field.name] = next || null; changed += 1; }
      }
    }
    log.push(`Normalised ${changed} text values`);
  }

  if (opId === 'impute-median' || opId === 'impute-mode') {
    let filled = 0;
    for (const field of fields) {
      const present = out.map((r) => r.values[field.name]).filter((v) => !isEmpty(v));
      if (!present.length) continue;
      let fill;
      if (opId === 'impute-median') {
        if (field.type !== 'number' && field.type !== 'scale') continue;
        fill = describe(present.map(Number)).median;
      } else {
        if (field.type === 'number' || field.type === 'scale') continue;
        const counts = new Map();
        present.forEach((v) => counts.set(String(v), (counts.get(String(v)) || 0) + 1));
        fill = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
      }
      for (const record of out) {
        if (isEmpty(record.values[field.name])) { record.values[field.name] = fill; filled += 1; }
      }
    }
    log.push(`Imputed ${filled} missing values (${opId === 'impute-median' ? 'median' : 'mode'}) — report this in your methods`);
  }

  if (opId === 'winsorize' || opId === 'drop-outliers') {
    const fences = new Map();
    for (const field of fields) {
      if (field.type !== 'number' && field.type !== 'scale') continue;
      const nums = out.map((r) => Number(r.values[field.name])).filter((v) => !Number.isNaN(v));
      if (nums.length < 8) continue;
      const d = describe(nums);
      fences.set(field.name, [d.q1 - 1.5 * d.iqr, d.q3 + 1.5 * d.iqr]);
    }
    if (opId === 'winsorize') {
      let changed = 0;
      for (const record of out) {
        for (const [name, [lo, hi]] of fences) {
          const value = Number(record.values[name]);
          if (Number.isNaN(value)) continue;
          const next = Math.min(hi, Math.max(lo, value));
          if (next !== value) { record.values[name] = next; changed += 1; }
        }
      }
      log.push(`Winsorised ${changed} outlying values`);
    } else {
      const before = out.length;
      out = out.filter((record) => [...fences.entries()].every(([name, [lo, hi]]) => {
        const value = Number(record.values[name]);
        return Number.isNaN(value) || (value >= lo && value <= hi);
      }));
      log.push(`Dropped ${before - out.length} records with outliers`);
    }
  }

  if (opId === 'drop-missing') {
    const required = fields.filter((f) => f.required);
    const before = out.length;
    out = out.filter((r) => required.every((f) => !isEmpty(r.values[f.name])));
    log.push(`Dropped ${before - out.length} records missing required fields`);
  }

  return { records: out, log };
}

/**
 * Rule-based suggested analysis plan from variable types, with
 * normality checks choosing parametric vs non-parametric routes.
 */
export function suggestPlan(fields, records, outcome = '', roles = {}) {
  // Nothing is planned from an empty form: there is nothing to look at yet.
  if (!records.length) return [];
  const apart = (f) => f.name === roles.cluster || (isIdColumn(f) && new Set(records.map((r) => String(r.values[f.name] ?? ''))).size > 10);
  // Everyone gave the same answer (consent: all yes), so there is nothing to test it against.
  const same = (f) => records.length > 1 && new Set(records.map((r) => String(r.values[f.name] ?? '')).filter(Boolean)).size <= 1;
  const usable = fields.filter((f) => !apart(f) && (f.name === outcome || !same(f)));
  const numeric = usable.filter((f) => f.type === 'number' || f.type === 'scale');
  const categorical = usable.filter((f) => ['choice', 'yesno', 'multi'].includes(f.type));
  const binary = categorical.filter((f) => {
    const values = new Set(records.map((r) => String(r.values[f.name] ?? '')).filter(Boolean));
    return values.size === 2;
  });
  const plan = [];

  plan.push({
    step: 'Describe the sample',
    detail: `Table 1: ${numeric.map((f) => f.label).join(', ') || 'numeric variables'} as mean ± SD or median (IQR) after normality checks; ${categorical.map((f) => f.label).join(', ') || 'categorical variables'} as n (%). Report missingness per variable.`,
  });

  for (const outcome of numeric.slice(0, 3)) {
    const d = describe(records.map((r) => r.values[outcome.name]));
    for (const group of categorical.slice(0, 2)) {
      const levels = new Set(records.map((r) => String(r.values[group.name] ?? '')).filter(Boolean));
      const normal = d?.normality.normal;
      plan.push({
        step: `${outcome.label} by ${group.label}`,
        run: { test: 'compare', a: outcome.name, b: group.name },
        detail: levels.size === 2
          ? (normal
            ? `${outcome.label} looks approximately normal (Shapiro–Wilk p = ${d.normality.p.toFixed(3)}): Welch's t-test, report mean difference with 95% CI and Cohen's d.`
            : `${outcome.label} departs from normality (Shapiro–Wilk p = ${d?.normality.p.toFixed(3)}): Mann–Whitney U, report medians and rank-biserial correlation.`)
          : (normal
            ? `One-way ANOVA across ${levels.size} groups with η²; post-hoc pairwise tests with multiplicity correction.`
            : `Kruskal–Wallis across ${levels.size} groups; Dunn-style pairwise follow-up.`),
      });
    }
  }

  // One part of the outcome is not tested against the whole: it is in it by definition.
  let parts = new Set();
  let defines = new Set();
  if (outcome) try { const { skipped } = outcomePlan({ fields, records }, outcome, roles); defines = new Set(skipped.filter((s) => /definition|nearly the same|same values|defines the outcome/.test(s.why)).map((s) => s.field.name)); parts = new Set(skipped.filter((s) => /one of the parts that make up the outcome|only when the outcome/.test(s.why)).map((s) => s.field.name)); } catch { /* none known */ }
  for (let i = 0; i < categorical.length; i += 1) {
    for (let j = i + 1; j < categorical.length; j += 1) {
      const pair = [categorical[i].name, categorical[j].name];
      if (pair.includes(outcome) && pair.some((n) => parts.has(n) || defines.has(n))) continue;
      // Nor are its parts tested against each other.
      if (pair.every((n) => parts.has(n) || defines.has(n))) continue;
      plan.push({
        step: `${categorical[i].label || categorical[i].name} × ${categorical[j].label || categorical[j].name}`,
        run: { test: 'categorical', a: categorical[i].name, b: categorical[j].name },
        detail: 'Chi-square test of independence (Fisher exact if any expected count < 5); report Cramér\'s V, and odds/risk ratios for 2×2 tables.',
      });
    }
  }

  if (numeric.length >= 2) {
    plan.push({
      step: 'Correlations',
      run: { test: 'correlation', a: numeric[0].name, b: numeric[1].name },
      detail: `Pearson r where both variables are approximately normal, Spearman rho otherwise — ${numeric.slice(0, 4).map((f) => f.label).join(' × ')}. Report r with 95% CI, not p alone.`,
    });
  }

  // With a main outcome, the model is of that outcome, with the same variables the
  // outcome plan keeps (not the ones that define it), the strongest first, and no more
  // predictors than the events allow (10 per predictor). Without one, the first binary variable.
  const main = outcome && fields.find((f) => f.name === outcome);
  if (main) {
    let kept = [];
    // Strongest first: the kept numeric variables in order of their own p value against
    // the outcome (the same test the outcome plan runs), field order breaking ties.
    try {
      const ds = { fields, records };
      kept = outcomePlan(ds, outcome, roles).plan.filter((s) => numeric.includes(s.field)).map((s, i) => {
        let pv = 1;
        try { const r = runAnalysis(ds, s.spec); if (Number.isFinite(r.p)) pv = r.p; } catch { /* stays last */ }
        return { f: s.field, pv, i };
      }).sort((a, b) => a.pv - b.pv || a.i - b.i).map((x) => x.f)
        // What the outcome is worked out from never predicts it: failure to thrive is read from the weight itself.
        .filter((f) => !definedBy(main, f, roles.about))
        // One visit of a repeated measure: weight at two visits in one model say the same thing twice.
        .filter((f, i, all) => all.findIndex((g) => stemOf(g.name) === stemOf(f.name)) === i);
    } catch { kept = []; }
    const isBinary = binary.includes(main);
    const own = modelPredictors({ fields, records }, outcome, roles, roles.adjust?.length ? [] : kept.map((f) => f.name));
    if (own.length && (isBinary || numeric.includes(main))) {
      // The study is about one exposure: it is in the model whatever its own p value, and the model knows the groups.
      const label = (n) => fields.find((f) => f.name === n)?.label || n;
      const groups = roles.cluster ? new Set(records.map((r) => String(r.values[roles.cluster] ?? '')).filter(Boolean)).size : 0;
      plan.push({
        step: `Main model: ${main.label} by ${label(roles.exposure)}`,
        run: { test: isBinary ? 'logistic' : 'linear', a: main.name, predictors: [...own], ...(roles.cluster ? { cluster: roles.cluster } : {}) },
        detail: `${isBinary ? 'Logistic' : 'Linear'} regression of ${main.label} on ${label(roles.exposure)}${own.length > 1 ? `, adjusted for ${own.slice(1).map(label).join(', ')}` : ''}.${roles.cluster ? ` The records come from ${placesOf({ fields }, roles.cluster, groups)}, so the model is one for clustered records (GEE, which answers the same question as a multilevel model); an ordinary regression would give a p value that is too small.` : ''}${own.left?.length ? ` Left out because there are too few ${isBinary ? 'events' : 'records'}${roles.cluster ? ' or places' : ''} for them: ${own.left.map(label).join(', ')}.` : ''} Report the ${isBinary ? 'adjusted odds ratio' : 'adjusted difference'} with its 95% CI.`,
      });
    } else if (isBinary && kept.length) {
      const counts = new Map();
      for (const r of records) { const v = String(r.values[main.name] ?? ''); if (v) counts.set(v, (counts.get(v) || 0) + 1); }
      const events = Math.min(...counts.values());
      const take = kept.slice(0, Math.max(1, Math.min(4, Math.floor(events / 10))));
      plan.push({
        step: `Model ${main.label}`,
        run: { test: 'logistic', a: main.name, predictors: take.map((f) => f.name) },
        detail: `Logistic regression of ${main.label} on ${take.map((f) => f.label).join(', ')}; ${take.length} ${take.length === 1 ? 'predictor' : 'predictors'} for ${events} events in the smaller group keeps 10 events per predictor. Report adjusted odds ratios with 95% CIs.`,
      });
    } else if (numeric.includes(main) && kept.length) {
      const take = kept.slice(0, 4);
      plan.push({
        step: `Model ${main.label}`,
        run: { test: 'linear', a: main.name, predictors: take.map((f) => f.name) },
        detail: `Multiple linear regression of ${main.label} on ${take.map((f) => f.label).join(', ')}; report adjusted coefficients, R², and residual checks.`,
      });
    }
  } else if (binary.length && numeric.length) {
    const from = numeric.filter((f) => !definedBy(binary[0], f)).slice(0, 4);
    if (from.length) plan.push({
      step: `Model ${binary[0].label}`,
      run: { test: 'logistic', a: binary[0].name, predictors: from.map((f) => f.name) },
      detail: `Logistic regression with ${from.map((f) => f.label).join(', ')} as predictors; report adjusted odds ratios with 95% CIs, check events-per-variable ≥ 10.`,
    });
  }
  if (!main && numeric.length >= 2) {
    plan.push({
      step: `Model ${numeric[0].label}`,
      run: { test: 'linear', a: numeric[0].name, predictors: numeric.slice(1, 5).map((f) => f.name) },
      detail: `Multiple linear regression on ${numeric.slice(1, 5).map((f) => f.label).join(', ')}; report adjusted coefficients, R², and residual checks.`,
    });
  }

  plan.push({
    step: 'Sensitivity & reporting',
    detail: 'Repeat key analyses after cleaning decisions (outliers, imputation) to show robustness. Report effect sizes with 95% CIs everywhere; state the significance level and any multiplicity correction before looking at p-values.',
  });

  return plan;
}

/**
 * Orders the suggested plan by what matters for the study: the sample first, then
 * every analysis of the main outcome, then the models, then the other comparisons,
 * and last the pairings of two other variables, which are exploratory. Nothing is
 * dropped, so the plan still holds every analysis; each step says which group it is in.
 */
export function rankPlan(plan = [], outcome = '') {
  const tierOf = (s) => {
    if (!s.run) return s.step === 'Describe the sample' ? 'first' : 'last';
    const vars = [s.run.a, s.run.b, ...(s.run.predictors || [])].filter(Boolean);
    if (s.run.test === 'logistic' || s.run.test === 'linear') return outcome && s.run.a === outcome ? 'main' : 'model';
    if (outcome && vars.includes(outcome)) return 'main';
    if (s.run.test === 'categorical') return 'explore';
    return 'secondary';
  };
  const order = ['first', 'main', 'model', 'secondary', 'explore', 'last'];
  return plan
    .map((s, i) => ({ ...s, tier: tierOf(s), i }))
    .sort((x, y) => order.indexOf(x.tier) - order.indexOf(y.tier) || x.i - y.i)
    .map(({ i, ...s }) => s);
}
