// Data quality audit, cleaning operations, and a rule-based
// suggested analysis plan. Pure functions over a dataset.
import { describe } from './stats.js';
import { comparisonPlan, modelPredictors, primaryInference, outcomePlan, placesOf, runAnalysis, stemOf } from './analysisplus.js';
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
];

export function cleanData(fields, records, opId) {
  if (!CLEAN_OPS.some(op => op.id === opId)) throw new Error('Automatic imputation, winsorisation and mass exclusion are not permitted. Review the source, document missingness and plan sensitivity analysis.');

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
    for (const group of categorical.slice(0, 2)) {
      const { g, normal } = comparisonPlan({ fields, records }, outcome.name, group.name);
      const n = g.length;
      if (n < 2) continue;
      plan.push({
        step: `${outcome.label} by ${group.label}`,
        run: { test: 'compare', a: outcome.name, b: group.name },
        detail: roles.cluster ? 'Cluster-aware analysis is needed for inference; do not report unadjusted p values as the result.' : (n === 2
          ? (normal
            ? "Exploratory within-group normality checks: Welch's t-test, report mean difference with 95% CI and Cohen's d."
            : 'Exploratory within-group normality checks: Mann–Whitney U, report medians and rank-biserial correlation.')
          : (normal
            ? `One-way ANOVA across ${n} groups with η²; check variance assumptions; post-hoc pairwise tests with multiplicity correction.`
            : `Kruskal–Wallis across ${n} groups; Dunn-style pairwise follow-up.`)) + (roles.cluster ? '' : ' Prespecify the primary test based on design and assumptions.'),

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
        detail: roles.cluster ? 'Cluster-aware analysis required; independence-based tests are descriptive only.' : 'Chi-square test of independence (Fisher exact or Monte Carlo for larger sparse tables); report Cramér\'s V and design-appropriate effect estimates for 2×2 tables.',
      });
    }
  }

  if (numeric.length >= 2) {
    plan.push({
      step: 'Correlations',
      run: { test: 'correlation', a: numeric[0].name, b: numeric[1].name },
      detail: roles.cluster ? 'Cluster-aware association model needed for inference.' : `Pearson r where both variables are approximately normal, Spearman rho otherwise — ${numeric.slice(0, 4).map((f) => f.label).join(' × ')}. Report r with 95% CI, not p alone.`,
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
        try { const r = runAnalysis(ds, roles.cluster ? {...s.spec, cluster:roles.cluster, outcome} : s.spec); const p=primaryInference(r).p; if (Number.isFinite(p)) pv = p; } catch { /* stays last */ }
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
        detail: `${isBinary ? 'Logistic' : 'Linear'} regression of ${main.label} on ${label(roles.exposure)}${own.length > 1 ? `, adjusted for ${own.slice(1).map(label).join(', ')}` : ''}.${roles.cluster ? ` The records come from ${placesOf({ fields }, roles.cluster, groups)}, so the model is one for clustered records (GEE estimates population-averaged effects, unlike the usual conditional multilevel model); ignoring clustering may distort standard errors.` : ''}${own.left?.length ? ` Exploratory candidates omitted by a conservative screening heuristic (not a formal sample-size rule): ${own.left.map(label).join(', ')}.` : ''} Report the ${isBinary ? 'adjusted odds ratio' : 'adjusted difference'} with its 95% CI.`,
      });
    } else if (isBinary && kept.length) {
      const counts = new Map();
      for (const r of records) { const v = String(r.values[main.name] ?? ''); if (v) counts.set(v, (counts.get(v) || 0) + 1); }
      const events = Math.min(...counts.values());
      const take = kept.slice(0, Math.max(1, Math.min(4, Math.floor(events / 10))));
      plan.push({
        step: `Model ${main.label}`,
        run: { test: 'logistic', a: main.name, predictors: take.map((f) => f.name) },
        detail: `Logistic regression of ${main.label} on ${take.map((f) => f.label).join(', ')}; ${take.length} ${take.length === 1 ? 'predictor' : 'predictors'} for ${events} events in the smaller group is an exploratory conservative candidate set, not a universal events-per-parameter threshold or a defensible confounder selection rule. Prespecify scientifically justified covariates and evaluate sparse data, separation and estimation precision. Report adjusted odds ratios with 95% CIs.`,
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
      detail: `Logistic regression with ${from.map((f) => f.label).join(', ')} as predictors; report adjusted odds ratios with 95% CIs. Explore sparse levels, separation and precision; no universal events-per-variable rule establishes adequate sample size.`,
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

/** Snapshot the pre-cleaning file and persist an audit trail. A reviewer must
 * explicitly confirm a reason; unknown outcomes are never imputed. */
export function cleaningRevision(dataset, opId, reason) {
  if (!String(reason || '').trim()) throw new Error('Record why this change is justified.');
  const { records, log } = cleanData(dataset.fields, dataset.records, opId);
  const sourceSnapshot = dataset.sourceSnapshot || {
    fields: JSON.parse(JSON.stringify(dataset.fields)),
    records: JSON.parse(JSON.stringify(dataset.records)),
  };
  const entry = { at: new Date().toISOString(), operation:opId, reason:String(reason).trim(),
    detail:log.join('; '), before:dataset.records.length, after:records.length };
  return { ...dataset, records, sourceSnapshot, cleaningAudit:[...(dataset.cleaningAudit || []),entry] };
}
