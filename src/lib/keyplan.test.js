// Free or paid is the owner's answer, and it has to drive something:
// a paid key has no free allowance to count down, nothing in the app caps it,
// and free keys serve before paid ones inside each group.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanEntry, capped, remainingToday, keyOrder } from '../../functions/keyPool.js';

const now = Date.parse('2026-12-18T12:00:00Z');

test('the plan is only ever free, paid, or not said', () => {
  assert.equal(cleanEntry({ plan: 'paid' }).plan, 'paid');
  assert.equal(cleanEntry({ plan: 'free' }).plan, 'free');
  assert.equal(cleanEntry({ plan: 'maybe' }).plan, '');
  assert.equal(cleanEntry({}).plan, '');
});

test('a paid key is never capped by a typed daily limit', () => {
  const paid = cleanEntry({ plan: 'paid', dailyLimit: 100 });
  const free = cleanEntry({ plan: 'free', dailyLimit: 100 });
  assert.equal(capped(paid, { requests: 500 }), false);
  assert.equal(capped(free, { requests: 500 }), true);
});

test('a paid key has no free allowance to count down', () => {
  const r = remainingToday(cleanEntry({ provider: 'gemini', plan: 'paid' }), { requests: 118 });
  assert.equal(r.paid, true);
  assert.equal(r.limit, null);
  assert.equal(r.used, 118);
  assert.equal(r.estimated, false);
});

test('free keys serve before paid ones, and a proven paid key still beats an untried one', () => {
  const keys = [
    cleanEntry({ provider: 'gemini', id: 'paid-proven', plan: 'paid', lastOkAt: now - 1000 }),
    cleanEntry({ provider: 'gemini', id: 'free-proven', plan: 'free', lastOkAt: now - 5000 }),
    cleanEntry({ provider: 'gemini', id: 'untried', plan: 'free' }),
  ].map((k, i) => ({ ...k, id: ['paid-proven', 'free-proven', 'untried'][i] }));
  const order = keyOrder('gemini', keys, {}, now, { on: false, has: false });
  assert.deepEqual(order, ['free-proven', 'paid-proven', 'untried']);
});
