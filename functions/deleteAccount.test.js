import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RECENT_SIGN_IN_SECONDS, signedInRecently } from './deleteAccount.js';

test('deleting needs a sign-in from the last half hour', () => {
  const now = 1_800_000_000;
  assert.equal(signedInRecently(now - 60, now), true);
  assert.equal(signedInRecently(now - RECENT_SIGN_IN_SECONDS, now), true);
  assert.equal(signedInRecently(now - RECENT_SIGN_IN_SECONDS - 1, now), false);
  assert.equal(signedInRecently(undefined, now), false);
});
