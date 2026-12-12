import test from 'node:test';
import assert from 'node:assert/strict';
import { moveProvider, parseOrder, serializeOrder, unavailable, usableOrder } from './aiorder.js';
import { aiConfig, mayUseAi, quotaCheck, sharedOrder } from '../../functions/aiCore.js';

test('old choices still read as an order', () => {
  assert.deepEqual(parseOrder(undefined).map((i) => i.id), ['gemini', 'groq', 'shared', 'claude']);
  assert.deepEqual(parseOrder('auto').map((i) => i.id), ['gemini', 'groq', 'shared', 'claude']);
  assert.deepEqual(parseOrder('groq').map((i) => i.id), ['groq', 'gemini', 'shared', 'claude']);
});

test('a saved order round-trips, switched-off ones kept, missing ones added at the end', () => {
  const items = parseOrder('claude,-groq,shared,bogus,shared');
  assert.deepEqual(items, [
    { id: 'claude', on: true }, { id: 'groq', on: false }, { id: 'shared', on: true }, { id: 'gemini', on: true },
  ]);
  assert.equal(serializeOrder(items), 'claude,-groq,shared,gemini');
});

test('moving a provider', () => {
  const items = parseOrder('shared,gemini,groq,claude');
  assert.equal(serializeOrder(moveProvider(items, 'claude', -1)), 'shared,gemini,claude,groq');
  assert.equal(serializeOrder(moveProvider(items, 'shared', -1)), 'shared,gemini,groq,claude');
});

test('only usable providers are tried', () => {
  const researcher = { signedIn: true, owner: false, geminiKey: '', groqKey: 'gsk_x' };
  assert.deepEqual(usableOrder('claude,shared,gemini,groq', researcher), ['shared', 'groq']);
  assert.deepEqual(usableOrder('claude,shared,gemini,groq', { ...researcher, signedIn: false }), ['groq']);
  assert.deepEqual(usableOrder('claude,shared,-gemini,groq', { signedIn: true, owner: true, geminiKey: 'AIza' }), ['claude', 'shared']);
  assert.equal(unavailable('claude', { signedIn: true, owner: false }), 'owner-only');
  assert.equal(unavailable('shared', { signedIn: true, sharedOff: true }), 'off');
});

test('the shared allowance', () => {
  const cfg = aiConfig({ perUserDaily: 2, dailyPool: 10, sharedOn: false, junk: 5, longPromptChars: -1 });
  assert.equal(cfg.sharedOn, false);
  assert.equal(cfg.perUserDaily, 2);
  assert.equal(cfg.longPromptChars, 24000);
  assert.equal(quotaCheck({ mine: 1, all: 3, cfg }).ok, true);
  assert.deepEqual(quotaCheck({ mine: 2, all: 3, cfg }), { ok: false, reason: 'mine', quota: { unlimited: false, limit: 2, used: 2, left: 0 } });
  assert.equal(quotaCheck({ mine: 50, all: 3, staff: true, cfg }).ok, true);
  assert.equal(quotaCheck({ mine: 0, all: 10, staff: true, cfg }).reason, 'pool');
  assert.deepEqual(sharedOrder(100), ['groq', 'gemini']);
  assert.deepEqual(sharedOrder(50000), ['gemini', 'groq']);
});

test('who may use the AI on the server', () => {
  assert.equal(mayUseAi(null), false);
  assert.equal(mayUseAi({ role: 'user', status: 'active' }), true);
  assert.equal(mayUseAi({ role: 'user', status: 'blocked' }), false);
  assert.equal(mayUseAi({ role: 'user' }, { user: { useAi: false } }), false);
  assert.equal(mayUseAi({ role: 'super_user', status: 'blocked' }, { super_user: { useAi: false } }), true);
});
