import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exactRxC, fisherExact, oddsRiskRatios, shapiroWilk, tCritical, tTestIndependent } from './stats.js';
import { holm, outcomePlan, runAll, runAnalysis, trajectoryIssues, unlabelledCodes } from './analysisplus.js';
import { compareResults, dataFacts } from './resultscheck.js';

const near = (actual, expected, tol = 0.001) =>
  assert.ok(Math.abs(actual - expected) < tol, `${actual} ≉ ${expected}`);

// A small made-up cohort: 30 children, half underweight, with three weighings.
function cohort() {
  const fields = [
    { name: 'status', label: 'weight status', type: 'choice', options: ['normal', 'underweight'] },
    { name: 'sex', label: 'sex', type: 'choice', options: ['female', 'male'] },
    { name: 'weight1', label: 'weight at visit 1', type: 'number' },
    { name: 'weight2', label: 'weight at visit 2', type: 'number' },
    { name: 'weight3', label: 'weight at visit 3', type: 'number' },
    { name: 'feedperkg', label: 'feed ml/kg/day', type: 'number' },
    { name: 'stage', label: 'stage', type: 'choice', options: ['early', 'late'], valueLabels: [{ value: 1, label: 'early' }, { value: 2, label: 'late' }] },
  ];
  const records = [];
  for (let i = 0; i < 30; i += 1) {
    const under = i % 2 === 1;
    const w = (under ? 3 : 4.2) + ((i * 7) % 5) * 0.1;
    records.push({
      id: `r${i + 1}`,
      values: {
        status: under ? 'underweight' : 'normal',
        sex: i % 3 === 0 ? 'male' : 'female',
        weight1: Number(w.toFixed(2)),
        weight2: Number((w + 0.3 + (i % 4) * 0.02).toFixed(2)),
        weight3: Number((w + 0.6 + (i % 3) * 0.03).toFixed(2)),
        feedperkg: Math.round(600 / w + (i % 5)),
        stage: i === 4 ? '3' : i % 4 < 2 ? 'early' : 'late',
      },
    });
  }
  records[10].values.weight2 = 9.9; // typed in error: jumps up and back down
  return { id: 'd1', name: 'cohort', fields, records };
}

test('t critical values, and a t-based CI for Welch', () => {
  near(tCritical(9), 2.26216, 1e-4);
  near(tCritical(51.475), 2.00713, 1e-4);
  const a = [1, 2, 3, 4, 5, 6]; const b = [3, 4, 5, 6, 7, 9];
  const r = tTestIndependent(a, b);
  const half = (r.ci95[1] - r.ci95[0]) / 2;
  assert.ok(half > 1.96 * Math.abs(r.meanDifference / r.statistic), 'interval wider than the normal one');
});

test('Shapiro–Wilk matches published values', () => {
  near(shapiroWilk([1, 2, 3, 4, 10]).p, 0.15361, 1e-3);
  near(shapiroWilk([1, 2, 4]).p, 0.63689, 1e-3);
});

test('exact test for larger tables, and Haldane for zero cells', () => {
  near(exactRxC([[1, 9], [11, 3]]).p, fisherExact([[1, 9], [11, 3]]).p, 0.004);
  const r = oddsRiskRatios([[0, 5], [10, 3]]);
  assert.ok(Number.isFinite(r.oddsRatio) && r.haldane);
  near(r.oddsRatio, 0.0303, 1e-3);
});

test('Holm keeps order and never lowers a p value', () => {
  assert.deepEqual(holm([0.01, 0.04, 0.03]).map((p) => Number(p.toFixed(2))), [0.03, 0.06, 0.06]);
});

test('compare: group table, direction in words and a weight check for a per-kg measure', () => {
  const r = runAnalysis(cohort(), { test: 'compare', varA: 'feedperkg', varB: 'status' });
  assert.equal(r.view.groups.length, 2);
  assert.match(r.view.direction, /underweight/);
  assert.match(r.view.normality, /Shapiro–Wilk/);
  assert.ok(r.view.adjusted, 'per-kg measure between groups that differ in weight is adjusted');
});

test('categorical: labels in file order, reference named, ratios reported even when not significant', () => {
  const r = runAnalysis(cohort(), { test: 'categorical', varA: 'sex', varB: 'status' });
  assert.deepEqual(r.view.table.rows, ['female', 'male']);
  assert.deepEqual(r.view.table.cols, ['normal', 'underweight']);
  assert.ok(r.view.notes.some((n) => /reported regardless of statistical significance/.test(n)));
  assert.equal(r.view.effect.nnt,null);
  assert.equal(r.view.effect.rrCi95.length,2);
});

