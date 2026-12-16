import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shaped } from './store.js';

test('saved data keeps the shape pages expect (null, objects and empty slots from a sync)', () => {
  assert.deepEqual(shaped(null, []), []);
  assert.deepEqual(shaped(undefined, {}), {});
  assert.equal(shaped(null, null), null);
  assert.equal(shaped(undefined, undefined), undefined);
  assert.deepEqual(shaped({ a: 1 }, []), []);
  assert.deepEqual(shaped({}, []), []);
  assert.deepEqual(shaped({ 1: 'b', 0: 'a', 2: null }, []), ['a', 'b']);
  assert.deepEqual(shaped([null, { id: 1 }, undefined], []), [{ id: 1 }]);
  const list = [{ id: 1 }];
  assert.equal(shaped(list, []), list, 'a good list is handed back as it is');
  assert.deepEqual(shaped('x', {}), {});
  assert.deepEqual(shaped(5, {}), {});
  const obj = { lang: 'en' };
  assert.equal(shaped(obj, {}), obj);
  assert.equal(shaped(0, 0), 0);
  assert.equal(shaped(false, true), false);
  assert.equal(shaped('p1', null), 'p1');
});

test('clearing for another account removes every saved work, big values included, and keeps the device keys', async () => {
  // Like a browser's localStorage: the stored keys are its own properties.
  const ls = {};
  Object.defineProperties(ls, {
    getItem: { value: (k) => (Object.hasOwn(ls, k) ? ls[k] : null) },
    setItem: { value: (k, v) => { ls[k] = String(v); } },
    removeItem: { value: (k) => { delete ls[k]; } },
  });
  globalThis.localStorage = ls;
  const { setStore, getStore, clearAllExcept, storedKeys } = await import('./store.js');
  setStore('projects', [{ id: 'p1' }]);
  setStore('analysisHistory', [{ id: 'a' }]);
  setStore('settings', { lang: 'en' });
  ls['era:@big:manuscripts'] = '1';
  assert.ok(storedKeys().includes('manuscripts'));
  clearAllExcept(['settings']);
  assert.equal(getStore('projects', null), null);
  assert.equal(getStore('analysisHistory', null), null);
  assert.equal(Object.hasOwn(ls, 'era:@big:manuscripts'), false);
  assert.deepEqual(getStore('settings', {}), { lang: 'en' });
  delete globalThis.localStorage;
});
