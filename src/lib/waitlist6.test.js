import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weightedMeter, GRADE_WEIGHT } from './evidenceMap.js';

test('weighted meter keeps N, counts and the study list, weighted by design', () => {
  const read = [
    { id: 'a', title: 'A systematic review of zinc', kind: 'sr' },
    { id: 'b', title: 'Zinc trial', kind: 'rct' },
    { id: 'c', title: 'Zinc case series', kind: 'case' },
    { id: 'd', title: 'Unrelated', kind: 'rct' },
  ];
  const findings = { 0: { verdict: 'yes' }, 1: { verdict: 'no' }, 2: { verdict: 'yes' }, 3: { verdict: 'unclear' } };
  const m = weightedMeter({ findings, read });
  assert.equal(m.n, 3);
  const yes = m.rows.find((r) => r.verdict === 'yes');
  const no = m.rows.find((r) => r.verdict === 'no');
  assert.equal(yes.count, 2);
  assert.equal(no.count, 1);
  assert.equal(yes.share, 67);
  assert.equal(no.weighted, 38);
  assert.equal(m.studies.length, 3);
  assert.ok(m.studies[0].weight >= m.studies[2].weight);
  assert.equal(GRADE_WEIGHT.A, 4);
  assert.deepEqual(m.studies.map((s) => s.weight), [4, 3, 1]);
  assert.equal(yes.weighted, 63);
  assert.equal(weightedMeter({ findings: {}, read: [] }).n, 0);
});
