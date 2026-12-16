import test from 'node:test';
import assert from 'node:assert/strict';
import { applyGone, removedIds, unionGone, GONE_DAYS } from './syncmerge.js';

const DAY = 86_400_000;

test('a deleted project does not come back from a device that still has it (owner retest, 2026-12-16)', () => {
  const before = [{ id: 'p1', updated: 100 }, { id: 'p2', updated: 100 }];
  const after = [{ id: 'p2', updated: 100 }];
  const gone = removedIds(before, after);
  assert.deepEqual(gone, ['p1']);
  const notes = unionGone({}, { projects: { p1: 1000 } }, 2000);
  // an older phone sends the list back with p1 in it
  const back = applyGone([{ id: 'p1', updated: 100 }, { id: 'p2', updated: 100 }], notes.projects);
  assert.deepEqual(back.value.map((p) => p.id), ['p2']);
  assert.equal(back.dropped, 1);
});

test('an item saved again after its delete stays', () => {
  const r = applyGone([{ id: 'x', savedAt: 5000 }], { x: 1000 });
  assert.equal(r.dropped, 0);
  assert.deepEqual(r.revived, ['x']);
});

test('items with no edit time are dropped when deleted', () => {
  const r = applyGone([{ id: 'x' }, { id: 'y' }], { x: 1000 });
  assert.deepEqual(r.value.map((p) => p.id), ['y']);
});

test('delete notes keep the later time and forget very old ones', () => {
  const now = 1_000 * DAY;
  const u = unionGone({ library: { a: now - DAY, b: now - (GONE_DAYS + 1) * DAY } }, { library: { a: now - 2 * DAY, c: now } }, now);
  assert.deepEqual(u, { library: { a: now - DAY, c: now } });
});

test('no notes changes nothing', () => {
  const list = [{ id: 'a' }];
  assert.equal(applyGone(list, {}).value, list);
  assert.equal(applyGone('text', { a: 1 }).value, 'text');
});

test('deletes can be read from lists of ids too', () => {
  assert.deepEqual(removedIds(['a', 'b', 'c'], [{ id: 'b' }]), ['a', 'c']);
  assert.deepEqual(removedIds(undefined, []), []);
});

test('delete notes always fit in one account document', () => {
  const many = {};
  for (let k = 0; k < 13; k += 1) {
    many[`key${k}`] = {};
    for (let i = 0; i < 1500; i += 1) many[`key${k}`][`id-${k}-${i}-abcdefghijklmnop`] = 1_000_000 + i;
  }
  const u = unionGone(many, {}, 1_000_000);
  assert.ok(JSON.stringify(u).length <= 280_000);
  assert.ok(Object.keys(u.key0).length > 100);
});

test('a delete holds against an edit time from a clock running ahead (review 1.0.55)', () => {
  const now = 1_000_000_000;
  const ahead = applyGone([{ id: 'x', savedAt: now + 3 * 3_600_000 }], { x: now - 1000 }, now);
  assert.equal(ahead.dropped, 1);
  assert.deepEqual(ahead.value, []);
  const savedAgain = applyGone([{ id: 'x', savedAt: now - 10 }], { x: now - 1000 }, now);
  assert.deepEqual(savedAgain.revived, ['x']);
});