test('data checks: a jump and back, and a code with no label', () => {
  const ds = cohort();
  const jumps = trajectoryIssues(ds.fields, ds.records);
  assert.ok(jumps.some((j) => /Record 11/.test(j.message)));
  assert.ok(unlabelledCodes(ds).some((u) => /code 3/.test(u.message)));
  const r = runAnalysis(ds, { test: 'compare', varA: 'weight2', varB: 'sex' });
  assert.ok(r.view.sensitivity && r.view.sensitivity.removed.includes(11));
});

test('outcome plan leaves out what defines the outcome and runs the rest with Holm', () => {
  const ds = cohort();
  const plan = outcomePlan(ds, 'status');
  assert.ok(plan.skipped.some((s) => s.field.name === 'weight1'));
  const all = runAll(ds, 'status');
  assert.ok(all.rows.every((row) => !Number.isFinite(row.p) || row.holmP >= row.p));
});

test('compare with my results: one sentence is not taken for another variable', () => {
  const ds = cohort();
  const facts = dataFacts(ds.fields, ds.records);
  const w3 = facts.find((f) => f.name === 'weight3');
  const text = `The mean weight at visit 3 was ${w3.mean.toFixed(2)} kg. The mean feed was 999 ml/kg/day.`;
  const cmp = compareResults(text, facts);
  const row = (name) => cmp.rows.find((x) => x.fact.name === name).status;
  assert.equal(row('weight3'), 'matches');
  assert.notEqual(row('weight1'), 'differs');
  assert.equal(row('feedperkg'), 'differs');
});

test('results chapter: analyses suggested from the text, and the main outcome found in the data', async () => {
  const { objectivesOf, suggestFromText, guessOutcome } = await import('./analysissuggest.js');
  const text = [
    'Underweight among Children Attending a Clinic',
    'Objectives',
    '1. To determine the prevalence of underweight (UW) among children.',
    '2. To identify factors associated with UW.',
    '3. To assess weight change over the follow up visits.',
    'Methods',
    'Chi-square test was used. Logistic regression was planned.',
    'Results',
    'Underweight was found in 50%.',
  ].join('\n');
  assert.equal(objectivesOf(text).length, 3);
  const ids = suggestFromText(text).map((s) => s.kind || s.id);
  for (const id of ['table1', 'prevalence', 'association', 'change', 'missing', 'promised-logistic', 'fisher', 'holm']) assert.ok(ids.includes(id), id);
  assert.equal(guessOutcome(cohort(), text), 'status');
  assert.ok(suggestFromText('').some((s) => s.id === 'objectives'));
});

test('the exact test for a larger table gives one p value whichever variable is on the rows, and names itself', () => {
  // A generic 5 x 2 table with small expected counts (not any one study's data).
  const t = [[2, 5], [7, 9], [12, 14], [4, 10], [0, 6]];
  const flipped = t[0].map((_, j) => t.map((row) => row[j]));
  assert.equal(exactRxC(t).p, exactRxC(flipped).p);
  const levels = ['a', 'b', 'c', 'd', 'e'];
  const fields = [
    { name: 'grp', label: 'group', type: 'choice', options: levels },
    { name: 'out', label: 'outcome', type: 'choice', options: ['no', 'yes'] },
  ];
  const records = [];
  t.forEach((row, i) => row.forEach((n, j) => { for (let k = 0; k < n; k += 1) records.push({ values: { grp: levels[i], out: ['no', 'yes'][j] } }); }));
  const ds = { fields, records };
  const ab = runAnalysis(ds, { test: 'categorical', varA: 'grp', varB: 'out' });
  const ba = runAnalysis(ds, { test: 'categorical', varA: 'out', varB: 'grp' });
  assert.equal(ab.p, ba.p);
  assert.equal(ab.test, 'Fisher–Freeman–Halton exact test (Monte Carlo)');
  assert.ok(Number.isFinite(ab.chiSquareP) && ab.chiSquareP !== ab.p);
  const row = runAll(ds, 'out').rows.find((r) => r.field.name === 'grp');
  assert.equal(row.test, 'Fisher–Freeman–Halton exact test (Monte Carlo)');
  assert.equal(row.p, ab.p);
});
