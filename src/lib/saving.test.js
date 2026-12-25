import test from 'node:test';
import assert from 'node:assert/strict';
import { syncKind } from './syncKind.js';
import { fromTap } from './working.js';

test('the saving sign says Saved while work goes up, and only trouble that lasts is shown', () => {
  const account = { uid: 'a' };
  const now = 1e9;
  assert.equal(syncKind({ account: null }), 'local');
  assert.equal(syncKind({ account, cloud: { busy: 1, lastSync: 5 }, waiting: 3, now }), 'saved');
  assert.equal(syncKind({ account, cloud: { state: 'loading' }, now }), 'saved');
  assert.equal(syncKind({ account, cloud: { lastSync: 5 }, now }), 'both');
  assert.equal(syncKind({ account, cloud: { lastSync: 5 }, online: false, now }), 'offline');
  assert.equal(syncKind({ account, cloud: { lastSync: 5, error: 'x', errorAt: now - 60_000 }, now }), 'both');
  assert.equal(syncKind({ account, cloud: { lastSync: 5, error: 'x', errorAt: now - 11 * 60_000 }, now }), 'error');
  assert.equal(syncKind({ account, cloud: { lastSync: 5 }, trouble: { at: 1 }, now }), 'full');
});

test('a request counts as work only when a tap asked for it', () => {
  assert.equal(fromTap('https://api.crossref.org/x', 1000, 900, 0, 0), true);
  assert.equal(fromTap('https://api.crossref.org/x', 6000, 900, 0, 0), false);
  assert.equal(fromTap('https://api.crossref.org/x', 6000, 900, 1, 0), true);
  assert.equal(fromTap('https://api.crossref.org/x', 90000, 900, 1, 0), false);
  assert.equal(fromTap('https://firestore.googleapis.com/x', 1000, 900, 0, 0), false);
});
