import test from 'node:test';
import assert from 'node:assert/strict';
import { originalityVerdict, thinCoverage, bandStep } from './originalityverdict.js';

test('2 full texts and 12 abstracts of 69: no band, says too few to judge (Dr Qusay, 16 Dec)', () => {
  const v = originalityVerdict({ index: 0.3, coverage: { refs: 69, full: 2, abstracts: 12 } });
  assert.equal(v.judged, false);
  assert.equal(v.band, null);
  assert.match(v.en, /Read 14 of 69 references, too few to judge/);
  assert.match(v.exactEn, /0\.3% overlap in the 14 that were read/);
  assert.doesNotMatch(v.en + v.shortEn, /\bLow\b/);
});

test('half or more read: the band is the headline and the figure is on demand (owner, 18 Dec 2026)', () => {
  const v = originalityVerdict({ index: 3, coverage: { refs: 69, full: 20, abstracts: 15 } });
  assert.equal(v.judged, true);
  assert.equal(v.band, 'Low');
  assert.equal(v.ar, 'تشابه منخفض');
  // The headline carries no percentage; the coverage beside it says what it rests on.
  assert.equal(v.en, 'Low similarity');
  assert.doesNotMatch(v.en, /%/);
  assert.equal(v.detailEn, '35 of 69 references read');
  assert.match(v.exactEn, /^3% similarity in checked sources/);
  assert.match(v.shortEn, /^Low · 35 of 69 read/);
});

test('three bands, as the owner set them: low, moderate, high', () => {
  const band = (index) => originalityVerdict({ index, coverage: { refs: 10, full: 10 } });
  assert.equal(band(0).band, 'Low');
  assert.equal(band(9.9).band, 'Low');
  assert.equal(band(10).band, 'Moderate');
  assert.equal(band(24.9).band, 'Moderate');
  assert.equal(band(25).band, 'High');
  assert.equal(band(60).band, 'High');
  assert.equal(band(24.9).bandAr, 'متوسط');
  assert.equal(band(60).bandAr, 'عالي');
  assert.equal(band(0).step, 0);
  assert.equal(band(12).step, 1);
  assert.equal(band(40).step, 2);
  assert.equal(bandStep(3), 0);
});

test('nothing read, or a list that could not be read: no band', () => {
  assert.equal(originalityVerdict({ index: 0, coverage: { refs: 0 } }).judged, false);
  assert.equal(originalityVerdict({ index: 0, coverage: { refs: 10 } }).judged, false);
  assert.equal(thinCoverage({ refs: 10, full: 5 }), false);
  assert.equal(thinCoverage({ refs: 10, full: 4 }), true);
});
