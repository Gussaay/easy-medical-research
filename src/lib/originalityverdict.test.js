import test from 'node:test';
import assert from 'node:assert/strict';
import { originalityVerdict, thinCoverage } from './originalityverdict.js';

test('2 full texts and 12 abstracts of 69: no band, says too few to judge (Dr Qusay, 16 Dec)', () => {
  const v = originalityVerdict({ index: 0.3, coverage: { refs: 69, full: 2, abstracts: 12 } });
  assert.equal(v.judged, false);
  assert.equal(v.band, null);
  assert.match(v.en, /Read 14 of 69 references, too few to judge/);
  assert.match(v.overlapEn, /0\.3% overlap in the 14 that were read/);
  assert.doesNotMatch(v.en + v.shortEn, /\bLow\b/);
});

test('half or more read: the band is given with the coverage beside it', () => {
  const v = originalityVerdict({ index: 3, coverage: { refs: 69, full: 20, abstracts: 15 } });
  assert.equal(v.judged, true);
  assert.equal(v.band, 'Low');
  assert.match(v.en, /Low: 3% similarity, with 35 of 69 references read/);
});

test('nothing read, or a list that could not be read: no band', () => {
  assert.equal(originalityVerdict({ index: 0, coverage: { refs: 0 } }).judged, false);
  assert.equal(originalityVerdict({ index: 0, coverage: { refs: 10 } }).judged, false);
  assert.equal(thinCoverage({ refs: 10, full: 5 }), false);
  assert.equal(thinCoverage({ refs: 10, full: 4 }), true);
});
