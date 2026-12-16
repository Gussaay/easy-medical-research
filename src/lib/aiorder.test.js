import test from 'node:test';
import assert from 'node:assert/strict';
import { isManagerAccount, moveProvider, parseOrder, serializeOrder, unavailable, usableOrder } from './aiorder.js';
import { aiConfig, isManager, mayUseAi, quotaCheck, sharedOrder } from '../../functions/aiCore.js';

test('old choices still read as an order', () => {
  assert.equal(serializeOrder(parseOrder(undefined)), 'shared,gemini,groq,-paid,-claude');
  assert.equal(serializeOrder(parseOrder('auto')), 'shared,gemini,groq,-paid,-claude');
  assert.equal(serializeOrder(parseOrder('groq')), 'groq,gemini,shared,-paid,-claude');
});

test('a saved order round-trips, switched-off ones kept, missing ones added at the end', () => {
  const items = parseOrder('claude,-groq,shared,bogus,shared');
  assert.deepEqual(items, [
    { id: 'claude', on: true }, { id: 'groq', on: false }, { id: 'shared', on: true }, { id: 'gemini', on: true }, { id: 'paid', on: false },
  ]);
  assert.equal(serializeOrder(items), 'claude,-groq,shared,gemini,-paid');
});

test('moving a provider', () => {
  const items = parseOrder('shared,gemini,groq,claude');
  assert.equal(serializeOrder(moveProvider(items, 'claude', -1)), 'shared,gemini,claude,groq,-paid');
  assert.equal(serializeOrder(moveProvider(items, 'shared', -1)), 'shared,gemini,groq,claude,-paid');
});

test('only usable providers are tried', () => {
  const researcher = { signedIn: true, owner: false, geminiKey: '', groqKey: 'gsk_x' };
  assert.deepEqual(usableOrder('claude,shared,gemini,groq', researcher), ['shared', 'groq']);
  assert.deepEqual(usableOrder('claude,shared,gemini,groq', { ...researcher, signedIn: false }), ['groq']);
  assert.deepEqual(usableOrder('claude,shared,-gemini,groq', { signedIn: true, owner: true, geminiKey: 'AIza' }), ['claude', 'shared']);
  assert.equal(unavailable('claude', { signedIn: true, owner: false }), 'managers-only');
  assert.equal(unavailable('paid', { signedIn: true, manager: false }), 'managers-only');
  assert.equal(unavailable('paid', { signedIn: true, manager: true }), '');
  // by default everyone, managers too, uses the app's free AI; paid and Claude wait to be switched on
  assert.deepEqual(usableOrder(undefined, { signedIn: true, manager: true }), ['shared']);
  assert.deepEqual(usableOrder('shared,paid,claude', { signedIn: true, manager: true }), ['shared', 'paid', 'claude']);
  assert.deepEqual(usableOrder('shared,paid,claude', { signedIn: true, manager: false }), ['shared']);
  assert.equal(isManagerAccount({ role: 'admin' }), true);
  assert.equal(isManagerAccount({ role: 'supervisor' }), false);
  assert.equal(isManagerAccount({ role: 'super_user', status: 'blocked' }), false);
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
  assert.equal(isManager('admin'), true);
  assert.equal(isManager('super_user'), true);
  assert.equal(isManager('supervisor'), false);
  assert.equal(isManager('user'), false);
});

test('library answers: the paid AI shows to managers only, and the free AI is the default (owner, 2026-12-16)', async () => {
  const { libraryTiers, libraryTier } = await import('./aiorder.js');
  // every user sees the free AI and their own key; only managers see the paid AI (owner, 2026-12-16)
  assert.deepEqual(libraryTiers({ role: 'user' }), [1, 0]);
  assert.deepEqual(libraryTiers(null), [1, 0]);
  assert.deepEqual(libraryTiers({ role: 'admin' }), [1, 0, 2]);
  assert.deepEqual(libraryTiers({ role: 'admin', status: 'blocked' }), [1, 0]);
  assert.equal(libraryTier(undefined, { role: 'user' }, true), 1);
  assert.equal(libraryTier(2, { role: 'user' }, true), 1);
  assert.equal(libraryTier(0, { role: 'user' }, false), 1);
  assert.equal(libraryTier(0, { role: 'user' }, true), 0);
  assert.equal(libraryTier(2, { role: 'super_user' }, false), 2);
});
