import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanResultsText, compareResults, dataFacts, enhancePrompt, runSuggestion, sentenceFor } from './resultscheck.js';
import { suggestPlan } from './quality.js';

const fields = [
  { name: 'sex', label: 'Sex', type: 'choice' },
  { name: 'ftt', label: 'Failure to thrive', type: 'choice' },
  { name: 'age', label: 'Age in months', type: 'number' },
  { name: 'feeds', label: 'Feeding volume', type: 'number' },
];
const records = Array.from({ length: 70 }, (_, i) => ({ values: {
  sex: i < 40 ? 'Male' : 'Female', ftt: i % 14 < 9 ? 'Yes' : 'No', age: 1 + (i % 5) * 0.5 + (i % 3) * 0.1, feeds: 120 + (i % 7) * 5,
} }));

test('the results chapter is held against the data', () => {
  const facts = dataFacts(fields, records);
  assert.equal(facts.length, 4);
  const ftt = facts.find((f) => f.name === 'ftt');
  assert.equal(ftt.levels.find((l) => l.value === 'Yes').count, 45);
  const text = `A total of 70 infants were included. Of these, 45 (64.3%) had failure to thrive.
There were 38 males (54.3%) and 32 females. The participants had a mean age of 2.3 months (standard deviation=[SD]).`;
  const { rows, unmatched, placeholders } = compareResults(text, facts);
  const by = Object.fromEntries(rows.map((r) => [r.fact.name, r.status]));
  assert.equal(by.ftt, 'matches');
  assert.equal(by.sex, 'differs');
  assert.equal(by.feeds, 'missing');
  assert.ok(unmatched.some((u) => u.value === '54.3%'));
  assert.equal(placeholders.length, 1);
  assert.match(sentenceFor(facts.find((f) => f.name === 'sex')), /^Regarding sex, 40 \(57\.1%\) Male and 30 \(42\.9%\) Female \(n = 70\)\.$/);
  assert.match(sentenceFor(facts.find((f) => f.name === 'feeds')), /^The mean feeding volume was 13\d/);
  assert.match(enhancePrompt(text, facts, ['x']), /Dataset figures:\n- Sex: Male 40 \(57\.1%\)/);
});

test('suggested analyses from the plan run', () => {
  const plan = suggestPlan(fields, records);
  const runs = plan.filter((s) => s.run);
  assert.ok(runs.some((s) => s.run.test === 'compare' && s.run.a === 'age' && s.run.b === 'sex'));
  const cmp = runSuggestion(fields, records, { test: 'compare', a: 'age', b: 'sex' });
  assert.match(cmp, /Male: .*n = 40.*p [=<]/);
  assert.match(runSuggestion(fields, records, { test: 'categorical', a: 'sex', b: 'ftt' }), /^Chi-square test of independence: p = /, 'expected counts of 5 or more: chi-square, as on the Analysis page');
  assert.match(runSuggestion(fields, records, { test: 'correlation', a: 'age', b: 'feeds' }), /r = -?\d/);
});

test('a mean is called different only for a number that could be that mean', () => {
  const facts = dataFacts(fields, records);
  const feeds = facts.find((f) => f.name === 'feeds');
  // SDs of other variables pasted in the same sentence are not a different mean.
  const pasted = compareResults('The mean feeding volume by visit: SD .80039 .87620 .95270.', facts);
  assert.notEqual(pasted.rows.find((r) => r.fact.name === 'feeds').status, 'differs');
  const wrong = compareResults(`The mean feeding volume was ${Math.round(feeds.max - 1)} ml.`, facts);
  assert.equal(wrong.rows.find((r) => r.fact.name === 'feeds').status, 'differs');
  // A cut-off and counts in a table read from a PDF, and a page footer, are not a mean.
  const table = compareResults(`Table 13 : mean feeding volume and the outcome, feeding less than ${Math.round(feeds.min + 1)} ml 5 (7.1%) 1 (1.4%) 6 (8.6%) 0.011 Total 25 (35.7%) 45 (64.3%) 70 (100%).`, facts);
  assert.notEqual(table.rows.find((r) => r.fact.name === 'feeds').status, 'differs');
  const footer = compareResults(`The mean feeding volume is shown in Table 4. ${Math.round(feeds.max - 1)} | P a g e 4.5 Feeding of infants.`, facts);
  assert.notEqual(footer.rows.find((r) => r.fact.name === 'feeds').status, 'differs');
  assert.notEqual(compareResults('The mean feeding volume at visit 3 was shown in Figure 2.', facts).rows.find((r) => r.fact.name === 'feeds').status, 'differs');
});

