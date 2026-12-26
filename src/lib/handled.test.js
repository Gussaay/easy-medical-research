import test from 'node:test';
import assert from 'node:assert/strict';
import { newDoc, docText } from './tracked.js';
import { addOne } from './addfinding.js';
import { flatText, recheck, reword, rowOf, rowsIn, rowsNow, stands, takeBack, withRows } from './handled.js';

const TEXT = 'Introduction\nMany child missed school in the wet season. Boys was absent more often than girls.\n\nMethods\nWe asked 120 parents.';
const f = { id: 'rule:a', line: 'writing', kind: 'rule', en: 'Usage and spelling', ar: 'الإملاء', quote: 'Many child missed school in the wet season.', fix: { kind: 'replace', find: 'Many child missed school in the wet season.', text: 'Many children missed school in the wet season.' } };
const g = { id: 'rule:b', line: 'writing', kind: 'rule', en: 'Usage and spelling', ar: 'الإملاء', quote: 'Boys was absent more often than girls.', fix: { kind: 'replace', find: 'Boys was absent more often than girls.', text: 'Boys were absent more often than girls.' } };

test('two suggestions in one paragraph can each be taken back alone, in any order', () => {
  let doc = newDoc(TEXT);
  const a = addOne(doc, f); doc = a.doc;
  const b = addOne(doc, g); doc = b.doc;
  const row = rowOf(f, { words: a.words, steps: ['s1'] });
  assert.equal(row.single, true);
  const back = docText(takeBack(doc, row));
  assert.match(back, /Many child missed/);
  assert.match(back, /Boys were absent/);
  assert.throws(() => takeBack(takeBack(doc, row), row), /changed since/);
});

test('the words of a row can be changed again, and a new text can be taken out', () => {
  const doc = newDoc(TEXT);
  const a = addOne(doc, f);
  const row = rowOf(f, { words: a.words });
  const next = reword(a.doc, row, 'Most children missed school in the wet season.');
  assert.match(docText(next), /Most children missed/);
  const add = { id: 'item:x', line: 'methods', kind: 'item', en: 'Study size', quote: '', fix: { kind: 'append', section: 'methods', text: 'All parents of one class were asked.' } };
  const b = addOne(doc, add);
  assert.equal(docText(takeBack(b.doc, rowOf(add, { words: b.words }))), docText(doc));
});

test('a change made of several places is undone by its steps only', () => {
  const many = { id: 'use:x', line: 'writing', kind: 'use', en: 'One form', fix: { kind: 'many', list: [{ kind: 'replace', find: 'a', text: 'b' }, { kind: 'replace', find: 'c', text: 'd' }] } };
  assert.equal(rowOf(many, { words: '' }).single, false);
  assert.throws(() => takeBack(newDoc(TEXT), rowOf(many, {})), /editor/);
});

test('a row undone in the editor leaves the list, and one still in the text stays', () => {
  const a = addOne(newDoc(TEXT), f);
  const row = rowOf(f, { words: a.words, steps: ['s1'] });
  assert.equal(rowsNow([row], new Set(['s1']), '').length, 1);
  assert.equal(rowsNow([row], new Set(), flatText(docText(a.doc))).length, 1);
  assert.equal(rowsNow([row], new Set(), flatText(TEXT)).length, 0);
  assert.equal(stands(row, flatText(TEXT)), false);
});

test('checking again names what the check finds in those words now', () => {
  const row = rowOf(f, { words: 'Many children missed school in the wet season.' });
  const text = flatText('Many children missed school in the wet season.');
  assert.deepEqual(recheck(row, { findings: [] }, text), { stands: true, found: [] });
  const again = { id: 'claim:1', quote: 'Many children missed school in the wet season.', en: 'A sentence with no source' };
  assert.equal(recheck(row, { findings: [again, { ...again, left: true }] }, text).found.length, 1);
});

test('a new paper starts with no rows, and the list stays within its size', () => {
  assert.deepEqual(rowsIn({ paperAt: 1, rows: [{ k: 'a' }] }, 2), []);
  assert.equal(rowsIn({ paperAt: 1, rows: [{ k: 'a' }] }, 1).length, 1);
  const big = Array.from({ length: 500 }, (_, i) => rowOf({ ...f, id: `r${i}` }, { words: 'x'.repeat(3000) }));
  const kept = withRows([], big);
  assert.ok(kept.length <= 400 && JSON.stringify(kept).length <= 300000);
  assert.equal(kept[0].id, 'r0');
});

test('one change in one place, kept as a list of one, still has its words', () => {
  const one = { id: 'word:x', line: 'writing', kind: 'word', en: 'Said twice', fix: { kind: 'many', list: [{ kind: 'replace', find: 'Boys was absent', text: 'Boys were absent' }] } };
  const row = rowOf(one, {});
  assert.equal(row.words, 'Boys were absent');
  assert.equal(row.before, 'Boys was absent');
  assert.equal(row.single, true);
});
