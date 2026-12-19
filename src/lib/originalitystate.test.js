import test from 'node:test';
import assert from 'node:assert/strict';
import { originalityState } from './originalitystate.js';

test('a check in flight is running, whatever was saved before (tester, 1.0.175)', () => {
  assert.equal(originalityState({ saved: true, running: true }), 'running');
  assert.equal(originalityState({ saved: true, running: true, failure: true }), 'running');
  assert.equal(originalityState({ running: true }), 'running');
});

test('with nothing running, the saved record decides, then a stop, then waiting', () => {
  assert.equal(originalityState({ saved: true }), 'done');
  assert.equal(originalityState({ saved: true, failure: true }), 'done');
  assert.equal(originalityState({ failure: true }), 'stopped');
  assert.equal(originalityState({}), 'waiting');
  assert.equal(originalityState(), 'waiting');
});
