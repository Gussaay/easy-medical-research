import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectDigest } from './digest.js';

const project = (over = {}) => ({
  id: 'p', pathway: 'enhance',
  manuscript: {
    analysis: { kind: 'manuscript', references: [{ raw: 'a' }, { raw: 'b' }, { raw: 'c' }], referenceStats: { dated: 10, recent: 1 } },
    checks: [{ state: 'verified' }, { state: 'mismatch' }, { state: 'no-index-record' }],
  },
  ...over,
});

test('the current step comes first and names its panel', () => {
  const out = projectDigest({ project: project(), step: { id: 'references', en: 'Verify every reference', say: 'Check them.' } });
  assert.equal(out[0].id, 'step');
  assert.equal(out[0].panel, 'references');
});

test('references that need a look are counted once', () => {
  const out = projectDigest({ project: project() });
  const bad = out.find((x) => x.id === 'refs-bad');
  assert.match(bad.en, /^2 references need/);
  assert.ok(!out.some((x) => x.id === 'refs-check'));
});

test('old reference lists and a missing data file are suggested', () => {
  const ids = projectDigest({ project: project() }).map((x) => x.id);
  assert.ok(ids.includes('refs-old'));
  assert.ok(ids.includes('data'));
  assert.ok(!projectDigest({ project: project({ dataId: 'd' }) }).some((x) => x.id === 'data'));
});

test('waiting review edits and important gaps', () => {
  const review = { units: [{ state: 'done', items: [{ status: 'open' }, { status: 'in' }, {}] }, { state: 'skipped', items: [{}] }] };
  const out = projectDigest({ project: project(), review, gaps: [{ severity: 'high', en: 'No sample size' }, { severity: 'low', en: 'x' }] });
  assert.match(out.find((x) => x.id === 'review').en, /^2 suggested edits/);
  assert.match(out.find((x) => x.id === 'gaps').en, /^1 important gap/);
});

test('unchecked references while the background check runs', () => {
  const p = project();
  p.manuscript.checks = [];
  const out = projectDigest({ project: p, refJob: { state: 'running', done: 1, total: 3 } });
  assert.match(out.find((x) => x.id === 'refs-running').en, /1 of 3/);
});

test('a step keeps the tools its panel does not hold', async () => {
  const { toolsOutside } = await import('./panels.js');
  const step = { tools: [{ to: '/verify' }, { to: '/studio?tab=originality' }, { to: '/learn?tab=checklists' }] };
  assert.deepEqual(toolsOutside(step, 'readiness').map((t) => t.to), ['/verify', '/studio?tab=originality', '/learn?tab=checklists']);
  assert.deepEqual(toolsOutside(step, 'references').map((t) => t.to), ['/studio?tab=originality', '/learn?tab=checklists']);
});
