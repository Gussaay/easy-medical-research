import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chunk, cloudMessage, hasData, idsOf, keyFields, mergeById, pieceId, sigOf, syncPlan } from './syncmerge.js';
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
  // Nothing in the account yet.
  assert.equal(syncPlan({ localHasData: true }), 'push');
  assert.equal(syncPlan({ localHasData: false }), 'none');
  // First time this device links to an account that has work.
  assert.equal(syncPlan({ localHasData: true, cloudAt: 5 }), 'merge');
  assert.equal(syncPlan({ localHasData: false, cloudAt: 5 }), 'pull');
  // Account unchanged since this device last looked.
  assert.equal(syncPlan({ baseAt: 5, cloudAt: 5, dirty: true, localHasData: true }), 'push');
  assert.equal(syncPlan({ baseAt: 5, cloudAt: 5, localHasData: true }), 'none');
  // Another device saved since.
  assert.equal(syncPlan({ baseAt: 5, cloudAt: 9, localHasData: true }), 'pull');
  assert.equal(syncPlan({ baseAt: 5, cloudAt: 9, dirty: true, localHasData: true }), 'merge');
  // A phone whose clock runs behind still never overwrites newer work: only equality counts.
  assert.equal(syncPlan({ baseAt: 9, cloudAt: 5, localHasData: true }), 'pull');
});

test('phone and web both changed the projects list: both changes and both deletes survive', () => {
  const base = ['a', 'b', 'c'];
  // Phone renamed a, deleted b, added d. Web edited c, deleted a? no: web deleted nothing, added e.
  const phone = [{ id: 'a', name: 'A2', updated: 20 }, { id: 'c', name: 'C', updated: 1 }, { id: 'd', name: 'D' }];
  const web = [{ id: 'a', name: 'A', updated: 1 }, { id: 'b', name: 'B' }, { id: 'c', name: 'C2', updated: 30 }, { id: 'e', name: 'E' }];
  const merged = mergeById(phone, web, base);
  assert.deepEqual(merged.map((x) => x.id).sort(), ['a', 'c', 'd', 'e']);
  assert.equal(merged.find((x) => x.id === 'a').name, 'A2');
  assert.equal(merged.find((x) => x.id === 'c').name, 'C2');
  // Web deleted c while the phone did not touch it: it stays deleted.
  const merged2 = mergeById([{ id: 'a' }, { id: 'c' }], [{ id: 'a' }], ['a', 'c']);
  assert.deepEqual(merged2.map((x) => x.id), ['a']);
});

test('an item edited on only one side keeps that edit even with no edit time', () => {
  const agreed = [{ id: 'p', title: 'Draft', createdAt: 1 }];
  const stale = [{ id: 'p', title: 'Draft', createdAt: 1 }];
  const newer = [{ id: 'p', title: 'Draft, edited on the web', createdAt: 1 }];
  assert.equal(mergeById(stale, newer, ['p'], sigOf(agreed))[0].title, 'Draft, edited on the web');
  assert.equal(mergeById(newer, stale, ['p'], sigOf(agreed))[0].title, 'Draft, edited on the web');
});

test('values that are not lists keep this device\'s copy, unless it is empty', () => {
  assert.equal(mergeById('my text', 'their text'), 'my text');
  assert.equal(mergeById('', 'their text'), 'their text');
  assert.equal(mergeById(null, { a: 1 }).a, 1);
});

test('chunks never split a two-part character, and helpers', () => {
  const text = 'ab😀cd';
  const parts = chunk(text, 3);
  assert.equal(parts.join(''), text);
  assert.ok(parts.every((p) => !/[\ud800-\udbff]$/.test(p)));
  assert.equal(pieceId('projects', 12, 0), 'projects~12~0');
  assert.deepEqual(idsOf([{ id: 1 }, null, { x: 1 }]), ['1']);
  assert.equal(hasData([]), false);
  assert.equal(hasData({}), false);
  assert.equal(hasData('x'), true);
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

test('an old document with newer review progress never wins over a newer document', async () => {
  const { mergeById } = await import('./syncmerge.js');
  const newer = { id: 'p1', doc: { v: 'fourteen changes' }, history: ['a', 'b'], log: ['x'], docAt: 200, updatedAt: 200, review: { done: 3 } };
  const stale = { id: 'p1', doc: { v: 'sixty-one changes' }, history: ['a'], log: [], docAt: 100, updatedAt: 300, review: { done: 5 } };
  const [out] = mergeById([stale], [newer], ['p1'], { p1: 'base' });
  assert.equal(out.doc.v, 'fourteen changes');
  assert.deepEqual(out.history, ['a', 'b']);
  assert.equal(out.review.done, 5);
  const [out2] = mergeById([newer], [stale], ['p1'], { p1: 'base' });
  assert.equal(out2.doc.v, 'fourteen changes');
});
