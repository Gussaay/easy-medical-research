import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cautionFlags, qualityScore, sortJournals } from './publishing.js';

const journal = (over) => ({
  title: 'J', publisher: 'P', issns: ['1234-5678'], hasApc: true, apcUsd: 500,
  hasWaiver: false, weeks: 12, citedness: null, hIndex: null, worksCount: null,
  inDoaj: true, ...over,
});

test('quality score rewards citation signals', () => {
  assert.ok(qualityScore(journal({ citedness: 3, hIndex: 80 })) > qualityScore(journal({})));
});

test('sorting: free first, waiver first, fastest, quality', () => {
  const list = [
    journal({ title: 'Expensive', apcUsd: 2500, citedness: 4 }),
    journal({ title: 'Free', apcUsd: 0, hasApc: false, weeks: 20 }),
    journal({ title: 'Waiver', apcUsd: 900, hasWaiver: true, weeks: 6 }),
  ];
  assert.equal(sortJournals(list, 'price')[0].title, 'Free');
  assert.equal(sortJournals(list, 'waiver')[0].title, 'Waiver');
  assert.equal(sortJournals(list, 'fastest')[0].title, 'Waiver');
  assert.equal(sortJournals(list, 'quality')[0].title, 'Expensive');
});

test('caution flags catch predatory hallmarks', () => {
  const flags = cautionFlags(journal({ inDoaj: false, weeks: 1, issns: [], publisher: '' }));
  assert.ok(flags.length >= 3);
});
