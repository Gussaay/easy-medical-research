import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareResults, dataFacts, enhancePrompt, runSuggestion, sentenceFor } from './resultscheck.js';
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
  assert.match(runSuggestion(fields, records, { test: 'categorical', a: 'sex', b: 'ftt' }), /Fisher exact test p/);
  assert.match(runSuggestion(fields, records, { test: 'correlation', a: 'age', b: 'feeds' }), /r = -?\d/);
});
