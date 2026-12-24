import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleSizePrevalence, sampleSizeTwoProportions } from './proposal.js';
import { clusterSurvey, clusterTwoArm, steppedWedge, withLoss } from './samplesize2.js';
import { sampleSentence } from './samplesentence.js';

test('two arms of clusters: 50% against 30%, 10 in each, ICC 0.10, 10% lost', () => {
  const { perGroup } = sampleSizeTwoProportions({ p1: 0.5, p2: 0.3 });
  const r = clusterTwoArm({ perArm: perGroup, clusterSize: 10, icc: 0.1, dropout: 0.1 });
  assert.deepEqual([r.clustersPerArm, r.total], [20, 400]);
  assert.ok(Math.abs(r.deff - 1.9) < 1e-9);
});

test('a cluster survey adds the people who will be lost', () => {
  const { n } = sampleSizePrevalence({ p: 0.5, margin: 0.05 });
  assert.equal(clusterSurvey({ n, clusterSize: 20, icc: 0.05 }).withDropout, 751);
  assert.equal(clusterSurvey({ n, clusterSize: 20, icc: 0.05, dropout: 0.1 }).withDropout, 835);
  assert.equal(withLoss(100, 0), 100);
});

test('a stepped-wedge trial agrees with the published design effect', () => {
  // Woertman 2013: clusters = Nu x DE / m, one baseline and one measurement at each step.
  const p1 = 0.5; const p2 = 0.3; const p = 0.4; const m = 10; const rho = 0.05; const k = 4;
  const variance = p * (1 - p);
  const nu = 2 * (2 * variance * (1.95996 + 0.84162) ** 2) / (p1 - p2) ** 2;
  const de = ((1 + rho * (k * m + m - 1)) / (1 + rho * (0.5 * k * m + m - 1))) * ((3 * (1 - rho)) / (2 * (k - 1 / k)));
  const r = steppedWedge({ difference: p1 - p2, variance, clusterSize: m, icc: rho, steps: k });
  assert.equal(r.clusters, Math.ceil((nu * de) / m / k) * k);
  assert.ok(steppedWedge({ difference: 0.2, variance, clusterSize: 10, icc: rho, steps: k, dropout: 0.3 }).clusters >= r.clusters);
});

test('the sentence says what it assumed, and every calculator uses the loss', () => {
  const base = { p: 50, margin: 5, p1: 30, p2: 50, delta: 5, sd: 10, dropout: 10, r: 0.3, sens: 90, prev: 10, clusterSize: 10, icc: 0.1, marginNI: 5, hr: 0.7, eventProb: 30, steps: 4, measure: 'proportions' };
  const t = sampleSentence({ ...base, kind: 'cluster2' }, 'health centres').text;
  for (const want of ['20 health centres per arm', '40 health centres', '400 participants', '30%', '50%', '1.90', '0.1', '10%', '80% power']) assert.ok(t.includes(want), `${want}: ${t}`);
  for (const kind of ['prevalence', 'proportions', 'means', 'correlation', 'diagnostic', 'cluster', 'cluster2', 'stepped', 'noninferiority', 'survival']) {
    const lost = sampleSentence({ ...base, kind, dropout: 40 }); const none = sampleSentence({ ...base, kind, dropout: 0 });
    assert.notEqual(lost.headline, none.headline, kind);
    assert.match(lost.text, /^Sample size: /);
  }
  assert.match(sampleSentence({ ...base, kind: 'cluster2', measure: 'means' }).text, /difference of 5/);
});
