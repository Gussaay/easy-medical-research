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

test('Citing in a sentence with line breaks, adding and removing a reference', async () => {
  const { newDoc: nd, applyFix: fix, docText: dt } = await import('./tracked.js');
  let doc = nd('Introduction\n\nFailure to thrive is common in\ninstitutions across Africa.\n\nReferences\n\n1. Smith A. One. 2020.\n\n2. Ali B. Two. 2021.');
  doc = fix(doc, { kind: 'replace', find: 'Failure to thrive is common in institutions across Africa.', text: 'Failure to thrive is common in institutions across Africa [3].' }).doc;
  doc = fix(doc, { kind: 'add-reference', text: '3. Musa A. Three. 2023.' }).doc;
  doc = fix(doc, { kind: 'reference', number: 1, raw: 'Smith A. One. 2020.', remove: true }).doc;
  const out = dt(doc);
  assert.match(out, /Africa \[3\]\./);
  assert.match(out, /2\. Ali B\. Two\. 2021\.\s+3\. Musa A\. Three\. 2023\./);
  assert.ok(!/Smith/.test(out));
  // A missing number goes in its place in the list.
  let d2 = nd('References\n\n1. A one.\n\n3. C three.\n\n4. D four.');
  d2 = fix(d2, { kind: 'add-reference', number: 2, text: '2. B two.' }).doc;
  assert.match(dt(d2), /1\. A one\.\s+2\. B two\.\s+3\. C three\./);
});

test('Thesis chapter headings are found', async () => {
  const { newDoc: nd, findSection: fs } = await import('./tracked.js');
  const doc = nd('Chapter (1) Introduction\n\nText one.\n\nChapter (3) MATERIALS AND METHODS\n\nText.\n\n5.1 DISCUSSION\n\nMore.\n\nREFERENCES\n\n1. A.');
  assert.equal(fs(doc, 'introduction'), 0);
  assert.ok(fs(doc, 'methods') > 0);
  assert.ok(fs(doc, 'discussion') > 0);
  assert.ok(fs(doc, 'references') > 0);
});

test('A thesis abstract with its own Background, Methods, Results and Conclusion lines is found and replaced whole', async () => {
  const { splitSections } = await import('./manuscript.js');
  const THESIS = `Failure to thrive in infants less than 6 months
Table of contents
Abstract ii
Chapter (1) Introduction 1
Chapter (2) Methods 8

Abstract
Background
Failure to thrive is common among infants in institutional care in Sudan.
Methods
A descriptive cross-sectional study of 70 infants was done in Mygoma orphanage.
Results
FTT was found in 40 infants (57.1%), and it was associated with age and formula type.
Conclusion
Several factors were associated with failure to thrive in this sample.
Keywords: failure to thrive, infants, orphanage

Chapter (1) Introduction
Failure to thrive is a common problem in early infancy worldwide [1].
Chapter (2) Methods
This was a cross-sectional study done in Khartoum.
Results
Seventy infants were studied in total.
References
1. Black RE. Maternal and child undernutrition. Lancet. 2013;382:427-51.`;
  const s = splitSections(THESIS);
  assert.match(s.abstract, /57\.1%/);
  assert.match(s.abstract, /Several factors/);
  assert.doesNotMatch(s.introduction, /institutional care in Sudan/);
  assert.match(s.methods, /done in Khartoum/);
  assert.doesNotMatch(s.methods, /Mygoma/);
  const doc = newDoc(THESIS);
  const out = applyFix(doc, { kind: 'section', section: 'abstract', text: 'A shorter abstract.' });
  const text = docText(out.doc);
  assert.match(text, /A shorter abstract\./);
  assert.doesNotMatch(text, /57\.1%/);
  assert.match(text, /Keywords: failure to thrive/);
  assert.match(text, /Abstract ii/);
  assert.match(text, /Chapter \(1\) Introduction\nFailure to thrive is a common problem/);
});

