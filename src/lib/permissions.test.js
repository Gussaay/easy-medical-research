import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanOverrides, permissionsFor } from './permissions.js';

test('one person can be given or refused a permission on top of their role', () => {
  assert.equal(permissionsFor({ role: 'user', permissions: { supervise: true } }).supervise, true);
  assert.equal(permissionsFor({ role: 'user', permissions: { useAi: false } }).useAi, false);
  assert.equal(permissionsFor({ role: 'supervisor', permissions: { supervise: false } }).supervise, false);
});

test('personal changes never reach the admin permissions', () => {
  assert.deepEqual(cleanOverrides({ viewAdmin: true, manageUsers: true, useAi: 'yes', cloudSync: false }), { cloudSync: false });
  assert.equal(permissionsFor({ role: 'user', permissions: { viewAdmin: true } }).viewAdmin, false);
});

test('a paused account and a super user ignore personal changes', () => {
  assert.equal(permissionsFor({ role: 'user', status: 'blocked', permissions: { useAi: true } }).useAi, false);
  assert.equal(permissionsFor({ role: 'super_user', permissions: { useAi: false } }).useAi, true);
});
