// Tracked-changes write-back, tested on the Arabic fixture.
//
// The fixture (tests/fixtures/arabic-thesis-supervisor.docx, built by
// scripts/make-writeback-fixture.mjs) is a hard one on purpose: right-to-left
// paragraphs with embedded English and Latin numbers, a numbered heading, a
// bidiVisual table with captions, two tracked changes that are already in the
// file, a hyperlink, a PAGE field, a Word comment with a real range anchor, and
// a reference list.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync, zipSync } from 'fflate';

import {
  applyEdits, buildManifest, diffWords, paragraphViews, readParagraphs, sha256Hex, WritebackError,
} from './writeback/index.ts';
import type { WritebackManifest } from './writeback/index.ts';
import {
  declaredNamespaces, ignorablePrefixes, parseXml, usedPrefixes,
} from './writeback/xml.ts';
import { assertNamespaces } from './writeback/apply.ts';

const FIXTURE = join(import.meta.dirname, '../../tests/fixtures/arabic-thesis-supervisor.docx');
const fixture = new Uint8Array(readFileSync(FIXTURE));
const WHEN = new Date('2026-12-18T09:00:00Z');
const DOC = 'word/document.xml';

const partsOf = (docx: Uint8Array): Record<string, Uint8Array> => unzipSync(docx);
const xmlOf = (docx: Uint8Array): string => new TextDecoder().decode(partsOf(docx)[DOC]);

function paragraphXml(docx: Uint8Array, id: string): string {
  const xml = xmlOf(docx);
  const found = readParagraphs(xml).find((p) => p.id === id);
  assert.ok(found, `paragraph ${id} is in the document`);
  return xml.slice(found.node.start, found.node.end);
}

const manifest = (docx: Uint8Array = fixture): WritebackManifest => buildManifest(docx, { now: WHEN });

function applyOne(id: string, newText: string, m = manifest(), docx: Uint8Array = fixture) {
  return applyEdits({
    docx, manifest: m, edits: [{ paragraphId: id, newText }], now: WHEN,
  });
}

function textOfParagraph(m: WritebackManifest, id: string): string {
  const found = m.paragraphs.find((p) => p.id === id);
  assert.ok(found, `manifest has ${id}`);
  return found.text;
}

function withPart(docx: Uint8Array, name: string, text: string): Uint8Array {
  const parts = { ...partsOf(docx) };
  parts[name] = new TextEncoder().encode(text);
  return zipSync(parts, { level: 6, mtime: WHEN });
}

const delTexts = (xml: string): string[] => [...xml.matchAll(/<w:delText[^>]*>([^<]*)<\/w:delText>/g)].map((m) => m[1]);
const insTexts = (xml: string): string[] => [...xml.matchAll(/<w:ins [^>]*><w:r>(?:<w:rPr>.*?<\/w:rPr>)?<w:t[^>]*>([^<]*)<\/w:t><\/w:r><\/w:ins>/g)].map((m) => m[1]);

// ---------------------------------------------------------------- hashing

