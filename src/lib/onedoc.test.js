import test from 'node:test';
import assert from 'node:assert/strict';
import { getStore, setStore } from './store.js';
import { changeCount, docText, newDoc, reject } from './tracked.js';
import { MIN_TO_CHECK, addKept, chaptersToDocument, documentParts, dropKept, keptChapters, textOfChapters, writeAbstract, writeChapters, writeReferences } from './onedoc.js';

const TEXT = [
  'University of Example', 'Zinc for diarrhoea in children',
  'Abstract', 'Zinc shortened diarrhoea in this study of 200 children.',
  'Chapter One: Introduction', 'Diarrhoea is common [1].', '1.1 Rationale', 'Few trials were done here.',
  'Chapter Two: Results', '| Group | Days |', '| Zinc | 3.1 |', 'Zinc children recovered sooner.',
  'References', '1. Smith A. Zinc. Lancet. 2020.', '2. Jones B. ORS. BMJ. 2019.',
].join('\n');
const make = () => newDoc(TEXT, { lines: true });
const lines = (d) => docText(d).split('\n');

test('the document reads as an abstract, chapters and references, with the cover left out', () => {
  const p = documentParts(make());
  assert.match(p.abstract, /^Zinc shortened/);
  assert.deepEqual(p.chapters.map((c) => c.title), ['Chapter One: Introduction', 'Chapter Two: Results']);
  assert.match(p.chapters[0].body, /\n\n## 1\.1 Rationale\n\nFew trials/);
  assert.match(p.chapters[1].body, /\| Group \| Days \|\n\| Zinc \| 3\.1 \|\n\nZinc children/);
  assert.equal(p.references.split('\n').length, 2);
});

test('writing back what was read changes nothing', () => {
  const d = make();
  const p = documentParts(d);
  assert.equal(changeCount(writeReferences(writeAbstract(writeChapters(d, p.chapters), p.abstract), p.references)), 0);
});

test('one edited paragraph is one tracked change, and rejecting it brings the file back', () => {
  const d = make();
  const { chapters } = documentParts(d);
  chapters[0].body = chapters[0].body.replace('Diarrhoea is common', 'Acute diarrhoea is common');
  const out = writeChapters(d, chapters);
  assert.equal(changeCount(out), 1);
  assert.ok(lines(out).includes('Acute diarrhoea is common [1].'));
  assert.equal(docText(reject(out)), TEXT);
});

test('a paragraph added or removed leaves its neighbours alone', () => {
  const d = make();
  const p = documentParts(d);
  p.chapters[0].body = p.chapters[0].body.replace('\n\n## 1.1', '\n\nA new paragraph here.\n\n## 1.1').replace('\n\nFew trials were done here.', '');
  const out = writeChapters(d, p.chapters);
  const l = lines(out);
  assert.equal(l[l.indexOf('Diarrhoea is common [1].') + 1], 'A new paragraph here.');
  assert.equal(l[l.indexOf('1.1 Rationale') + 1], 'Chapter Two: Results');
  assert.equal(l.filter((x) => x === '1.1 Rationale').length, 1);
});

test('a chapter can be renamed, added before the references, and removed', () => {
  const d = make();
  const p = documentParts(d);
  const out = writeChapters(d, [{ ...p.chapters[0], title: 'Chapter One: Background' }, p.chapters[1], { id: 'x', title: 'What it means', body: 'It helps.' }]);
  const l = lines(out);
  assert.ok(l.includes('Chapter One: Background'));
  assert.equal(l[l.indexOf('Chapter 3: What it means') + 1], 'It helps.');
  assert.ok(l.indexOf('It helps.') < l.indexOf('References'));
  assert.deepEqual(documentParts(out).chapters.map((c) => c.title), ['Chapter One: Background', 'Chapter Two: Results', 'Chapter 3: What it means']);
  assert.equal(documentParts(writeChapters(out, documentParts(out).chapters.slice(1))).chapters.length, 2);
});

test('a missing chapter goes where a paper has it, not at the end', () => {
  const d = newDoc('Abstract\nBackground: short. Results: ten.\nMethods\nWe counted.\nDiscussion\nIt helps.', { lines: true });
  const out = writeChapters(d, [...documentParts(d).chapters, { id: 'r', title: 'Results', body: 'Ten.' }, { id: 'i', title: 'Introduction', body: 'Why.' }]);
  assert.deepEqual(documentParts(out).chapters.map((c) => c.title), ['Introduction', 'Methods', 'Results', 'Discussion']);
});

test('an abstract or a reference list the document never had is put in its place', () => {
  const d = newDoc('Introduction\nChildren fall ill.\nMethods\nWe counted.', { lines: true });
  const a = writeReferences(writeAbstract(d, 'We counted children.'), '1. Smith A. Zinc. 2020.');
  assert.deepEqual(lines(a), ['Abstract', 'We counted children.', 'Introduction', 'Children fall ill.', 'Methods', 'We counted.', 'References', '1. Smith A. Zinc. 2020.']);
});

const long = Array.from({ length: MIN_TO_CHECK }, (_, i) => `word${i}`).join(' ');

test('chapters written in the app become the document, and the project keeps its place', () => {
  const guide = { start: 'topic', log: [{ step: 'question', kind: 'done' }] };
  setStore('projects', [{ id: 'n1', name: 'Zinc study', pathway: 'develop', guide }]);
  setStore('thesisChapters:n1', [{ id: 'chapter-1', title: 'Chapter 1: Introduction', body: `${long}.\n\n## Aim\n\nTo count.` }, { id: 'c2', title: 'My findings', body: 'We found it.' }, { id: 'c3', title: 'Empty', body: '' }]);
  setStore('thesisReferences:n1', '1. Smith A. Zinc. 2020.');
  setStore('thesisApprovals:n1', { c2: { state: 'approved' } });
  const doc = chaptersToDocument(getStore('projects')[0]);
  const p = documentParts(doc);
  assert.deepEqual(p.chapters.map((c) => c.title), ['Chapter 1: Introduction', 'Chapter 2: My findings']);
  assert.match(p.chapters[0].body, /## Aim/);
  const saved = getStore('projects')[0];
  assert.ok(saved.manuscript.analysis);
  assert.deepEqual(saved.guide, guide);
  assert.equal(getStore('thesisApprovals:n1')[p.chapters[1].id].state, 'approved');
  // The copy stays, says it holds nothing more, and goes only when deleted.
  assert.equal(keptChapters('n1', doc).missing.length, 0);
  dropKept('n1');
  assert.equal(keptChapters('n1', doc), null);
});

test('too little text is not sent to the checks', () => {
  setStore('thesisChapters:n2', [{ id: 'a', title: 'Introduction', body: 'Short.' }]);
  assert.throws(() => chaptersToDocument({ id: 'n2', name: 'x' }), /at least/);
});

test('chapters kept beside a paper are added to the right chapter, once', () => {
  setStore('thesisChapters:n3', [{ id: 'a', title: 'Chapter 1: Introduction', body: 'Diarrhoea is common [1].\n\nWritten in the app.' }, { id: 'b', title: 'Lessons', body: 'Ask early.' }]);
  const d = make();
  const kept = keptChapters('n3', d);
  assert.deepEqual(kept.missing.map((m) => m.lines), [['Written in the app.'], ['Ask early.']]);
  const out = addKept(d, kept.missing);
  const l = lines(out);
  assert.equal(l[l.indexOf('Few trials were done here.') + 1], 'Written in the app.');
  assert.ok(l.includes('Ask early.'));
  assert.equal(keptChapters('n3', out).missing.length, 0);
});

test('the text for the checks names every chapter as one', () => {
  assert.equal(textOfChapters({ abstract: '', chapters: [{ title: 'Our story', body: 'Hi.' }] }), 'Chapter 1: Our story\nHi.');
});
