import test from 'node:test';
import assert from 'node:assert/strict';
import { guessParts, refSuggestion, captureReferences } from './refs.js';
import { getStore } from './store.js';
import { newDoc, applyFix, docText } from './tracked.js';

test('guessParts reads a Vancouver reference', () => {
  const g = guessParts('Black RE, Victora CG, Walker SP, et al. Maternal and child undernutrition and overweight. Lancet. 2013;382(9890):427-51.');
  assert.equal(g.authors[0].family, 'Black');
  assert.equal(g.authors[0].given, 'RE');
  assert.equal(g.title, 'Maternal and child undernutrition and overweight');
  assert.equal(g.journal, 'Lancet');
});

test('suggestions say what to do for each state', () => {
  const rec = { title: 'Maternal and child undernutrition', authors: [{ family: 'Black', given: 'Robert E' }], year: 2013, journal: 'The Lancet', volume: '382', issue: '9890', pages: '427-451', doi: '10.1016/s0140-6736(13)60937-x', titleMatched: true };
  const mis = refSuggestion({ state: 'mismatch', record: rec, fields: [{ name: 'Year', draft: 2012, index: 2013, result: 'differ' }] });
  assert.equal(mis.action, 'use');
  assert.match(mis.corrected, /Black RE\. Maternal and child undernutrition\. The Lancet\. 2013;382\(9890\):427.451/);
  assert.deepEqual(mis.lines, ['Year: 2012 → 2013']);
  assert.equal(refSuggestion({ state: 'mismatch', record: { ...rec, titleMatched: false } }).action, 'search');
  assert.equal(refSuggestion({ state: 'no-index-record' }).action, 'search');
  assert.equal(refSuggestion({ state: 'could-not-check' }).action, 'recheck');
});

test('references are saved to the library under the project', () => {
  globalThis.localStorage = globalThis.localStorage || { store: {}, getItem(k) { return this.store[k] ?? null; }, setItem(k, v) { this.store[k] = String(v); }, removeItem(k) { delete this.store[k]; } };
  captureReferences('p1', [{ number: 1, raw: 'Smith J. A study of growth. BMJ. 2020;1:1-2.', state: 'no-index-record', year: 2020 }]);
  captureReferences('p1', [{ number: 1, raw: 'Smith J. A study of growth. BMJ. 2020;1:1-2.', state: 'no-index-record', year: 2020 }, { number: 2, raw: 'Ali A. Another. Lancet. 2019.', state: 'could-not-check', year: 2019 }]);
  const lib = getStore('library', []);
  assert.equal(lib.length, 2);
  assert.equal(lib[0].projectId, 'p1');
  assert.deepEqual(lib[0].tags, ['From my paper']);
  assert.equal(lib[0].title, 'A study of growth');
});

test('the date a reference was checked travels with it into the library', () => {
  globalThis.localStorage = globalThis.localStorage || { store: {}, getItem(k) { return this.store[k] ?? null; }, setItem(k, v) { this.store[k] = String(v); }, removeItem(k) { delete this.store[k]; } };
  const checkedAt = '2026-12-17T09:30:00Z';
  captureReferences('p3', [{ number: 1, raw: 'Smith J. Growth. BMJ. 2020;1:1-2.', state: 'verified', checkedAt, year: 2020 }]);
  const item = getStore('library', []).find((p) => p.id === 'ref:p3:1');
  // The Library says "checked 17 Dec · kept from that check" from this, and can check it again.
  assert.equal(item.refCheckedAt, checkedAt);
  assert.equal(item.refState, 'verified');
});

test('two references with the same number both reach the library', () => {
  captureReferences('p2', [
    { number: 7, raw: 'Smith J. One paper. BMJ. 2020.', year: 2020 },
    { number: 7, raw: 'Jones K. Another paper. Lancet. 2021.', year: 2021 },
    { number: 8, raw: 'Ali A. Third. JAMA. 2019.', year: 2019 },
  ]);
  const mine = getStore('library', []).filter((p) => p.projectId === 'p2');
  assert.equal(mine.length, 3);
  assert.equal(new Set(mine.map((p) => p.id)).size, 3);
});

