import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankPlan } from './quality.js';

const plan = [
  { step: 'Describe the sample' },
  { step: 'Age by Sex', run: { test: 'compare', a: 'age', b: 'sex' } },
  { step: 'Sex × Feeding', run: { test: 'categorical', a: 'sex', b: 'feeding' } },
  { step: 'Sex × FTT', run: { test: 'categorical', a: 'sex', b: 'ftt' } },
  { step: 'Feeding × FTT', run: { test: 'categorical', a: 'feeding', b: 'ftt' } },
  { step: 'Model FTT', run: { test: 'logistic', a: 'ftt', predictors: ['age'] } },
  { step: 'Sensitivity & reporting' },
];

test('the main outcome comes first, pairings of other variables last, nothing dropped', () => {
  const ranked = rankPlan(plan, 'ftt');
  assert.equal(ranked.length, plan.length);
  assert.deepEqual(ranked.map((s) => s.step), [
    'Describe the sample', 'Sex × FTT', 'Feeding × FTT', 'Model FTT', 'Age by Sex', 'Sex × Feeding', 'Sensitivity & reporting',
  ]);
  assert.equal(ranked.find((s) => s.step === 'Sex × Feeding').tier, 'explore');
});

test('the same data and outcome always give the same order', () => {
  assert.deepEqual(rankPlan(plan, 'ftt'), rankPlan([...plan], 'ftt'));
});
