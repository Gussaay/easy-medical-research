import test from 'node:test';
import assert from 'node:assert/strict';
import { timeLimit, withinTime } from './timelimit.js';

test('a request that never answers ends with the fallback (review 1.0.55, originality stuck)', async () => {
  const never = new Promise(() => {});
  assert.deepEqual(await withinTime(never, 30, []), []);
  assert.equal(await withinTime(Promise.resolve(5), 1000, 0), 5);
  assert.equal(await withinTime(Promise.reject(new Error('x')), 1000, 'none'), 'none');
});

test('the time limit works without AbortSignal.timeout, as on older phone web views', async () => {
  const had = AbortSignal.timeout;
  AbortSignal.timeout = undefined;
  try {
    const signal = timeLimit(20);
    assert.equal(signal.aborted, false);
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(signal.aborted, true);
  } finally { AbortSignal.timeout = had; }
});
