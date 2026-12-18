import test from 'node:test';
import assert from 'node:assert/strict';
import { TIERS, entitlements, tierOf } from './licence.js';
import { DEFAULT_LIMITS, gate, meterState, periodOf } from './limits.js';
import { busyError } from './ai.js';
import { AI_DEFAULTS, isPaidPlan, quotaCheck } from '../../functions/aiCore.js';

const ON = { mode: 'on', free: { refChecks: 3, originality: 3, fullReview: 1 } };
const used = (id, count) => ({ [id]: { period: periodOf('month'), count } });

test('two tiers, and the account on the server wins over the device', () => {
  assert.equal(tierOf({}).id, 'free');
  assert.equal(tierOf({}).unlimited, false);
  const paid = tierOf({ account: { plan: 'paid' } });
  assert.equal(paid.id, 'paid');
  assert.equal(paid.unlimited, true);
  assert.equal(paid.source, 'account');
  assert.equal(TIERS.paid.unlimited, true);
  assert.equal(TIERS.free.unlimited, false);
  // A licence bought on the device still counts when the account says nothing.
  const device = tierOf({ account: { plan: 'free' }, licence: { plan: 'personal' } });
  assert.equal(device.unlimited, true);
  assert.equal(device.source, 'device');
  // An ended licence falls back to free, and says so.
  const ended = tierOf({ licence: { plan: 'personal', expires: '2020-01-01' } }, Date.now());
  assert.equal(ended.unlimited, false);
  assert.equal(ended.expired, true);
});

test('one gate decides a free use, and a paid account never meets it', () => {
  const full = gate('fullReview', { account: { plan: 'free' }, licence: {}, meters: used('fullReview', 1), config: ON });
  assert.equal(full.ok, false);
  assert.equal(full.reason, 'limit');
  assert.equal(full.meter.blocked, true);
  const paid = gate('fullReview', { account: { plan: 'paid' }, licence: {}, meters: used('fullReview', 99), config: ON });
  assert.equal(paid.ok, true);
  assert.equal(paid.reason, 'paid');
  assert.equal(paid.meter.blocked, false);
  assert.equal(paid.meter.shown, false, 'a paid account does not even draw the meter');
  // The beta default stops nobody.
  const preview = gate('fullReview', { account: { plan: 'free' }, licence: {}, meters: used('fullReview', 9), config: DEFAULT_LIMITS });
  assert.equal(preview.ok, true);
  // A meter still reports what is left for a free account.
  const left = meterState({ id: 'refChecks', meters: used('refChecks', 2), config: ON, paid: false });
  assert.equal(left.left, 1);
  assert.equal(left.blocked, false);
});

test('a paying account is unlimited on the server too, in the one place that counts', () => {
  // at the day's allowance, not at some literal that a change to the default
  // would silently move out from under the assertion
  const free = quotaCheck({ mine: AI_DEFAULTS.perUserDaily, all: 100 });
  assert.equal(free.ok, false);
  assert.equal(free.reason, 'mine');
  const paid = quotaCheck({ mine: 900, all: 5000, paid: true });
  assert.equal(paid.ok, true);
  assert.equal(paid.quota.unlimited, true);
  assert.equal(paid.quota.paid, true);
  assert.equal(paid.quota.limit, null);
  assert.equal(isPaidPlan({ plan: 'paid' }), true);
  assert.equal(isPaidPlan({ plan: 'personal' }), true);
  assert.equal(isPaidPlan({ plan: 'free' }), false);
  assert.equal(isPaidPlan(null), false);
});

test('the app says which cause kept it from answering, not just “busy”', () => {
  const at = Date.UTC(2026, 11, 18, 8, 30);
  const exhausted = busyError({ reason: { code: 'exhausted', retryAt: at, keys: [{ id: 'g' }] } });
  assert.match(exhausted.message, /used its free requests for today/);
  assert.match(exhausted.message, /\d{1,2}:\d{2}/, 'the time it comes back is named');
  assert.equal(exhausted.code, 'exhausted');
  assert.equal(exhausted.retryAt, at);
  assert.equal(exhausted.busy, true);
  const none = busyError({ reason: { code: 'no-keys' } });
  assert.match(none.message, /no key set up/);
  const refused = busyError({ reason: { code: 'rejected', retryAt: at } });
  assert.match(refused.message, /refused every key/);
  const cooling = busyError({ reason: { code: 'resting', retryAt: at } });
  assert.match(cooling.message, /resting for a moment/);
  const capped = busyError({ reason: { code: 'capped', retryAt: at } });
  assert.match(capped.message, /daily limit its owner set/);
  // Every cause has its own words: no two are the same message.
  const all = [exhausted, none, refused, cooling, capped].map((e) => e.message);
  assert.equal(new Set(all).size, all.length);
});

test('the plan screen still reads the old licence records', () => {
  const ent = entitlements({ plan: 'personal' });
  assert.equal(ent.plan.id, 'personal');
  assert.equal(ent.savedLimit, Infinity);
});
