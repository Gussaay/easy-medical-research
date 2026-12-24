import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { unzipSync, strToU8 } from 'fflate';
import { headingStyles, layoutParts, layoutXml, linkLines, markedXml, marksFor, sourceLines } from './layoutdoc.js';
import { readStyles, readyPart, readyStyles } from './drawready.js';
import { docxXmlToText } from './manuscript.js';
import { accept, editPara, insertAfter, newDoc, toParagraphs } from './tracked.js';

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"';
const wrap = (b) => `<w:document ${NS}><w:body>${b}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>`;
const r = (t, pr = '') => `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ''}<w:t xml:space="preserve">${t}</w:t></w:r>`;
const TNR = '<w:rFonts w:ascii="Times New Roman"/>';
const BODY = 'We studied 240 infants admitted between January and June 2025 to the neonatal unit of one teaching hospital.';
const tc = (t, pr = '') => `<w:tc><w:tcPr><w:tcW w:w="2000"/>${pr}</w:tcPr><w:p><w:pPr><w:jc w:val="center"/><w:rPr>${TNR}</w:rPr></w:pPr>${t ? r(t, TNR) : ''}</w:p></w:tc>`;
const XML = wrap([
  `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing><a:blip r:embed="rId5"/></w:drawing></w:r></w:p>`,
  `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${r('University  of Example', `${TNR}<w:b/><w:sz w:val="32"/>`)}<w:r><w:br/></w:r>${r('Faculty of Medicine', TNR)}</w:p>`,
  '<w:p><w:r><w:br w:type="page"/></w:r></w:p>',
  `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>${r('Methods')}</w:p>`,
  `<w:p><w:pPr><w:jc w:val="both"/></w:pPr>${r('Setting: ', '<w:b/>')}${r(BODY, TNR)}${r('[1]', '<w:vertAlign w:val="superscript"/>')}</w:p>`,
  `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/></w:tblPr><w:tr>${tc('Sepsis', '<w:gridSpan w:val="2"/>')}${tc('p')}</w:tr><w:tr>${tc('Preterm')}${tc('60 (50.0)')}${tc('')}</w:tr></w:tbl>`,
  `<w:p>${r('Smith &amp; Ali reported A &lt; B.')}</w:p>`,
].join(''));

const docOf = (xml) => newDoc(docxXmlToText(xml, []), { lines: true });
const para = (doc, has) => doc.paras.find((p) => (p.t ?? p.o).includes(has));
const read = (xml) => toParagraphs(docxXmlToText(xml, []), { lines: true });

test('the lines with their source are the lines the paper is made from', () => {
  assert.deepEqual(sourceLines(XML).lines.map((l) => l.text), docOf(XML).paras.map((p) => p.o));
  const files = unzipSync(readFileSync(new URL('../../tests/fixtures/arabic-thesis-supervisor.docx', import.meta.url)));
  const x = new TextDecoder().decode(files['word/document.xml']);
  assert.deepEqual(sourceLines(x).lines.map((l) => l.text), docOf(x).paras.map((p) => p.o));
});

test('a paper with no edits gives the file back byte for byte, in every view', () => {
  for (const mode of ['tracked', 'clean', 'original']) assert.equal(layoutXml(XML, docOf(XML), { mode }), XML);
});

test('one changed word: only its run is touched, in its own font, and everything else stays', () => {
  const doc = docOf(XML);
  const p = para(doc, '240 infants');
  const next = editPara(doc, p.id, p.o.replace('240', '260'));
  const out = layoutXml(XML, next, { mode: 'tracked' });
  assert.match(out, /<w:del [^>]*><w:r><w:rPr><w:rFonts w:ascii="Times New Roman"\/><\/w:rPr><w:delText xml:space="preserve">240<\/w:delText>/);
  assert.match(out, /<w:ins [^>]*><w:r><w:rPr><w:rFonts w:ascii="Times New Roman"\/><\/w:rPr><w:t xml:space="preserve">260<\/w:t>/);
  const cut = XML.indexOf('We studied');
  assert.equal(out.slice(0, cut), XML.slice(0, cut));
  assert.ok(out.endsWith(XML.slice(XML.indexOf('[1]'))));
  const clean = layoutXml(XML, next, { mode: 'clean' });
  assert.ok(!/<w:(ins|del) /.test(clean));
  assert.deepEqual(read(clean), next.paras.map((x) => x.t ?? x.o));
  assert.equal(layoutXml(XML, next, { mode: 'original' }), XML);
});

