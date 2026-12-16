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
