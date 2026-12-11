import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chunk, cloudMessage, keyFields, mergeById, syncPlan } from './syncmerge.js';
import { assignableRoles, canManage, permissionsFor } from './permissions.js';

test('chunks join back to the same text', () => {
  const text = 'ab'.repeat(500);
  const parts = chunk(text, 300);
  assert.equal(parts.length, 4);
  assert.equal(parts.join(''), text);
  assert.deepEqual(chunk(''), ['']);
});

test('first link keeps both devices’ work, newer copy wins', () => {
  const local = [{ id: 'a', title: 'mine', updatedAt: 5 }, { id: 'b', title: 'only here' }];
  const cloud = [{ id: 'a', title: 'theirs', updatedAt: 9 }, { id: 'c', title: 'only there' }];
  const merged = mergeById(local, cloud);
  assert.deepEqual(merged.map((x) => x.id), ['a', 'b', 'c']);
  assert.equal(merged[0].title, 'theirs');
});

test('sync plan', () => {
  assert.equal(syncPlan({ localHasData: true }), 'push');
  assert.equal(syncPlan({ localHasData: false }), 'none');
  assert.equal(syncPlan({ localAt: 0, localHasData: true, cloudAt: 5 }), 'merge');
  assert.equal(syncPlan({ localAt: 0, localHasData: false, cloudAt: 5 }), 'pull');
  assert.equal(syncPlan({ localAt: 3, localHasData: true, cloudAt: 5 }), 'pull');
  assert.equal(syncPlan({ localAt: 9, localHasData: true, cloudAt: 5 }), 'push');
  assert.equal(syncPlan({ localAt: 5, localHasData: true, cloudAt: 5 }), 'none');
});

test('key fields and messages', () => {
  assert.deepEqual(keyFields({ geminiKey: 'g', groqKey: '', lang: 'ar', aiProvider: 'auto' }), { geminiKey: 'g', aiProvider: 'auto' });
  assert.match(cloudMessage({ code: 'auth/configuration-not-found' }), /not switched on/);
  assert.match(cloudMessage({ code: 'not-found', message: 'The database (default) does not exist' }), /not been created/);
  assert.equal(cloudMessage({ message: 'Firebase: Odd thing (auth/odd).' }), 'Odd thing');
});

test('permissions and who may manage whom', () => {
  assert.equal(permissionsFor(null).useAi, true);
  assert.equal(permissionsFor(null).cloudSync, false);
  assert.equal(permissionsFor({ role: 'user' }).viewAdmin, false);
  assert.equal(permissionsFor({ role: 'admin' }).manageUsers, true);
  assert.equal(permissionsFor({ role: 'admin' }).managePermissions, false);
  assert.equal(permissionsFor({ role: 'user', status: 'blocked' }).useAi, false);
  assert.equal(permissionsFor({ role: 'user' }, { user: { useAi: false } }).useAi, false);
  assert.equal(permissionsFor({ role: 'super_user' }, { super_user: { managePermissions: false } }).managePermissions, true);
  assert.deepEqual(assignableRoles('admin'), ['supervisor', 'user']);
  assert.equal(canManage({ uid: 1, role: 'admin' }, { uid: 2, role: 'admin' }), false);
  assert.equal(canManage({ uid: 1, role: 'admin' }, { uid: 2, role: 'user' }), true);
  assert.equal(canManage({ uid: 1, role: 'super_user' }, { uid: 1, role: 'user' }), false);
});
