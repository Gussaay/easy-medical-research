import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { foldTyping, levelOf, pieces } from './flowtext.js';
import { DEFAULT_LOOK, cleanLook, lookIntoParts, lookOf } from './doclook.js';
import { frontIds, frontOf, hasCover, replacedByFront } from './front.js';
import { abbreviationsOf, listInDoc, listNeeded, putList } from './abbrlist.js';
import { abstracts, arabicState, numberGap, putArabic } from './arabicabstract.js';
import { arabicFaulty, repairArabicText } from './arabicrepair.js';
import { docBlob } from './manudoc.js';
import { newDoc } from './tracked.js';

const THESIS = `Riverside University
Faculty of Public Health
Breakfast at school and attention in class among pupils of nine schools
A thesis submitted for the degree of Master of Public Health
By
Amal Example
Supervised by
Prof. Sam Sample
March 2026
Acknowledgement
I thank the teachers and the pupils of the nine schools.
Abstract
Background: Pupils who miss breakfast attend less in class. Methods: We asked 80 pupils of nine schools in one week. Results: Of 80 pupils, 40 (50%) attended well in class before noon. Conclusion: A breakfast may help pupils attend.
Chapter One: Introduction
The World Health Organization (WHO) advises a meal before noon. WHO advice is followed in few schools.
The body mass index (BMI) of pupils was low. BMI was lower in girls. The socioeconomic status (SES) of families differed, and SES was asked.
Chapter Two: Methods
All pupils of nine schools were asked in one week.
Chapter Three: Results
Of 80 pupils, 40 (50%) attended well.
References
1. Reed C. Food and pupils. J Example. 2016;1:1-3.`;
const now = (d) => d.paras.map((p) => p.t ?? p.o).filter(Boolean);