test('a PDF page footer or a table caption starts a new sentence in the Results check', () => {
  const text = 'Total 25 (35.7%) 45 (64.3%) 70 (100%) 54 | P a g e Figure 11 : association between age and the outcome 55 | P a g e 4.8.4 Effect of feeding We found a significant association (P value 0.011), see table (12).';
  const parts = cleanResultsText(text).split(/(?<=[.!?])\s+(?=[A-Z0-9(])/);
  assert.equal(parts.at(-1), '4.8.4 Effect of feeding We found a significant association (P value 0.011), see table (12).');
  assert.ok(!/P a g e/.test(cleanResultsText(text)));
});

test('the Results check runs the Analysis page test: exact p when expected counts are small', () => {
  const f = [
    { name: 'group', label: 'Group', type: 'choice' },
    { name: 'out', label: 'Outcome', type: 'choice' },
  ];
  // 3 by 2 with small cells: chi-square would be misleading.
  const rows = [
    ...Array.from({ length: 30 }, (_, i) => ({ values: { group: 'A', out: i < 24 ? 'Yes' : 'No' } })),
    ...Array.from({ length: 8 }, (_, i) => ({ values: { group: 'B', out: i < 2 ? 'Yes' : 'No' } })),
    ...Array.from({ length: 6 }, (_, i) => ({ values: { group: 'C', out: i < 3 ? 'Yes' : 'No' } })),
  ];
  const line = runSuggestion(f, rows, { test: 'categorical', a: 'group', b: 'out' });
  assert.match(line, /exact p value \(Fisher–Freeman–Halton/);
  assert.match(line, /chi-square alone would give p/);
  assert.equal(runSuggestion(f, rows, { test: 'categorical', a: 'group', b: 'out' }), line, 'same input, same line');
});

test('a chi-square p value in the chapter is flagged where the exact test gives another', async () => {
  const { pValueFlags } = await import('./resultscheck.js');
  const { chiSquare } = await import('./stats.js');
  const f = [
    { name: 'smoker', label: 'Smoking status', type: 'choice', options: ['No', 'Yes'] },
    { name: 'asthma', label: 'Diagnosis of asthma (BA)', type: 'choice', options: ['No', 'Yes'] },
    { name: 'school', label: 'School type', type: 'choice', options: ['Public', 'Private'] },
  ];
  const rows = [
    ...Array.from({ length: 6 }, (_, i) => ({ values: { smoker: 'Yes', asthma: i < 1 ? 'Yes' : 'No', school: i % 2 ? 'Public' : 'Private' } })),
    ...Array.from({ length: 64 }, (_, i) => ({ values: { smoker: 'No', asthma: i < 44 ? 'Yes' : 'No', school: i % 2 ? 'Public' : 'Private' } })),
  ];
  const chiP = chiSquare([[5, 1], [20, 44]]).p.toFixed(3);
  const plan = [{ step: 'Smoking status × Diagnosis of asthma', run: { test: 'categorical', a: 'smoker', b: 'asthma' } },
    { step: 'School type × Diagnosis of asthma', run: { test: 'categorical', a: 'school', b: 'asthma' } }];
  const text = `Asthma was more common among non-smokers, a significant association between smoking and bronchial asthma (p = ${chiP}). Table 2 shows the school types.`;
  const flags = pValueFlags(text, f, rows, plan);
  assert.equal(flags.length, 1);
  assert.equal(flags[0].written, chiP);
  assert.match(flags[0].test, /Fisher/);
  assert.match(flags[0].line, /chi-square would give p = /);
  // A sentence that gives the same p without naming both variables is left alone.
  assert.equal(pValueFlags(`Table 2 shows the school types (p = ${chiP}).`, f, rows, plan).length, 0);
});

test('the plan models the main outcome, with no more predictors than its events allow', () => {
  const byOutcome = suggestPlan(fields, records, 'ftt');
  const model = byOutcome.find((s) => s.run?.test === 'logistic');
  assert.equal(model.run.a, 'ftt', 'the model is of the chosen outcome, not the first yes/no variable');
  assert.ok(!byOutcome.some((s) => s.run?.test === 'logistic' && s.run.a === 'sex'));
  // 25 in the smaller group: two predictors keep 10 events per predictor.
  assert.equal(model.run.predictors.length, 2);
  assert.match(model.detail, /2 predictors for 25 events/);
  // The comparisons the Results check uses do not change with the outcome.
  const steps = (p) => p.filter((s) => s.run && ['compare', 'categorical', 'correlation'].includes(s.run.test)).map((s) => s.step);
  assert.deepEqual(steps(byOutcome), steps(suggestPlan(fields, records)));
  assert.deepEqual(suggestPlan(fields, records, 'ftt'), byOutcome, 'the same data and outcome give the same plan');
  const numericOutcome = suggestPlan(fields, records, 'feeds').find((s) => s.run?.test === 'linear');
  assert.equal(numericOutcome.run.a, 'feeds');
  assert.ok(!numericOutcome.run.predictors.includes('feeds'));
});

test('the model takes one visit of a repeated measure, the strongest first', () => {
  const f2 = [...fields, { name: 'weight_1', label: 'Weight visit 1', type: 'number' }, { name: 'weight_2', label: 'Weight visit 2', type: 'number' }];
  const r2 = records.map((r, i) => ({ values: { ...r.values, weight_1: (r.values.ftt === 'Yes' ? 3.5 : 3.8) + (i % 7) * 0.25, weight_2: (r.values.ftt === 'Yes' ? 3.7 : 4.0) + (i % 7) * 0.25 + (i % 2) * 0.05 } }));
  const model = suggestPlan(f2, r2, 'ftt').find((s) => s.run?.test === 'logistic');
  assert.equal(model.run.predictors.filter((p) => p.startsWith('weight')).length, 1);
  assert.equal(model.run.predictors.length, 2);
});

test('the prompt keeps a chi-square p value beside the exact test and never calls it wrong', async () => {
  const { enhancePrompt } = await import('./resultscheck.js');
  const prompt = enhancePrompt('Results text', []);
  assert.match(prompt, /keep the chapter's chi-square p value beside it/);
  assert.match(prompt, /never call it wrong/);
  assert.doesNotMatch(prompt, /replace the chapter's chi-square p value/);
});
