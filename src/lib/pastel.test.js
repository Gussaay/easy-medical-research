import test from 'node:test';
import assert from 'node:assert/strict';
import { PASTELS, pastel } from './pastel.js';

test('pastel bands go in order and wrap round', () => {
  assert.equal(pastel(0), '#cfe2f5');
  assert.equal(pastel(1), '#ddebf7');
  assert.equal(pastel(PASTELS.length), '#cfe2f5');
});

test('a block with a name always gets the same band', () => {
  assert.equal(pastel('originality'), pastel('originality'));
  assert.ok(PASTELS.includes(pastel('health')));
});
