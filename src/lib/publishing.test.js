import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cautionFlags, offField, qualityScore, sortJournals } from './publishing.js';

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

test('journals from DOAJ keep their ISSNs, and a long word list falls back to OR', async () => {
  const { searchJournals } = await import('./publishing.js');
  const row = (title, extra = {}) => ({ bibjson: { title, pissn: '1234-5678', eissn: '8765-4321', subject: [{ term: 'Pediatrics' }], keywords: ['infant feeding'], publisher: { name: 'P' }, apc: { has_apc: false }, ...extra } });
  const urls = [];
  global.fetch = async (url) => {
    urls.push(url);
    if (url.includes('openalex')) return { ok: true, json: async () => ({ results: [{ issn_l: '1234-5678', summary_stats: { '2yr_mean_citedness': 2.1, h_index: 40 }, works_count: 900 }] }) };
    if (url.includes('%20AND%20')) return { ok: true, json: async () => ({ results: [row('Child Feeding Journal'), row('Turkish Nursing', { subject: [{ term: 'Nursing' }], keywords: ['nurse'] })] }) };
    return { ok: true, json: async () => ({ results: [] }) };
  };
  const found = await searchJournals('infants feeding growth risk orphanage');
  delete global.fetch;
  assert.ok(urls.some((u) => u.includes('%20AND%20')), 'the words are searched as fields');
  assert.ok(urls.some((u) => u.includes('filter=issn:1234-5678|8765-4321')));
  assert.equal(found[0].title, 'Child Feeding Journal');
  assert.deepEqual(found[0].issns, ['1234-5678', '8765-4321']);
  assert.equal(found[0].hIndex, 40);
  assert.equal(cautionFlags(found[0]).includes('No ISSN found'), false);
});

test('search words become fields', async () => {
  const { fieldQuery } = await import('./publishing.js');
  const q = fieldQuery(['infants', 'feeding', 'growth', 'risk', 'orphanage']);
  assert.match(q, /^\(pediatric OR .*infant.*\) AND \(nutrition OR .*feeding.*\)$/);
  assert.equal(fieldQuery(['orphanage']), null);
});

test('an education or religion journal is off the field of a health search; health journals stay', () => {
  assert.equal(offField({ title: 'Child Education Journal', subjectsAll: ['Education', 'City population. Including children in cities, immigration'] }), true);
  assert.equal(offField({ title: 'Absorbent Mind', subjectsAll: ['Education', 'Psychology'] }), true);
  assert.equal(offField({ title: 'Journal of Human Growth and Development', subjectsAll: ['Social Sciences'] }), false);
  assert.equal(offField({ title: 'Journal of Pediatric Psychology', subjectsAll: ['Psychology', 'Pediatrics'] }), false);
  assert.equal(offField({ title: 'Artuklu Health', subjectsAll: ['Nursing'] }), false);
  assert.equal(offField({ title: 'BMC Medical Education', subjectsAll: ['Education', 'Medicine'] }), false);
});
