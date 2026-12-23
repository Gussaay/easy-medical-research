import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeLibrary, yearBands, mismatches } from './libraryStats.js';

const papers = [
  { id: 'P1', title: 'A randomised trial', year: 2019, journal: 'Lancet', licence: 'cc-by', sourceClass: 'PRIMARY_STUDY', topic: 'pneumonia-ari', pubTypes: ['Randomized Controlled Trial'] },
  { id: 'P2', title: 'Growth review', year: 2021, journal: 'LANCET ', licence: 'cc-by-nc', sourceClass: 'SYSTEMATIC_REVIEW', topic: 'nutrition-growth', abstractOnly: true, servable: false },
  { id: 'G1', title: 'WHO pocket book', year: 2013, register: true, owner: 'WHO', licence: 'cc-by-nc-sa', sourceClass: 'GUIDELINE', topic: 'imnci' },
];
const passages = [
  { id: 'P1#1', paperId: 'P1', sectionType: 'methods', text: 'one two three' },
  { id: 'P1#2', paperId: 'P1', sectionType: 'results', text: 'four five' },
  { id: 'P2#1', paperId: 'P2', sectionType: 'abstract', text: 'six', servable: false },
  { id: 'G1#1', paperId: 'G1', sectionType: 'other', text: 'seven eight' },
];

test('counts papers, passages, vectors and every breakdown from the bundle', () => {
  const s = summarizeLibrary({ library: 'child-core-v1', papers, passages, index: { count: 4, model: 'embeddinggemma-300m', dims: 768 } });
  assert.equal(s.totals.papers, 3);
  assert.equal(s.totals.passages, 4);
  assert.equal(s.totals.vectors, 4);
  assert.equal(s.totals.servablePapers, 2);
  assert.equal(s.totals.servablePassages, 3);
  assert.equal(s.totals.abstractOnly, 1);
  assert.equal(s.totals.words, 8);
  assert.equal(s.totals.yearFrom, 2013);
  assert.equal(s.totals.yearTo, 2021);
  assert.deepEqual(s.topics.find((t) => t.k === 'pneumonia-ari'), { k: 'pneumonia-ari', n: 1, passages: 2 });
  assert.deepEqual(s.kind, [{ k: 'journal', n: 2 }, { k: 'register', n: 1 }]);
  assert.deepEqual(s.journals, [{ k: 'Lancet', n: 2 }]);
  assert.equal(s.evidence.find((e) => e.k === 'guideline').n, 1); // the register entry
  assert.equal(s.sourceClass.reduce((a, r) => a + r.n, 0), 3);
});

test('a paper in two topics counts in both; the totals still count it once', () => {
  const s = summarizeLibrary({ library: 'x', papers, passages, helpers: { topicsOf: (p) => (p.id === 'P1' ? ['imnci', 'pneumonia-ari'] : [p.topic]) } });
  assert.equal(s.topics.find((t) => t.k === 'imnci').n, 2);
  assert.equal(s.totals.papers, 3);
});

test('no index manifest means vectors are unknown, not zero', () => {
  assert.equal(summarizeLibrary({ library: 'x', papers, passages }).totals.vectors, null);
});

test('the stored document stays small: arrays of {k, n}, journals capped', () => {
  const many = Array.from({ length: 200 }, (_, i) => ({ id: `J${i}`, journal: `Journal ${i}`, year: 2000 + (i % 20) }));
  const s = summarizeLibrary({ library: 'x', papers: many, passages: [] });
  assert.equal(s.journals.length, 15);
  assert.equal(s.totals.journals, 200);
  assert.ok(JSON.stringify(s).length < 20000);
});

test('year bands and mismatch warnings', () => {
  assert.deepEqual(yearBands([{ k: '2013', n: 1 }, { k: '2014', n: 2 }, { k: '2021', n: 3 }, { k: 'unknown', n: 1 }]),
    [{ k: '2010–2014', n: 3 }, { k: '2020–2024', n: 3 }, { k: 'unknown', n: 1 }]);
  const s = summarizeLibrary({ library: 'x', papers, passages, index: { count: 3 }, live: { papers: 3, passages: 5 } });
  assert.deepEqual(mismatches(s).map((m) => m.field), ['passages', 'vectors']);
});
