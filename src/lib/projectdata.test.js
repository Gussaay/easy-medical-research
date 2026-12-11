import test from 'node:test';
import assert from 'node:assert/strict';
import { dataFacts, datasetFromRows } from './projectdata.js';
import { pathwayById, routeFor } from './pathways.js';
import { suggestedStart } from './manuscript.js';

const rows = Array.from({ length: 20 }, (_, i) => ({
  'Study ID': `S${i + 1}`,
  'Age (months)': i,
  Sex: i % 4 ? 'Male' : 'Female',
  'Mother name': `Name ${i}`,
}));

test('dataFacts sums up the data and leaves out IDs and names', () => {
  const ds = datasetFromRows('ftt', rows);
  const facts = dataFacts(ds);
  assert.match(facts, /Data file: 20 records, 4 variables/);
  assert.match(facts, /Age \(months\): mean 9\.5 \(SD 5\.92\)/);
  assert.match(facts, /Sex: Male 15 \(75%\), Female 5 \(25%\)/);
  assert.doesNotMatch(facts, /Study ID|Mother name|Name 3/);
});

test('With data attached, Enhance and Publish start by rerunning the analysis', () => {
  const a = { readiness: { score: 90 }, gaps: [] };
  assert.equal(suggestedStart('enhance', a, true), 'both');
  assert.equal(suggestedStart('publish', a, true), 'data');
  assert.equal(suggestedStart('publish', a, false), 'ready');
  assert.deepEqual(routeFor(pathwayById('enhance'), 'both').slice(0, 3).map((s) => s.id), ['clean', 'reanalyse', 'references']);
  assert.equal(routeFor(pathwayById('publish'), 'data')[0].id, 'datacheck');
  assert.ok(!routeFor(pathwayById('publish'), 'paper').some((s) => s.id === 'datacheck'));
});
