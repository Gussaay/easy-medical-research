// Consistency suite (developer review, 17 Dec 2026): the reference cache only adds coverage,
// and the originality verdict never says finished on thin coverage. Runs in CI before deploy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { refKey } from './sources.js';
import { originalityVerdict, thinCoverage } from './originalityverdict.js';

test('a reference keeps the same cache key however its DOI is written', () => {
  assert.equal(refKey({ doi: '10.1000/ABC.1' }), refKey({ doi: ' 10.1000/abc.1 ' }));
  assert.equal(refKey({ raw: 'Smith J. Growth in infants. Lancet 2020.' }), refKey({ raw: 'smith j  growth in infants, lancet 2020' }));
  assert.notEqual(refKey({ doi: '10.1000/abc.1' }), refKey({ doi: '10.1000/abc.2' }));
});

test('under half the references read is never a verdict', () => {
  assert.equal(thinCoverage({ refs: 69, abstracts: 7 }), true);
  const v = originalityVerdict({ index: 3, coverage: { refs: 69, abstracts: 7 } });
  assert.equal(v.judged, false);
  assert.equal(v.band, null);
  assert.match(v.shortEn, /Read 7 of 69/);
  assert.equal(originalityVerdict({ index: 3, coverage: { refs: 69, abstracts: 35 } }).judged, true);
});

import { trustReport } from './trustReport.js';

test('counter consistency: the submit line names every state, so its parts add up to the total', () => {
  const counts = { verified: 46, 'partially-verified': 4, mismatch: 14, 'no-index-record': 3, 'could-not-check': 2 };
  const line = trustReport({ verifyRun: { counts } }).items.find((i) => i.id === 'verified').value;
  const parts = [...line.matchAll(/(\d+) (?:verified|partly verified|mismatched|not found|other)/g)].map((m) => Number(m[1]));
  assert.equal(parts.reduce((a, b) => a + b, 0), 69);
  assert.match(line, /of 69$/);
});
