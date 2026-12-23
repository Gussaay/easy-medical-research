import test from 'node:test';
import assert from 'node:assert/strict';
import { searchHealth, seconds } from './searchhealth.js';

test('days are added up, and days from before the timings do not distort the averages', () => {
  const h = searchHealth([
    { day: '2026-12-24', searches: 4, searchesEmpty: 1, timed: 4, msTotal: 8000, searchCacheHits: 2, ms_embed: 600, ms_retrieve: 200, latSlow: 1, coldStarts: 1 },
    { day: '2026-12-22', searches: 6, searchesEmpty: 4 },
  ]);
  assert.deepEqual(h.rows.map((r) => r.day), ['2026-12-22', '2026-12-24']);
  assert.equal(h.emptyShare, 50);
  assert.equal(h.meanMs, 2000);
  assert.equal(h.embedMs, 300);
  assert.equal(h.cachedShare, 50);
  assert.equal(h.slowShare, 25);
});

test('no searches yet: nothing is divided by zero', () => {
  const h = searchHealth([]);
  assert.equal(h.emptyShare, null); assert.equal(h.meanMs, null); assert.equal(h.embedMs, null);
  assert.equal(seconds(null), '–'); assert.equal(seconds(240), '240 ms'); assert.equal(seconds(26500), '26.5 s');
});