test('A section with no heading is found by its own words, and a new abstract keeps its lines', () => {
  const T = `My study title
This abstract has no heading of its own at all, and it ends here with numbers 57.1%.
It goes on for a second line that closes the summary of the work.
Introduction
The real introduction starts here and is long enough.`;
  const doc = newDoc(T);
  const old = 'This abstract has no heading of its own at all, and it ends here with numbers 57.1%.\nIt goes on for a second line that closes the summary of the work.';
  const out = applyFix(doc, { kind: 'section', section: 'abstract', old, text: 'Background\nShort.\nResults\nGood.' });
  assert.equal(docText(out.doc), 'My study title\nBackground\nShort.\nResults\nGood.\nIntroduction\nThe real introduction starts here and is long enough.');
  assert.throws(() => applyFix(doc, { kind: 'section', section: 'abstract', text: 'x' }), /could not find the abstract/);
});

test('A results fix goes under the results chapter, not the contents page', () => {
  const T = ['Failure to thrive in infants', 'Table of contents', '3.1 objectives 25', '3.2. MATERIAL AND METHODS 26',
    'Chapter (4) Result 30', 'Chapter (5) Discussion 40', 'References 50',
    'Chapter (4) Result', 'Table 1 shows the characteristics of the 70 infants.', 'Most were boys.',
    'Chapter (5) Discussion', 'Our results agree with others.'].join('\n');
  const doc = newDoc(T, { lines: true });
  const out = applyFix(doc, { kind: 'append', section: 'results', text: 'All 70 infants were included.' });
  const lines = docText(out.doc).split('\n');
  assert.equal(lines[lines.indexOf('All 70 infants were included.') - 1], 'Most were boys.');
  // Spelled-out chapter numbers, and a section with no heading goes before the next one.
  const T2 = ['CHAPTER FOUR: RESULTS', 'Seventy infants took part.', 'Discussion', 'We found a lot.'].join('\n');
  const o2 = applyFix(newDoc(T2, { lines: true }), { kind: 'append', section: 'results', text: 'New line.' });
  assert.match(docText(o2.doc), /took part\.\nNew line\.\nDiscussion/);
  const T3 = ['Methods', 'We did it.', 'Discussion', 'We found a lot.'].join('\n');
  const o3 = applyFix(newDoc(T3, { lines: true }), { kind: 'append', section: 'results', text: 'New line.' });
  assert.equal(o3.where, 'before the discussion');
  assert.match(docText(o3.doc), /We did it\.\nNew line\.\nDiscussion/);
});

test('two fixes to the same paragraph become one change, not a second failure', () => {
  const doc = newDoc([
    'Growth faltering is common in orphanages and the colour of the stool was recorded.',
    'Methods are described below.',
  ].join('\n\n'));
  const first = applyFix(doc, { kind: 'replace', find: 'colour', text: 'color' });
  const second = applyFix(first.doc, { kind: 'replace', find: 'orphanages', text: 'institutions' });
  const para = second.doc.paras.find((p) => p.id === first.id);
  assert.equal(para.t, 'Growth faltering is common in institutions and the color of the stool was recorded.');
  assert.equal(para.o, 'Growth faltering is common in orphanages and the colour of the stool was recorded.');
  assert.equal(changeCount(second.doc), 1, 'one paragraph, one change to review');
  assert.equal(second.merged, true);
  // Rejecting puts the paragraph back exactly as it arrived.
  const back = reject(second.doc, first.id);
  assert.equal(back.paras[0].o, doc.paras[0].o);
  assert.equal(back.paras[0].t, undefined);
  // Accepting keeps both fixes.
  const kept = accept(second.doc, first.id);
  assert.equal(kept.paras[0].o, para.t);
});

test('a fix whose words are gone is still refused, and the paragraph is untouched', () => {
  const doc = newDoc('The stool colour was recorded.');
  const once = applyFix(doc, { kind: 'replace', find: 'colour', text: 'color' });
  assert.throws(() => applyFix(once.doc, { kind: 'replace', find: 'colour', text: 'hue' }), /not found/);
});
