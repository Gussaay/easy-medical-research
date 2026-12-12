import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeAccounts } from './adminStats.js';

const now = Date.parse('2026-12-12T12:00:00Z');
const d = (days) => now - days * 864e5;

test('the overview counts sign-ups, activity, roles and platforms', () => {
  const s = summarizeAccounts([
    { uid: 'a', role: 'super_user', createdAt: d(100), lastSeen: d(0.1), platform: 'web', usage: { aiCalls: 5 } },
    { uid: 'b', role: 'user', createdAt: d(3), lastSeen: d(2), platform: 'android', appVersion: '1.0.4 (12)' },
    { uid: 'c', role: 'odd', createdAt: d(20), lastSeen: d(40), status: 'blocked', usage: { aiCalls: 2 } },
  ], now);
  assert.equal(s.total, 3);
  assert.equal(s.newWeek, 1);
  assert.equal(s.newMonth, 2);
  assert.equal(s.activeDay, 1);
  assert.equal(s.activeWeek, 2);
  assert.equal(s.paused, 1);
  assert.equal(s.aiCalls, 7);
  assert.equal(s.aiUsers, 2);
  assert.deepEqual(s.platforms, { android: 1, web: 1, unknown: 1 });
  assert.deepEqual(s.versions, [{ version: '1.0.4 (12)', count: 1 }]);
  assert.deepEqual(s.roles, [{ id: 'super_user', count: 1 }, { id: 'user', count: 2 }]);
  assert.equal(s.signupDays.length, 30);
  assert.equal(s.signupDays.reduce((n, x) => n + x.count, 0), 2);
  assert.equal(s.newest[0].uid, 'b');
});

test('an empty list gives zeros', () => {
  const s = summarizeAccounts(null, now);
  assert.equal(s.total, 0);
  assert.equal(s.newest.length, 0);
});
