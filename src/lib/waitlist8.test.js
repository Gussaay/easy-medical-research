import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ASK_SOURCES, readSources } from './sourceToggles.js';
import { titleWords, learnWeights, rankFeed } from './feedRank.js';
import { outliersOf, sensitivity, outlierReport } from './outliers.js';
import { tableMarkdown } from './reading.js';

test('source toggles: all four sources on by default', () => {
  assert.deepEqual(readSources(), ASK_SOURCES.map((s) => s.id));
});

test('interest feed: relevant words move a paper up, not relevant moves it to the end', () => {
  assert.deepEqual(titleWords('Zinc for diarrhoea in children: a trial'), ['zinc', 'diarrhoea']);
  const fb = { a: { v: 1, words: ['zinc'] }, b: { v: -1, words: ['adults'] } };
  assert.deepEqual(learnWeights(fb), { zinc: 1, adults: -1 });
  const items = [{ title: 'Vitamin A in adults', year: 2026 }, { title: 'Oral zinc in malnutrition', year: 2025 }, { title: 'b', year: 2026 }];
  const out = rankFeed(items, { ...fb, b: { v: -1, words: [] } }, (p) => p.title);
  assert.equal(out[0].title, 'Oral zinc in malnutrition');
  assert.equal(out[out.length - 1].title, 'b');
});

test('guided outliers: IQR fences, primary drops only errors, sensitivity drops all flagged', () => {
  const vals = [10, 11, 12, 12, 13, 13, 14, 15, 60, -20];
  const ds = { id: 'd', records: vals.map((v) => ({ values: { w: v } })) };
  const o = outliersOf(ds, 'w');
  assert.equal(o.enough, true);
  assert.deepEqual(o.items.map((x) => x.row), [9, 10]);
  const s = sensitivity(ds, 'w', { 9: { kind: 'error' }, 10: { kind: 'real' } });
  assert.equal(s.all.n, 10); assert.equal(s.primary.n, 9); assert.equal(s.withoutFlagged.n, 8);
  assert.equal(s.leftOut, 1);
  const md = outlierReport(ds, 'w', 'Weight', { 9: { kind: 'error', reason: 'typed 60 for 16' } });
  assert.match(md, /\| 9 \| 60 \| Impossible/);
  assert.match(md, /Not yet decided/);
  assert.match(md, /No value was deleted/);
  assert.equal(outliersOf({ records: [{ values: { w: 1 } }] }, 'w').enough, false);
});

test('extraction table: Word version keeps the quotes under the table', () => {
  const t = { question: 'Zinc?', columns: [{ id: 'pop', en: 'Population', ar: 'المجتمع' }], rows: [{ cite: 'Ali 2020', year: 2020, rel: 'Yes', cells: { pop: { value: 'children under 5', quote: 'children aged 6-59 months', page: 3 } } }] };
  const md = tableMarkdown(t);
  assert.match(md, /\| Paper \| Year \| Answers \| Population \|/);
  assert.match(md, /### Ali 2020/);
  assert.match(md, /"children aged 6-59 months"/);
});

import { variableQueries, mergeTagged, axisOf, previousStudiesMarkdown } from './previousStudies.js';
test('previous studies: variable queries, axis tags and grouped references', () => {
  const qs = variableQueries({ v1: 'zinc', v2: 'diarrhoea', population: 'children Sudan' });
  assert.deepEqual(qs.map((x) => x.query), ['zinc diarrhoea children Sudan', 'zinc children Sudan', 'diarrhoea children Sudan']);
  assert.deepEqual(variableQueries({ v1: 'zinc' }).map((x) => x.id), ['v1']);
  const m = mergeTagged([
    { id: 'v1', papers: [{ id: 'a', doi: '10.1/A', title: 'A', year: 2020 }, { id: 'b', title: 'B', year: 2024 }] },
    { id: 'v2', papers: [{ id: 'a2', doi: '10.1/a', title: 'A', year: 2020 }] },
  ]);
  assert.equal(m.length, 2);
  assert.equal(m[0].title, 'A'); assert.equal(axisOf(m[0]), 'both'); assert.equal(axisOf(m[1]), 'v1');
  const md = previousStudiesMarkdown(m, { v1: 'zinc', v2: 'diarrhoea', population: '', format: (p) => p.title });
  assert.match(md, /## Studies on zinc and diarrhoea together\n\n1\. A/);
  assert.match(md, /## Studies on zinc\n\n1\. B/);
  assert.doesNotMatch(md, /## Studies on diarrhoea\n/);
});