test('marked pieces of a changed paragraph give back both its wordings', () => {
  const p = pieces('One old word here', 'One new word here', [], true);
  assert.ok(p.length > 1);
  assert.equal(levelOf('Chapter Two: Methods'), 2); assert.equal(levelOf('Keywords: food; schools'), 0);
});
test('a chosen look is cleaned, and missing choices fall back to the usual ones', () => {
  assert.deepEqual(cleanLook({ font: 'Arial', size: 400, line: 1.5 }), { font: 'Arial', size: 24, line: 1.5 });
  assert.equal(lookOf({}).font, DEFAULT_LOOK.font);
});
test('the look goes into the author\'s own Word file: letter, size, line space and margins', () => {
  const w = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const long = 'All pupils of nine schools were asked in one week by trained teachers of the town.';
  const parts = { 'word/document.xml': strToU8(`<w:document ${w}><w:body><w:p><w:pPr><w:jc w:val="left"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Courier" w:hAnsi="Courier"/><w:sz w:val="20"/></w:rPr><w:t>${long}</w:t></w:r></w:p><w:sectPr><w:pgMar w:top="100" w:right="100" w:bottom="100" w:left="100"/></w:sectPr></w:body></w:document>`), 'word/styles.xml': strToU8(`<w:styles ${w}><w:docDefaults/></w:styles>`) };
  const out = strFromU8(lookIntoParts({ ...parts }, { font: 'Times New Roman', size: 12, line: 1.5, align: 'justify', margins: { top: 1417, bottom: 1417, left: 1984, right: 1417 } })['word/document.xml']);
  assert.match(out, /Times New Roman/); assert.match(out, /<w:sz w:val="24"\/>/); assert.match(out, /w:line="360"/); assert.match(out, /<w:jc w:val="both"\/>/); assert.match(out, /w:left="1984"/);
  assert.ok(out.includes(long)); assert.ok(zipSync(parts).length);
});
test('a size set in the style of the text, not in its words, is changed too, and a heading keeps its own', () => {
  const w = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const parts = { 'word/document.xml': strToU8(`<w:document ${w}><w:body><w:p><w:pPr><w:pStyle w:val="H"/></w:pPr><w:r><w:t>Methods</w:t></w:r></w:p><w:p><w:pPr><w:pStyle w:val="Text"/></w:pPr><w:r><w:t xml:space="preserve">All pupils of nine schools were asked.</w:t></w:r></w:p></w:body></w:document>`), 'word/styles.xml': strToU8(`<w:styles ${w}><w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="24"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:styleId="H"><w:rPr><w:sz w:val="32"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Text"><w:rPr><w:sz w:val="20"/></w:rPr></w:style></w:styles>`) };
  const st = strFromU8(lookIntoParts(parts, { size: 14 })['word/styles.xml']);
  assert.match(st, /"Text"><w:rPr><w:sz w:val="28"/); assert.match(st, /"H"><w:rPr><w:sz w:val="32"/);
});
test('the first page and the acknowledgement are read from the document and kept out of the editor', () => {
  const doc = newDoc(THESIS, { lines: true }); const f = frontOf(doc, null); const ids = frontIds(doc);
  assert.equal(f.university, 'Riverside University'); assert.match(f.researcher, /Amal Example/); assert.match(f.supervisor, /Sam Sample/); assert.match(f.title, /^Breakfast at school/);
  assert.ok(ids.ack.length >= 2); assert.ok(!hasCover(f)); assert.equal(replacedByFront(doc).size, 0);
  assert.ok(hasCover({ ...f, ok: true })); assert.equal(replacedByFront({ ...doc, front: { ...f, ok: true } }).size, new Set([...ids.cover, ...ids.ack]).size);
});
test('a checked first page is written into the Word file once', async () => {
  const doc = newDoc(THESIS, { lines: true }); const f = { ...frontOf(doc, null), ok: true, researcher: 'Amal B. Example' };
  const xml = strFromU8(unzipSync(new Uint8Array(await (await docBlob({ ...doc, front: f }, { clean: true })).arrayBuffer()))['word/document.xml']);
  assert.equal(xml.split('Riverside University').length - 1, 1); assert.match(xml, /Amal B\. Example/);
});
test('the list of abbreviations comes from the paper, goes in before its chapters, and is then complete', () => {
  const doc = newDoc(THESIS, { lines: true }); const rows = abbreviationsOf(doc);
  assert.deepEqual(rows.map((r) => r.abbr), ['BMI', 'SES', 'WHO']); assert.match(rows[0].term, /body mass index/i);
  assert.equal(listNeeded(doc, rows).all, 3);
  const after = putList(doc, rows).doc;
  assert.equal(listInDoc(after).rows.size, 3); assert.equal(listNeeded(after), null);
  const t = now(after); assert.ok(t.findIndex((x) => /abbreviations/i.test(x)) < t.indexOf('Chapter One: Introduction'));
});
test('the Arabic abstract is missed, added after the English one and compared number by number', () => {
  const doc = newDoc(THESIS, { lines: true }); assert.equal(arabicState(abstracts(doc)), 'missing');
  const ar = 'الخلفية: من يفوته الإفطار أقل انتباهًا. الطرق: سألنا 80 تلميذًا. النتائج: من بين 80 تلميذًا انتبه 40 (50%) جيدًا.';
  const good = putArabic(doc, ar).doc; assert.equal(arabicState(abstracts(good)), '');
  assert.ok(now(good).indexOf(ar) < now(good).indexOf('Chapter One: Introduction'));
  assert.equal(arabicState(abstracts(putArabic(doc, ar.replace('40 (50%)', '٤٥ (56%)')).doc)), 'differs');
  assert.deepEqual(numberGap('40 of 80', '٤٠ من ٨٠'), { lost: [], extra: [] });
});
test('Arabic read wrongly from a PDF is put right and right Arabic is left alone', () => {
  assert.ok(arabicFaulty('بعض األطفال')); assert.equal(repairArabicText('بعض األطفال'), 'بعض الأطفال');
  const ok = 'تهدف الدراسة إلى قياس الانتباه لدى الأطفال'; assert.equal(repairArabicText(ok), ok);
});
test('typing on the page: a paragraph split, one deleted, a cell changed, and nothing else touched', () => {
  const doc = newDoc('Introduction\nFirst words here.\nSecond words here.\nTable 1. Pupils\n| School | Pupils |\n| North | 40 |');
  const shown = new Map(doc.paras.map((p) => [p.id, p.t ?? p.o]));
  const cells = (t) => t.split('|').slice(1, -1).map((x) => ({ text: x.trim(), marks: [] }));
  const same = doc.paras.map((p) => (/^\|/.test(p.o) ? { id: p.id, cells: cells(p.o) } : { id: p.id, text: p.o, marks: [] }));
  assert.equal(foldTyping(doc, shown, same).touched, 0);
  const [a, b, c, d, e, f] = same;
  const split = foldTyping(doc, shown, [a, { ...b, text: 'First words' }, { ...b, text: 'here.' }, c, d, e, { ...f, cells: [f.cells[0], { text: '41', marks: [] }] }]);
  assert.deepEqual(now(split.doc), ['Introduction', 'First words', 'here.', 'Second words here.', 'Table 1. Pupils', '| School | Pupils |', '| North | 41 |']);
  assert.equal(split.doc.paras.find((p) => p.id === b.id).o, 'First words here.');
  const cut = foldTyping(doc, shown, [a, b, d, e, f]).doc.paras.find((p) => p.id === c.id);
  assert.deepEqual([cut.o, cut.t], ['Second words here.', '']);
});
