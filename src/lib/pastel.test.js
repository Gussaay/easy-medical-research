import test from 'node:test';
import assert from 'node:assert/strict';
import { PASTELS, pastel } from './pastel.js';

test('pastel bands go in order and wrap round', () => {
  assert.equal(pastel(0), '#ffd166');
  assert.equal(pastel(1), '#9ad7e8');
  assert.equal(pastel(PASTELS.length), '#ffd166');
});

test('a block with a name always gets the same band', () => {
  assert.equal(pastel('originality'), pastel('originality'));
  assert.ok(PASTELS.includes(pastel('health')));
});
