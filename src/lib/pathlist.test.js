import test from 'node:test';
import assert from 'node:assert/strict';
import { planFor, nextSteps } from './pathlist.js';

const gaps = [
  { id: 'ready-funding', severity: 'low' },
  { id: 'sample', severity: 'medium' },
  { id: 'old-refs', severity: 'high' },
  { id: 'abstract-long', severity: 'medium' },
  { id: 'guideline', severity: 'high' },
  { id: 'ready-limitations', severity: 'medium' },
];

test('Publish puts submission points first and keeps content points aside', () => {
  const { main, side } = planFor('publish', gaps);
  assert.deepEqual(main.map((g) => g.id), ['guideline', 'abstract-long', 'ready-funding']);
  assert.deepEqual(side.map((g) => g.id), ['old-refs', 'sample', 'ready-limitations']);
});

test('Enhance puts content points first and keeps paperwork aside', () => {
  const { main, side } = planFor('enhance', gaps);
  assert.deepEqual(main.map((g) => g.id), ['old-refs', 'guideline', 'sample', 'ready-limitations']);
  assert.deepEqual(side.map((g) => g.id), ['abstract-long', 'ready-funding']);
});

test('The two pathways offer different next steps', () => {
  const pub = nextSteps('publish', {}, gaps).map((s) => s.to);
  const enh = nextSteps('enhance', { kind: 'manuscript' }, gaps).map((s) => s.to);
  assert.ok(pub.includes('/publishing?tab=journals'));
  assert.ok(!enh.includes('/publishing?tab=journals'));
  assert.ok(enh.includes('/evidence'));
  assert.ok(!enh.includes('/literature'), 'old-refs already points to newer studies');
  assert.ok(nextSteps('enhance', { kind: 'proposal' }, []).some((s) => s.to === '/proposal'));
});
