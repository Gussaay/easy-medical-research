import test from 'node:test';
import assert from 'node:assert/strict';
import { BAND, pastel } from './pastel.js';

test('every block band is the one blue of the theme', () => {
  assert.equal(pastel(0), BAND);
  assert.equal(pastel(5), BAND);
  assert.equal(pastel('originality'), BAND);
});
