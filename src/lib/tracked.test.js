import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accept, applyFix, changeCount, docText, newDoc, paraDiff, reject, toParagraphs, wordDiff } from './tracked.js';
import { trackedDocx } from './docx.js';

const PDF = `Prevalence of Failure to Thrive among Infants
Abstract
Background: Failure to thrive is common in
orphanages. We measured it.
Methods
A cross-sectional study was done in Mygoma
orphanage in 2023.
Discussion
Our results agree with others.
References
1. Smith J. Growth. Lancet. 2020;1:1-2.
2. Ali A. Weight. BMJ. 2019;2:3-4.`;

test('PDF lines become paragraphs, headings stay alone', () => {
  const p = toParagraphs(PDF);
  assert.equal(p[1], 'Abstract');
  assert.equal(p[2], 'Background: Failure to thrive is common in orphanages. We measured it.');
  assert.equal(p[3], 'Methods');
  assert.ok(p.includes('1. Smith J. Growth. Lancet. 2020;1:1-2.'));
});

test('word diff marks what changed', () => {
  const ops = wordDiff('The study was done in 2023.', 'The cross-sectional study was done in 2023.');
  assert.deepEqual(ops.filter(([o]) => o !== '='), [['+', 'cross-sectional ']]);
  assert.equal(ops.filter(([o]) => o !== '-').map(([, t]) => t).join(''), 'The cross-sectional study was done in 2023.');
  assert.equal(ops.filter(([o]) => o !== '+').map(([, t]) => t).join(''), 'The study was done in 2023.');
});

test('fixes go in as tracked changes, then accept or reject', () => {
  let doc = newDoc(PDF);
  const before = docText(doc);
  const f = applyFix(doc, { kind: 'statement', heading: 'Funding', text: 'This study received no funding.' });
  doc = f.doc;
  assert.equal(f.where, 'before the references');
  assert.equal(changeCount(doc), 2);
  const k = applyFix(doc, { kind: 'keywords', text: 'Keywords: Failure to Thrive; Orphanages' });
  doc = k.doc;
  assert.equal(k.where, 'after the abstract');
  const m = applyFix(doc, { kind: 'methods', text: 'This was a cross-sectional study.' });
  doc = m.doc;
  assert.ok(paraDiff(doc.paras.find((p) => p.id === m.id)).some(([o, t]) => o === '+' && /cross-sectional study\./.test(t)));
  const r = applyFix(doc, { kind: 'replace', find: '2. Ali A. Weight. BMJ. 2019;2:3-4.', text: '2. Ali A. Weight gain. BMJ. 2019;2:3-5.', whole: true });
  doc = r.doc;
  assert.equal(changeCount(doc), 5);
  assert.equal(docText(reject(doc)), before);
  const all = accept(doc);
  assert.equal(changeCount(all), 0);
  assert.ok(docText(all).includes('Funding\nThis study received no funding.\nReferences'));
});

test('tracked Word file holds insertions and deletions', async () => {
  const blob = trackedDocx([{ ops: [['=', 'Kept '], ['-', 'old'], ['+', 'new']] }], { title: 'T' });
  assert.ok(blob.size > 500);
  const { unzipSync, strFromU8 } = await import('fflate');
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const xml = strFromU8(files['word/document.xml']);
  assert.match(xml, /<w:ins [^>]*><w:r><w:t xml:space="preserve">new<\/w:t>/);
  assert.match(xml, /<w:del [^>]*><w:r><w:delText xml:space="preserve">old<\/w:delText>/);
});

test('Two fixes in one paragraph both land, marked as by Claude', () => {
  let doc = newDoc('Title\n\nThe childs were enrolled in 2023 and was followed for six month.');
  for (const [find, text] of [['The childs were enrolled', 'The children were enrolled'], ['and was followed for six month', 'and were followed for six months']]) {
    doc = applyFix(doc, { kind: 'replace', find, text, why: 'grammar', by: 'Claude' }).doc;
  }
  const p = doc.paras.find((x) => x.t !== undefined);
  assert.equal(p.t, 'The children were enrolled in 2023 and were followed for six months.');
  assert.equal(p.by, 'Claude');
});
