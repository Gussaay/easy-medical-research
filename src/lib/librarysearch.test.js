import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LIBRARY_ANSWERS_ON, groupBySource, sourcesText } from './librarysearch.js';

test('answers stay off in this release', () => {
  assert.equal(LIBRARY_ANSWERS_ON, false);
});

test('passages are grouped under their paper, in the order the papers first appear', () => {
  const found = {
    library: 'child-core-v1-x',
    passages: [
      { id: 'a1', paperId: 'A', section: 'Methods', text: 'first from A', sourceClass: 'PRIMARY_STUDY' },
      { id: 'b1', paperId: 'B', section: 'Recommendations', text: 'from B', sourceClass: 'GUIDELINE', effectiveDate: '2024-01', dateSource: 'version' },
      { id: 'a2', paperId: 'A', section: 'Results', text: 'second from A', sourceClass: 'PRIMARY_STUDY' },
      { id: 'a2', paperId: 'A', section: 'Results', text: 'second from A', sourceClass: 'PRIMARY_STUDY' },
      { id: 'c1', paperId: 'C', text: '   ' },
    ],
    papers: { A: { title: 'Paper A', journal: 'J', year: 2020, doi: '10.1/a' }, B: { title: 'Guide B', year: 2024, url: 'https://example.org/b' } },
  };
  const r = groupBySource(found);
  assert.equal(r.noEvidence, false);
  assert.deepEqual(r.sources.map((s) => s.paperId), ['A', 'B']);
  assert.deepEqual(r.sources[0].passages.map((p) => p.id), ['a1', 'a2']);
  assert.equal(r.sources[1].sourceClass, 'GUIDELINE');
  assert.equal(r.sources[1].dateSource, 'version');
  const t = sourcesText(r);
  assert.match(t, /1\. Paper A\. J, 2020\. https:\/\/doi\.org\/10\.1\/a/);
  assert.match(t, /2\. Guide B\. 2024\. https:\/\/example\.org\/b/);
});

test('nothing found is shown as no evidence', () => {
  assert.equal(groupBySource({ passages: [], papers: {} }).noEvidence, true);
  assert.equal(groupBySource().noEvidence, true);
});

test('the library screen writes no answer while answers are off', () => {
  const ui = readFileSync(new URL('../components/LibraryAsk.jsx', import.meta.url), 'utf8');
  const lib = readFileSync(new URL('./agent.js', import.meta.url), 'utf8');
  assert.match(ui, /LIBRARY_ANSWERS_ON \?/);
  assert.match(lib, /if \(!LIBRARY_ANSWERS_ON\)/);
});

test('register summaries are not shown until audited and approved', () => {
  const r = groupBySource({ passages: [{ id: 'r1', paperId: 'REG-x', text: 'summary' }, { id: 'q1', paperId: 'Q', text: 'study' }], papers: { 'REG-x': { register: true }, Q: { title: 'Q' } } });
  assert.deepEqual(r.sources.map((s) => s.paperId), ['Q']);
  const fn = readFileSync(new URL('../../agent-functions/index.js', import.meta.url), 'utf8');
  assert.match(fn, /filter\(\(p\) => !lib\.papers\[p\.paperId\]\?\.register\)/);
});
