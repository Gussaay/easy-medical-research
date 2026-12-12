import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LIMITS, addUse, cleanLimits, meterState, periodOf, usedIn } from './limits.js';

const DEC = Date.UTC(2026, 11, 12);
const JAN = Date.UTC(2027, 0, 2);

test('counts reset each month', () => {
  let m = addUse({}, 'refChecks', DEC);
  m = addUse(m, 'refChecks', DEC);
  assert.equal(usedIn(m, 'refChecks', DEC), 2);
  assert.equal(usedIn(m, 'refChecks', JAN), 0);
  m = addUse(m, 'refChecks', JAN);
  assert.deepEqual(m.refChecks, { period: periodOf('month', JAN), count: 1 });
});

test('preview shows the meter but never blocks', () => {
  const meters = { refChecks: { period: periodOf('month', DEC), count: 5 } };
  const s = meterState({ id: 'refChecks', meters, config: { mode: 'preview', free: { refChecks: 3 } }, now: DEC });
  assert.equal(s.shown, true);
  assert.equal(s.blocked, false);
  assert.equal(s.over, true);
  assert.equal(s.left, 0);
});

test('on blocks a free account at its allowance, never a paid one', () => {
  const config = { mode: 'on', free: { refChecks: 3 } };
  const at = (count, paid = false) => meterState({ id: 'refChecks', meters: { refChecks: { period: periodOf('month', DEC), count } }, config, paid, now: DEC });
  assert.equal(at(2).blocked, false);
  assert.equal(at(2).left, 1);
  assert.equal(at(3).blocked, true);
  assert.equal(at(3, true).blocked, false);
  assert.equal(at(3, true).shown, false);
});

test('off hides every meter', () => {
  const s = meterState({ id: 'originality', meters: {}, config: { mode: 'off' }, now: DEC });
  assert.equal(s.shown, false);
  assert.equal(s.blocked, false);
});

test('a bad config falls back to the beta defaults', () => {
  const c = cleanLimits({ mode: 'everything', free: { refChecks: -2, originality: '4', fullReview: 'x' } });
  assert.equal(c.mode, DEFAULT_LIMITS.mode);
  assert.equal(c.free.refChecks, DEFAULT_LIMITS.free.refChecks);
  assert.equal(c.free.originality, 4);
  assert.equal(c.free.fullReview, DEFAULT_LIMITS.free.fullReview);
  assert.equal(DEFAULT_LIMITS.mode, 'preview');
});