test('a reference split over lines is replaced as one tracked change', () => {
  const text = 'Title\nIntroduction\nSome text here.\nReferences\n1. Black RE, Victora CG. Maternal and child\nundernutrition. Lancet. 2012;382:427-51.\n2. Other A. Next one. BMJ. 2020.';
  let doc = newDoc(text, { lines: true });
  const r = applyFix(doc, { kind: 'reference', number: 1, raw: 'Black RE, Victora CG. Maternal and child undernutrition. Lancet. 2012;382:427-51.', text: 'Black RE. Maternal and child undernutrition. Lancet. 2013;382:427-51.' });
  const out = docText(r.doc);
  assert.match(out, /1\. Black RE\. Maternal and child undernutrition\. Lancet\. 2013/);
  assert.doesNotMatch(out, /undernutrition\. Lancet\. 2012/);
  assert.match(out, /2\. Other A\./);
});

test('imported references: a short title is a flag, a missing match keeps it out of suggestions', async () => {
  const { titleLooksBroken, citeCheck } = await import('./refs.js');
  assert.equal(titleLooksBroken('Am'), true);
  assert.equal(titleLooksBroken('2012. pp'), true);
  assert.equal(titleLooksBroken('Revised WHO classification and treatment of pneumonia in children'), false);
  assert.deepEqual(citeCheck({ id: 'ref:p:1', title: 'Am', refState: 'unchecked' }), { ok: false, flags: ['short-title', 'not-matched'] });
  // matched to its source record: suggested, even with a one-word title, which stays flagged
  assert.deepEqual(citeCheck({ id: 'ref:p:2', title: 'Pneumonia', refState: 'verified' }), { ok: true, flags: ['short-title'] });
  assert.deepEqual(citeCheck({ id: 'ref:p:3', title: 'Zinc for diarrhoea in children', refState: 'partially-verified' }), { ok: false, flags: ['partly-matched'] });
  // saved from a database search, with its record
  assert.equal(citeCheck({ id: 'pmid:1', title: 'Zinc for diarrhoea in children' }).ok, true);
});

test('the same paper uploaded again reuses the copies it left in the library', async () => {
  const { setStore } = await import('./store.js');
  const list = [
    { number: 1, raw: 'Smith J. A study of growth in infants. BMJ. 2020;1:1-2.', state: 'verified', year: 2020 },
    { number: 2, raw: 'Ali A. Feeding in the first months. Lancet. 2019;3:4-5.', state: 'verified', year: 2019 },
  ];
  setStore('library', []);
  setStore('projects', [{ id: 'live' }, { id: 'one' }]);
  captureReferences('live', list);
  captureReferences('one', list);
  // The first project is deleted and its papers are kept, twice over.
  const unfiled = getStore('library', []).map((p) => (p.projectId === 'one' ? { ...p, projectId: null, note: p.refNumber === 1 ? 'mine' : '' } : p));
  setStore('library', [...unfiled, { ...unfiled.find((p) => p.id === 'ref:one:1'), id: 'ref:older:1', note: 'older' }]);
  setStore('projects', [{ id: 'live' }, { id: 'two' }], { removed: 'one' });
  captureReferences('two', list);
  const lib = getStore('library', []);
  assert.equal(lib.length, 4, 'two for the live project, two for this one, none left over');
  assert.equal(lib.filter((p) => p.projectId === 'live').length, 2, 'another project keeps its own');
  const first = lib.find((p) => p.id === 'ref:two:1');
  assert.equal(first.projectId, 'two');
  assert.match(first.note, /mine/);
  assert.match(first.note, /older/);
  captureReferences('two', list);
  assert.equal(getStore('library', []).length, 4);
  setStore('projects', []);
});
