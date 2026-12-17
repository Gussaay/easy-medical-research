import { test } from 'node:test';
import assert from 'node:assert/strict';
import { uploadError, withLimit, isStaleApp } from './uploaderror.js';

test('an app update mid-upload says to reload', () => {
  const e = new TypeError('Failed to fetch dynamically imported module: https://x/assets/pdf-1.js');
  assert.match(uploadError(e), /updated while you worked/);
  assert.equal(isStaleApp(e), true);
});

test('a plain error keeps its own words, and an empty one still says something', () => {
  assert.equal(uploadError(new Error('That file has no rows of data.')), 'That file has no rows of data.');
  assert.match(uploadError(new Error('')), /did not go through/);
});

test('a read that hangs stops with a message', async () => {
  await assert.rejects(withLimit(new Promise(() => {}), 20), (e) => /too long/.test(uploadError(e)));
  assert.equal(await withLimit(Promise.resolve(5), 20), 5);
});
