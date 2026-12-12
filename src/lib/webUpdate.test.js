import test from 'node:test';
import assert from 'node:assert/strict';
import { isNewer, fetchLiveBuild, safeToReload } from './webUpdate.js';

test('isNewer only when the live build differs from a real running build', () => {
  assert.equal(isNewer('abc-1', 'abc-2'), true);
  assert.equal(isNewer('abc-1', 'abc-1'), false);
  assert.equal(isNewer('dev', 'abc-2'), false);
  assert.equal(isNewer('abc-1', null), false);
});

test('fetchLiveBuild reads the build id and survives failures', async () => {
  const ok = async () => ({ ok: true, json: async () => ({ build: 'x-9' }) });
  assert.equal(await fetchLiveBuild(ok), 'x-9');
  assert.equal(await fetchLiveBuild(async () => ({ ok: false })), null);
  assert.equal(await fetchLiveBuild(async () => { throw new Error('offline'); }), null);
  assert.equal(await fetchLiveBuild(async () => ({ ok: true, json: async () => '<html>' })), null);
});

test('safeToReload waits while the person is typing', () => {
  assert.equal(safeToReload({ activeElement: { tagName: 'BODY' } }), true);
  assert.equal(safeToReload({ activeElement: { tagName: 'TEXTAREA' } }), false);
  assert.equal(safeToReload({ activeElement: { tagName: 'DIV', isContentEditable: true } }), false);
  assert.equal(safeToReload({ activeElement: null }), true);
});
