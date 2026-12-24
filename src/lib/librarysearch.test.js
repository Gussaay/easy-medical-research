import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LIBRARY_ANSWERS_ON, groupBySource, libraryFirst, sourcesText } from './librarysearch.js';

test('written answers are on for testing (owner, 2026-12-16)', () => {
  assert.equal(LIBRARY_ANSWERS_ON, true);
});

test('passages are grouped under their paper, in the order the papers first appear', () => {
  const found = {
    library: 'child-core-v1-x',
    bestSim: 0.8,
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
  const r = groupBySource({ bestSim: 0.8, passages: [{ id: 'r1', paperId: 'REG-x', text: 'summary' }, { id: 'q1', paperId: 'Q', text: 'study' }], papers: { 'REG-x': { register: true }, Q: { title: 'Q' } } });
  assert.deepEqual(r.sources.map((s) => s.paperId), ['Q']);
  const fn = readFileSync(new URL('../../agent-functions/index.js', import.meta.url), 'utf8');
  assert.match(fn, /filter\(\(p\) => !lib\.papers\[p\.paperId\]\?\.register\)/);
});

test('a question the library does not match well gets no results, not the nearest passages', () => {
  const found = { bestSim: 0.6, passages: [{ id: 'a', paperId: 'A', text: 'pneumonia in children' }], papers: { A: { title: 'A', doi: '10.1/a' } } };
  const r = groupBySource(found);
  assert.equal(r.noEvidence, true);
  assert.deepEqual(r.sources, []);
  assert.equal(groupBySource({ ...found, bestSim: 0.74 }).noEvidence, false);
  assert.equal(groupBySource({ passages: found.passages, papers: found.papers }).noEvidence, true);
});

test('library first: library papers with a DOI lead, the web follows without repeats', () => {
  const lib = groupBySource({ bestSim: 0.8, passages: [{ id: 'a', paperId: 'A', text: 'x' }, { id: 'b', paperId: 'B', text: 'y' }], papers: { A: { title: 'A', doi: '10.1/A' }, B: { title: 'B' } } });
  const out = libraryFirst(lib, [{ id: 'w1', doi: '10.1/a' }, { id: 'w2', doi: '10.2/b' }, { id: 'w3' }]);
  assert.deepEqual(out.library.map((s) => s.paperId), ['A']);
  assert.deepEqual(out.web.map((p) => p.id), ['w2', 'w3']);
  assert.deepEqual(libraryFirst(groupBySource({ bestSim: 0.5, passages: lib.sources[0].passages.map((p) => ({ ...p, paperId: 'A' })), papers: { A: { doi: '10.1/A' } } }), [{ id: 'w' }]).library, []);
});

test('the app follows the floor the server used, and 0.74 only when none is named', () => {
  const found = { bestSim: 0.65, passages: [{ id: 'a', paperId: 'A', text: 'x', similarity: 0.65 }, { id: 'b', paperId: 'B', text: 'y', similarity: 0.57 }], papers: { A: { title: 'A' }, B: { title: 'B' } } };
  assert.deepEqual(groupBySource({ ...found, floor: 0.6 }).sources.map((s) => s.paperId), ['A']);
  assert.deepEqual(groupBySource({ ...found, floor: 0.55 }).sources.map((s) => s.paperId), ['A', 'B']);
  assert.equal(groupBySource(found).noEvidence, true);
  assert.equal(groupBySource({ ...found, floor: 0.6501 }).sources.length, 1); // the server rounds to 3 places
});
