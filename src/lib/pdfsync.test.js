// Round 19: a PDF read on one device can be read on the others, because its
// text ('readingDocs') goes to the account like projects and the library.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isSynced, SYNCED } from './cloud.js';
import { chunk, mergeById } from './syncmerge.js';

test('the text of uploaded PDFs is kept in the account', () => {
  assert.ok(SYNCED.includes('readingDocs'));
  assert.ok(isSynced('readingDocs'));
  // Fetched abstracts and free full texts can be fetched again anywhere, so they stay on the device.
  assert.equal(isSynced('readingText'), false);
});

test('a PDF added on the phone and one added on the computer both stay', () => {
  const phone = [{ id: 'a', name: 'Ali 2021.pdf', pages: ['p1', 'p2'], addedAt: 1 }];
  const computer = [{ id: 'b', name: 'Musa 2019.pdf', pages: ['x'], addedAt: 2 }];
  const both = mergeById(computer, phone, [], {});
  assert.deepEqual(both.map((d) => d.id).sort(), ['a', 'b']);
});

test('a PDF removed on one device is removed on the other', () => {
  const base = ['a', 'b'];
  const here = [{ id: 'a', pages: ['p'] }];
  const there = [{ id: 'a', pages: ['p'] }, { id: 'b', pages: ['q'] }];
  assert.deepEqual(mergeById(here, there, base).map((d) => d.id), ['a']);
});

test('a long PDF fits in the account in pieces within the rules limit', () => {
  const doc = { id: 'c', pages: Array.from({ length: 400 }, () => 'word '.repeat(800)) };
  const parts = chunk(JSON.stringify([doc]));
  assert.ok(parts.length > 1);
  assert.ok(parts.every((p) => p.length <= 300000));
  assert.equal(JSON.parse(parts.join(''))[0].pages.length, 400);
});