test('sha256 matches the published test vectors', () => {
  assert.equal(sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(sha256Hex('ملحوظ').length, 64);
});

// ---------------------------------------------------------------- the comparison

function rebuildOld(oldText: string, newText: string): string {
  return diffWords(oldText, newText).map((op) => (op.type === 'ins' ? '' : oldText.slice(op.oldStart, op.oldEnd))).join('');
}

function rebuildNew(oldText: string, newText: string): string {
  return diffWords(oldText, newText).map((op) => (op.type === 'del' ? '' : newText.slice(op.newStart, op.newEnd))).join('');
}

test('a one-word Arabic correction compares as one word out and one word in', () => {
  const ops = diffWords('وسُجّل تحسّن ملحوظ في المؤشر', 'وسُجّل تحسّن واضح في المؤشر');
  const removed = ops.filter((o) => o.type === 'del');
  const added = ops.filter((o) => o.type === 'ins');
  assert.equal(removed.length, 1);
  assert.equal(added.length, 1);
  assert.equal('وسُجّل تحسّن ملحوظ في المؤشر'.slice(removed[0].oldStart, removed[0].oldEnd), 'ملحوظ');
  assert.equal('وسُجّل تحسّن واضح في المؤشر'.slice(added[0].newStart, added[0].newEnd), 'واضح');
});

test('every comparison rebuilds both texts exactly, Arabic, Latin and numbers included', () => {
  const pairs: [string, string][] = [
    ['تحسّن ملحوظ', 'تحسّن واضح'],
    ['أن 68% من الأطفال (n = 212)', 'أن 69% من الأطفال (n = 213)'],
    ['doi:10.1111/mcn.12222', 'doi:10.1111/mcn.12223'],
    ['6–12 شهراً', '6–24 شهراً'],
    ['الصفحة 3 من 24', 'الصفحة 3 من 30'],
    ['أُجريت الدراسة في مستشفى ودمدني التعليمي.', 'أُجريت الدراسة في مستشفى ومدني التعليمي.'],
    ['نص عربي كامل بدون تغيير', 'نص عربي كامل بدون تغيير'],
    ['', 'نص جديد'],
    ['نص محذوف', ''],
    ['a b c', 'a x c'],
  ];
  for (const [oldText, newText] of pairs) {
    assert.equal(rebuildNew(oldText, newText), newText, `accepting ${JSON.stringify(newText)}`);
    assert.equal(rebuildOld(oldText, newText), oldText, `rejecting ${JSON.stringify(oldText)}`);
  }
});

test('a combining mark is never left behind on its own', () => {
  // U+064F DAMMA sits on the preceding letter; a naive split would strand it.
  const oldText = 'مُعتمد';
  const newText = 'معتمد';
  const ops = diffWords(oldText, newText);
  for (const op of ops) {
    const piece = op.type === 'del' ? oldText.slice(op.oldStart, op.oldEnd) : op.type === 'ins' ? newText.slice(op.newStart, op.newEnd) : '';
    assert.doesNotMatch(piece, /^[\u064B-\u065F]/, `piece ${JSON.stringify(piece)} starts with a bare mark`);
  }
});

// ---------------------------------------------------------------- the fixture itself

test('the fixture carries every hard feature the write-back must survive', () => {
  const xml = xmlOf(fixture);
  assert.match(xml, /<w:bidiVisual\/>/, 'a bidiVisual table');
  assert.match(xml, /<w:numPr>/, 'a numbered heading');
  assert.match(xml, /<w:commentRangeStart w:id="1"\/>/, 'a comment anchor');
  assert.match(xml, /<w:commentReference w:id="1"\/>/, 'a comment reference');
  assert.match(xml, /<w:hyperlink r:id="rId4"/, 'a hyperlink');
  assert.match(xml, /<w:fldChar w:fldCharType="begin"\/>/, 'a field');
  assert.match(xml, /<w:ins w:id="101"/, 'an existing tracked insertion');
  assert.match(xml, /<w:del w:id="102"/, 'an existing tracked deletion');
  assert.match(xml, /<w:bidi\/>/, 'right-to-left paragraphs');
  assert.ok(partsOf(fixture)['word/comments.xml'], 'comments part');
  const m = manifest();
  assert.match(textOfParagraph(m, 'p0003'), /68% .*\(n = 212\)/, 'Arabic with embedded English and numbers');
  assert.match(textOfParagraph(m, 'p0022'), /doi:10\.1111\/mcn\.12222/, 'a Latin reference');
  assert.match(textOfParagraph(m, 'p0010'), /^الفئة$/, 'a table cell paragraph is addressable');
});

// ---------------------------------------------------------------- the gate

test('the same file and manifest are accepted, and the hash of the whole file is recorded', () => {
  const m = manifest();
  assert.equal(m.source.sha256, sha256Hex(fixture));
  assert.equal(m.source.byteSize, fixture.byteLength);
  assert.ok(m.paragraphs.length >= 23);
  assert.equal(m.schema, 'easy-research.writeback.v1');
  for (const p of m.paragraphs) assert.equal(p.textSha256, sha256Hex(p.text));
});

test('a file whose hash changed between manifest and apply is refused, and nothing is written', () => {
  const m = manifest();
  const changed = withPart(fixture, 'word/styles.xml', `${new TextDecoder().decode(partsOf(fixture)['word/styles.xml'])}<!-- edited -->`);
  assert.throws(
    () => applyEdits({
      docx: changed, manifest: m, edits: [{ paragraphId: 'p0003', newText: 'أي نص' }], now: WHEN,
    }),
    (error: unknown) => error instanceof WritebackError && error.code === 'FILE_CHANGED',
  );
});

test('a paragraph that changed under a refreshed file hash is refused by name', () => {
  const m = manifest();
  const xml = xmlOf(fixture).replace('وسُجّل تحسّن ملحوظ', 'وسُجّل تحسّن باهر');
  const changed = withPart(fixture, DOC, xml);
  const refreshed = { ...m, source: { ...m.source, sha256: sha256Hex(changed) } };
  const res = applyEdits({
    docx: changed, manifest: refreshed, edits: [{ paragraphId: 'p0003', newText: 'نص آخر تماماً' }], now: WHEN,
  });
  assert.equal(res.applied.length, 0);
  assert.equal(res.refused.length, 1);
  assert.equal(res.refused[0].code, 'PARAGRAPH_CHANGED');
  assert.equal(res.refused[0].paragraphId, 'p0003');
  assert.match(res.refused[0].message, /changed after the manifest/);
});

test('two revisions for the same paragraph are a caller error, not a silent merge', () => {
  const m = manifest();
  assert.throws(
    () => applyEdits({
      docx: fixture,
      manifest: m,
      edits: [{ paragraphId: 'p0003', newText: 'أ' }, { paragraphId: 'p0003', newText: 'ب' }],
      now: WHEN,
    }),
    (error: unknown) => error instanceof WritebackError && error.code === 'DUPLICATE_EDITS',
  );
});

// ---------------------------------------------------------------- word-level del/ins

test('a one-word Arabic correction shows as one word struck and one word typed', () => {
  const m = manifest();
  const oldText = textOfParagraph(m, 'p0003');
  const newText = oldText.replace('ملحوظ', 'واضح');
  const res = applyOne('p0003', newText, m);

  assert.equal(res.refused.length, 0);
  assert.equal(res.applied.length, 1);
  assert.equal(res.applied[0].deletedCharacters, 'ملحوظ'.length);
  assert.equal(res.applied[0].insertedCharacters, 'واضح'.length);

  const xml = paragraphXml(res.docx, 'p0003');
  assert.equal((xml.match(/<w:del /g) ?? []).length, 1, 'exactly one deletion');
  assert.equal((xml.match(/<w:ins /g) ?? []).length, 1, 'exactly one insertion');
  assert.deepEqual(delTexts(xml), ['ملحوظ']);
  assert.deepEqual(insTexts(xml), ['واضح']);
  // The paragraph is not struck and retyped: the unchanged words stay outside
  // the revision marks, in the run they were already in.
  assert.match(xml, /<w:t xml:space="preserve">أظهرت النتائج أن 68% من الأطفال \(n = 212\) استجابوا للعلاج خلال 48 ساعة، وسُجّل تحسّن <\/w:t>/);
  assert.match(xml, /<w:t xml:space="preserve"> في مؤشر الوزن\/العمر \(WAZ\)\.<\/w:t>/);
  // Paragraph properties are the bytes they were.
  assert.match(xml, /^<w:p><w:pPr><w:bidi\/><w:jc w:val="both"\/><w:spacing w:after="120" w:line="276" w:lineRule="auto"\/><\/w:pPr>/);

  const views = paragraphViews(xmlOf(res.docx), 'p0003');
  assert.ok(views);
  assert.equal(views.accepted, newText);
  assert.equal(views.rejected, oldText);
});

// ---------------------------------------------------------------- run properties per segment

test('the inserted word carries the properties of the run it lands in, not the paragraph’s first run', () => {
  const m = manifest();
  const oldText = textOfParagraph(m, 'p0003');
  const res = applyOne('p0003', oldText.replace('ملحوظ', 'واضح'), m);
  const xml = paragraphXml(res.docx, 'p0003');

  const insRun = /<w:ins [^>]*><w:r>(<w:rPr>.*?<\/w:rPr>)<w:t[^>]*>واضح<\/w:t>/.exec(xml);
  assert.ok(insRun, 'the insertion has run properties');
  assert.match(insRun[1], /<w:rtl\/>/, 'right-to-left survives');
  assert.match(insRun[1], /<w:sz w:val="24"\/>/, 'font size survives');
  assert.match(insRun[1], /<w:szCs w:val="24"\/>/, 'complex-script size survives');
  assert.match(insRun[1], /<w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"\/>/, 'font survives');
  assert.doesNotMatch(insRun[1], /<w:b\/>/, 'the bold lead-in does not leak into the body text');

  // The bold lead-in run itself is byte-identical to the fixture's.
  const lead = '<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:b/><w:bCs/><w:rtl/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr><w:t xml:space="preserve">النتائج: </w:t></w:r>';
  assert.ok(xml.includes(lead), 'the bold lead-in is untouched');
});

test('a correction inside the bold lead-in keeps the bold', () => {
  const m = manifest();
  const oldText = textOfParagraph(m, 'p0003');
  const res = applyOne('p0003', oldText.replace('النتائج: ', 'الخلاصة: '), m);
  const xml = paragraphXml(res.docx, 'p0003');
  const insRun = /<w:ins [^>]*><w:r>(<w:rPr>.*?<\/w:rPr>)<w:t[^>]*>خلاصة/.exec(xml);
  assert.ok(insRun, 'the insertion sits in the lead-in run');
  assert.match(insRun[1], /<w:b\/>/, 'bold survives in the bold run');
  assert.match(insRun[1], /<w:bCs\/>/, 'complex-script bold survives');
  assert.match(insRun[1], /<w:rtl\/>/);
  assert.deepEqual(delTexts(xml), ['نتائج'], 'only the changed letters of the word are struck');
  assert.deepEqual(insTexts(xml), ['خلاصة']);
  assert.equal(paragraphViews(xmlOf(res.docx), 'p0003')?.accepted, oldText.replace('النتائج: ', 'الخلاصة: '));
});

// ---------------------------------------------------------------- comment anchors

test('words inside a commented range are revised in place and the comment anchor survives', () => {
  const m = manifest();
  const oldText = textOfParagraph(m, 'p0004');
  const newText = oldText.replace('استبيان مُعتمد', 'استبيان موثّق');
  const res = applyOne('p0004', newText, m);

  assert.equal(res.refused.length, 0, JSON.stringify(res.refused));
  const xml = paragraphXml(res.docx, 'p0004');
  const start = xml.indexOf('<w:commentRangeStart w:id="1"/>');
  const end = xml.indexOf('<w:commentRangeEnd w:id="1"/>');
  const reference = xml.indexOf('<w:commentReference w:id="1"/>');
  assert.ok(start >= 0, 'the range start is still there');
  assert.ok(end > start, 'the range end is still after the start');
  assert.ok(reference > end, 'the reference run is still after the range');
  const inside = xml.slice(start, end);
  assert.ok(inside.includes('<w:del '), 'the struck words are inside the commented range');
  assert.ok(inside.includes('<w:ins '), 'the typed words are inside the commented range');
  assert.deepEqual(delTexts(inside), ['مُعتمد']);
  assert.deepEqual(insTexts(inside), ['موثّق']);
  assert.deepEqual(partsOf(res.docx)['word/comments.xml'], partsOf(fixture)['word/comments.xml'], 'comments.xml is byte-identical');
  const views = paragraphViews(xmlOf(res.docx), 'p0004');
  assert.ok(views);
  assert.equal(views.accepted, newText);
  assert.equal(views.rejected, oldText);
});

test('words added after a commented range leave the comment anchored to what it commented on', () => {
  const m = manifest();
  const oldText = textOfParagraph(m, 'p0004');
  const newText = oldText.replace('استبيان مُعتمد', 'استبيان مُعتمد ومُحكَّم');
  const res = applyOne('p0004', newText, m);
  assert.equal(res.refused.length, 0, JSON.stringify(res.refused));

  const xml = paragraphXml(res.docx, 'p0004');
  const start = xml.indexOf('<w:commentRangeStart w:id="1"/>');
  const end = xml.indexOf('<w:commentRangeEnd w:id="1"/>');
  const reference = xml.indexOf('<w:commentReference w:id="1"/>');
  assert.ok(start >= 0 && end > start && reference > end, 'the anchor is intact and in order');
  // The comment keeps covering exactly the words it was written about, and the
  // added words sit outside it rather than being silently pulled in or dropped.
  assert.equal(xml.slice(start, end).includes('<w:ins '), false);
  assert.ok(xml.slice(end).includes('ومُحكَّم'), 'the added words are in the paragraph');
  assert.equal(paragraphViews(xmlOf(res.docx), 'p0004')?.accepted, newText);
});

// ---------------------------------------------------------------- namespaces

test('the output declares every prefix it references, including the ones mc:Ignorable names', () => {
  const m = manifest();
  const res = applyOne('p0003', textOfParagraph(m, 'p0003').replace('ملحوظ', 'واضح'), m);
  const xml = xmlOf(res.docx);
  const root = parseXml(xml);
  const declared = declaredNamespaces(root);

  assert.doesNotThrow(() => assertNamespaces(xml));
  for (const prefix of usedPrefixes(root)) {
    assert.ok(prefix === 'xml' || declared.has(prefix), `undeclared prefix used: ${prefix}`);
  }
  for (const prefix of ignorablePrefixes(root)) {
    assert.ok(declared.has(prefix), `mc:Ignorable names ${prefix} but it is not declared`);
  }
  // Nothing is ever dropped: the output declares at least what the input did.
  const before = declaredNamespaces(parseXml(xmlOf(fixture)));
  for (const [prefix, uri] of before) assert.equal(declared.get(prefix), uri, `declaration for ${prefix} survives`);
  assert.deepEqual(res.namespacesAdded, [], 'a well-formed file needs no repair');
});

test('a part that references an undeclared prefix gets exactly that declaration added', () => {
  const stripped = xmlOf(fixture).replace(' xmlns:wp14="http://schemas.microsoft.com/office/word/2010/wordprocessingDrawing"', '');
  assert.notEqual(stripped, xmlOf(fixture));
  const docx = withPart(fixture, DOC, stripped);
  const m = manifest(docx);
  const res = applyEdits({
    docx, manifest: m, edits: [{ paragraphId: 'p0003', newText: textOfParagraph(m, 'p0003').replace('ملحوظ', 'واضح') }], now: WHEN,
  });
  assert.deepEqual(res.namespacesAdded, ['wp14']);
  const root = parseXml(xmlOf(res.docx));
  assert.equal(declaredNamespaces(root).get('wp14'), 'http://schemas.microsoft.com/office/word/2010/wordprocessingDrawing');
  assert.match(xmlOf(res.docx), /mc:Ignorable="w14 w15 wp14"/, 'mc:Ignorable is untouched');
  assert.doesNotThrow(() => assertNamespaces(xmlOf(res.docx)));
});

// ---------------------------------------------------------------- accept / reject

test('accepting gives exactly the new text and rejecting gives exactly the old text, for every revised paragraph', () => {
  const m = manifest();
  const edits = [
    { paragraphId: 'p0002', newText: 'المقدمة' },
    { paragraphId: 'p0003', newText: textOfParagraph(m, 'p0003').replace('ملحوظ', 'واضح') },
    { paragraphId: 'p0004', newText: textOfParagraph(m, 'p0004').replace('استبيان مُعتمد', 'استبيان مُعتمد ومُحكَّم') },
    { paragraphId: 'p0015', newText: '52.9%' },
    { paragraphId: 'p0022', newText: textOfParagraph(m, 'p0022').replace('mcn.12222', 'mcn.12223') },
  ];
  const res = applyEdits({
    docx: fixture, manifest: m, edits, now: WHEN,
  });
  assert.equal(res.refused.length, 0, JSON.stringify(res.refused));
  assert.equal(res.applied.length, edits.length);
  const outXml = xmlOf(res.docx);
  for (const edit of edits) {
    const views = paragraphViews(outXml, edit.paragraphId);
    assert.ok(views);
    assert.equal(views.accepted, edit.newText, `accept ${edit.paragraphId}`);
    assert.equal(views.rejected, textOfParagraph(m, edit.paragraphId), `reject ${edit.paragraphId}`);
  }
});

// ---------------------------------------------------------------- the rest of the package

test('every part other than the edited paragraphs is byte-identical, in the same order', () => {
  const m = manifest();
  const res = applyOne('p0003', textOfParagraph(m, 'p0003').replace('ملحوظ', 'واضح'), m);
  const before = partsOf(fixture);
  const after = partsOf(res.docx);
  assert.deepEqual(Object.keys(after), Object.keys(before));
  for (const name of Object.keys(before)) {
    if (name === DOC) continue;
    assert.deepEqual(after[name], before[name], `${name} is byte-identical`);
  }
  for (const id of ['p0001', 'p0005', 'p0006', 'p0007', 'p0008', 'p0009', 'p0010', 'p0019', 'p0020', 'p0023']) {
    assert.equal(paragraphXml(res.docx, id), paragraphXml(fixture, id), `paragraph ${id} is untouched`);
  }
});

test('tracked changes that were already in the file survive a revision next to them', () => {
  const m = manifest();
  const oldText = textOfParagraph(m, 'p0007');
  const newText = oldText.replace('ودمدني', 'مدني');
  const res = applyOne('p0007', newText, m);
  assert.equal(res.refused.length, 0);
  const xml = paragraphXml(res.docx, 'p0007');
  assert.match(xml, /<w:ins w:id="101" w:author="د\. حسن" w:date="2026-12-10T09:15:00Z">/, 'the supervisor’s insertion is untouched');
  assert.ok(xml.includes('خلال الفترة من يناير إلى مارس 2025'));
  assert.equal(paragraphXml(res.docx, 'p0008'), paragraphXml(fixture, 'p0008'), 'the supervisor’s deletion is byte-identical');
  const views = paragraphViews(xmlOf(res.docx), 'p0007');
  assert.ok(views);
  assert.equal(views.accepted, newText);
  // Rejecting restores the paragraph as it was authored, before the
  // supervisor’s own insertion, not the reading it has with that insertion.
  const before = readParagraphs(xmlOf(fixture)).find((p) => p.id === 'p0007');
  assert.ok(before);
  assert.equal(views.rejected, before.rejected);
  assert.equal(views.rejected, 'أُجريت الدراسة في مستشفى ودمدني التعليمي.');
});

// ---------------------------------------------------------------- tables and headings

test('a table cell paragraph is revised and bidiVisual is untouched', () => {
  const m = manifest();
  const res = applyOne('p0015', '52.9%', m);
  assert.equal(res.refused.length, 0);
  const xml = xmlOf(res.docx);
  assert.match(xml, /<w:tblPr><w:tblStyle w:val="TableGrid"\/><w:bidiVisual\/>/, 'the table keeps its right-to-left layout');
  assert.match(xml, /<w:delText[^>]*>8<\/w:delText>/, 'only the changed digit is struck');
  assert.equal(paragraphViews(xml, 'p0015')?.accepted, '52.9%');
  assert.equal(paragraphViews(xml, 'p0015')?.rejected, '52.8%');
  assert.equal(paragraphViews(xml, 'p0013')?.accepted, '6–12 شهراً', 'the neighbouring cell is untouched');
});

test('a numbered heading keeps its numbering and style', () => {
  const m = manifest();
  const res = applyOne('p0002', 'الخلفية', m);
  assert.equal(res.refused.length, 0);
  const xml = paragraphXml(res.docx, 'p0002');
  assert.match(xml, /^<w:p><w:pPr><w:pStyle w:val="Heading1"\/><w:bidi\/><w:numPr><w:ilvl w:val="0"\/><w:numId w:val="1"\/><\/w:numPr><\/w:pPr>/);
  assert.deepEqual(delTexts(xml), ['مقدم'], 'only the letters that changed are struck');
  assert.deepEqual(insTexts(xml), ['الخلفي']);
  assert.equal(paragraphViews(xmlOf(res.docx), 'p0002')?.accepted, 'الخلفية');
  assert.equal(paragraphViews(xmlOf(res.docx), 'p0002')?.rejected, 'مقدمة');
});

// ---------------------------------------------------------------- refusals

test('a change inside a hyperlink is refused, named, and the paragraph is left exactly as it was', () => {
  const m = manifest();
  const oldText = textOfParagraph(m, 'p0005');
  const res = applyOne('p0005', oldText.replace('دليل منظمة الصحة العالمية', 'دليل الصحة العالمية'), m);
  assert.equal(res.applied.length, 0);
  assert.equal(res.refused.length, 1);
  assert.equal(res.refused[0].code, 'CHANGE_TOUCHES_HYPERLINK');
  assert.equal(res.refused[0].paragraphId, 'p0005');
  assert.match(res.refused[0].message, /hyperlink/);
  assert.equal(res.refused[0].text, oldText, 'the refusal carries the text so the UI can show it');
  assert.equal(paragraphXml(res.docx, 'p0005'), paragraphXml(fixture, 'p0005'));
  assert.deepEqual(partsOf(res.docx)[DOC], partsOf(fixture)[DOC], 'a refused change writes nothing at all');
});

test('a change inside an existing tracked insertion is refused', () => {
  const m = manifest();
  const oldText = textOfParagraph(m, 'p0007');
  const res = applyOne('p0007', oldText.replace('مارس 2025', 'مارس 2026'), m);
  assert.equal(res.refused.length, 1);
  assert.equal(res.refused[0].code, 'CHANGE_TOUCHES_TRACKED_INSERTION');
  assert.match(res.refused[0].message, /already inserted/);
});

test('a change inside a Word field is refused', () => {
  const m = manifest();
  const res = applyOne('p0006', 'الصفحة 4 من 24', m);
  assert.equal(res.refused.length, 1);
  assert.equal(res.refused[0].code, 'CHANGE_TOUCHES_FIELD');
});

test('an empty replacement is refused rather than deleting the paragraph', () => {
  const m = manifest();
  const res = applyOne('p0003', '   ', m);
  assert.equal(res.refused.length, 1);
  assert.equal(res.refused[0].code, 'EMPTY_REPLACEMENT');
  assert.equal(res.applied.length, 0);
});

test('an unknown paragraph id is refused, not ignored', () => {
  const m = manifest();
  const res = applyOne('p9999', 'أي نص', m);
  assert.equal(res.refused.length, 1);
  assert.equal(res.refused[0].code, 'UNKNOWN_PARAGRAPH');
});

test('one refused paragraph does not stop the others, and is never silently dropped', () => {
  const m = manifest();
  const edits = [
    { paragraphId: 'p0003', newText: textOfParagraph(m, 'p0003').replace('ملحوظ', 'واضح') },
    { paragraphId: 'p0005', newText: textOfParagraph(m, 'p0005').replace('دليل منظمة الصحة العالمية', 'دليل الصحة') },
  ];
  const res = applyEdits({
    docx: fixture, manifest: m, edits, now: WHEN,
  });
  assert.equal(res.applied.length, 1);
  assert.equal(res.applied[0].paragraphId, 'p0003');
  assert.equal(res.refused.length, 1);
  assert.equal(res.refused[0].paragraphId, 'p0005');
  assert.equal(paragraphXml(res.docx, 'p0005'), paragraphXml(fixture, 'p0005'));
});

test('a paragraph that reads the same after the revision is reported as unchanged', () => {
  const m = manifest();
  const res = applyOne('p0003', textOfParagraph(m, 'p0003'), m);
  assert.deepEqual(res.unchanged, ['p0003']);
  assert.equal(res.applied.length, 0);
  assert.equal(res.refused.length, 0);
});