test('an accepted change is in the file with no mark, and the next one is tracked on top of it', () => {
  let doc = docOf(XML);
  const p = para(doc, '240 infants');
  doc = accept(editPara(doc, p.id, p.o.replace('240', '260')), p.id);
  doc = editPara(doc, p.id, para(doc, '260 infants').o.replace('one teaching', 'two teaching'));
  const out = layoutXml(XML, doc, { mode: 'tracked' });
  assert.equal((out.match(/<w:ins /g) || []).length, 1);
  assert.ok(out.includes('two') && !out.includes('240'));
  assert.deepEqual(read(out), doc.paras.map((x) => x.t ?? x.o));
});

test('words after a bold label take the look of the text, not of the label', () => {
  const doc = docOf(XML);
  const p = para(doc, 'Setting');
  const out = layoutXml(XML, editPara(doc, p.id, p.o.replace('Setting: ', 'Setting: Here ')), { mode: 'clean' });
  assert.ok(out.includes(r('Setting: ', '<w:b/>')));
  assert.match(out, /Times New Roman"\/><\/w:rPr><w:t xml:space="preserve">Here We studied/);
});

test('table cells are edited in place: merged header kept, an empty cell filled', () => {
  const doc = docOf(XML);
  const p = para(doc, 'Preterm');
  const next = editPara(doc, p.id, '| Preterm | 61 (50.8) | 0.002 |');
  const out = layoutXml(XML, next, { mode: 'clean' });
  assert.ok(out.includes('<w:gridSpan w:val="2"/>') && out.includes('<w:tblStyle w:val="TableGrid"/>'));
  assert.deepEqual(read(out), next.paras.map((x) => x.t ?? x.o));
});

test('new paragraphs and rows take the look of their neighbours', () => {
  let doc = docOf(XML);
  doc = insertAfter(doc, para(doc, 'Setting').id, 'Ethical approval was given by the hospital committee before any data were collected.').doc;
  doc = insertAfter(doc, para(doc, 'Preterm').id, '| Low weight | 52 (43.3) | 0.007 |').doc;
  const out = layoutXml(XML, doc, { mode: 'tracked' });
  assert.match(out, /<w:p><w:pPr><w:jc w:val="both"\/><w:rPr><w:ins [^>]*\/><\/w:rPr><\/w:pPr><w:ins [^>]*><w:r><w:rPr><w:rFonts w:ascii="Times New Roman"\/>/);
  assert.match(out, /<w:tr><w:trPr><w:ins /);
  assert.deepEqual(read(layoutXml(XML, doc, { mode: 'clean' })), doc.paras.map((x) => x.t ?? x.o));
  assert.equal(layoutXml(XML, doc, { mode: 'original' }), XML);
});

test('deleting: a paragraph, a row, a whole table, a figure and one line of two', () => {
  const start = docOf(XML);
  for (const word of ['Smith', 'Preterm', 'figure:1', 'Faculty', 'Methods']) {
    const p = para(start, word);
    const next = editPara(start, p.id, '');
    const want = start.paras.filter((x) => x.id !== p.id).map((x) => x.o);
    const figs = (l) => l.map((s) => s.replace(/figure:\d+/, 'figure'));
    assert.deepEqual(figs(read(layoutXml(XML, next, { mode: 'clean' }))), figs(want), word);
    assert.match(layoutXml(XML, next, { mode: 'tracked' }), /<w:del /, word);
    assert.deepEqual(figs(read(layoutXml(XML, accept(next, p.id), { mode: 'tracked' }))), figs(want), `${word} accepted`);
  }
  const rows = start.paras.filter((p) => p.o.startsWith('|'));
  const none = rows.reduce((d, p) => editPara(d, p.id, ''), start);
  assert.ok(!layoutXml(XML, none, { mode: 'clean' }).includes('<w:tbl>'));
});

test('bold and alignment set in the editor reach the file and follow their words', () => {
  let doc = docOf(XML);
  const p = para(doc, 'Smith');
  const s = p.o.indexOf('reported');
  doc = { ...doc, fmt: { [p.id]: { txt: p.o, marks: [{ s, e: s + 8, f: { b: 1 } }], align: 'center' } } };
  doc = editPara(doc, p.id, `Later, ${p.o}`);
  const out = layoutXml(XML, doc, { mode: 'clean' });
  assert.match(out, /<w:rPr><w:b\/><w:bCs\/><\/w:rPr><w:t xml:space="preserve">reported<\/w:t>/);
  assert.match(out, /<w:p><w:pPr><w:jc w:val="center"\/><\/w:pPr><w:r><w:t xml:space="preserve">Later, Smith/);
  assert.deepEqual(marksFor({ txt: 'a b', marks: [{ s: 2, e: 3, f: { i: 1 } }] }, 'a new b').map((m) => [m.s, m.e]), [[6, 7]]);
});

test('an older paper with no source list is matched by its words; another file is refused', () => {
  let doc = docOf(XML);
  delete doc.src;
  const p = para(doc, '240 infants');
  doc = accept(editPara(doc, p.id, p.o.replace('240', '260')), p.id);
  assert.deepEqual(linkLines(doc, sourceLines(XML).lines), doc.paras.map((x) => x.id));
  assert.deepEqual(read(layoutXml(XML, doc)), doc.paras.map((x) => x.o));
  assert.equal(layoutXml(wrap(`<w:p>${r('Another paper about something else.')}</w:p>`), doc), null);
});

test('the marked copy reads the same and names every line', () => {
  const { xml, lines } = markedXml(XML);
  assert.deepEqual(read(xml), read(XML));
  assert.ok(xml.includes('w:name="era-F-0"') && xml.includes('w:name="era-C-6-2"'), String(lines.length));
});

test('an edited figure is swapped in the package, and the other parts are untouched', () => {
  const styles = strToU8('<w:styles><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Titre1"><w:name w:val="heading 1"/></w:style></w:styles>');
  const parts = { 'word/document.xml': strToU8(XML), 'word/styles.xml': styles, 'word/_rels/document.xml.rels': strToU8('<Relationships></Relationships>'), '[Content_Types].xml': strToU8('<Types></Types>') };
  const out = layoutParts(parts, docOf(XML), { pictures: { 1: { bytes: new Uint8Array([1]), ext: 'png', w: 10, h: 5 } } });
  assert.match(new TextDecoder().decode(out['word/document.xml']), /r:embed="rIdEra1"/);
  assert.match(new TextDecoder().decode(out['[Content_Types].xml']), /Extension="png"/);
  assert.equal(out['word/styles.xml'], styles);
  assert.deepEqual(headingStyles(new TextDecoder().decode(styles)), { 0: 'Normal', 1: 'Titre1' });
});

test('the copy that is drawn follows Word: default style named, Arabic runs in their own font, size and weight', () => {
  const css = `<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:cstheme="minorBidi"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:link w:val="X"/><w:rPr><w:rFonts w:ascii="Times New Roman" w:cs="Simplified Arabic"/><w:sz w:val="24"/><w:szCs w:val="28"/></w:rPr></w:style></w:styles>`;
  const styles = readStyles(css);
  const out = readyPart(wrap(`<w:p><w:r><w:rPr><w:b/><w:sz w:val="40"/><w:rtl/></w:rPr><w:t>نص</w:t></w:r></w:p><w:p><w:pPr><w:pStyle w:val="H"/></w:pPr>${r('x')}</w:p>`), styles);
  assert.ok(out.includes('<w:p><w:pPr><w:pStyle w:val="Normal"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Simplified Arabic"/><w:b w:val="0"/><w:i w:val="0"/><w:sz w:val="28"/><w:rtl/></w:rPr>'));
  assert.equal((out.match(/w:val="Normal"/g) || []).length, 1);
  assert.ok(!readyStyles(css).includes('w:link'));
  assert.equal(readStyles(css).para('nope').font, 'Arial');
});
