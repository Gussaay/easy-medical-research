// The university rules and the two things built on them: a Word file that
// carries the rules, and a read of an uploaded thesis. The rules themselves
// are checked for the thing that matters most: every supported university
// points at a guide that was read on a date, and every unsupported one says
// why, so nothing here can be a made-up margin.
import test from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8, unzipSync, strFromU8 } from 'fflate';
import {
  THESIS_UNIVERSITIES, UNSUPPORTED_THESIS_UNIVERSITIES, thesisFormatFromUniversity,
  thesisRuleLines, universityById, universityLabel, mm,
} from './universityTheses.js';
import {
  buildThesisDocx, numberedChapterTitle, chapterNumber, subNumber, bodyParagraphs, pageSetupXml, appliedSummary, lineOf,
} from './thesisDocx.js';
import { readThesisStructure, schemeFrom, pageName, readStyles, captionPlacement } from './thesisRead.js';

const L = (en) => en;
const docxFiles = async (blob) => unzipSync(new Uint8Array(await blob.arrayBuffer()));
const docXml = async (blob) => strFromU8((await docxFiles(blob))['word/document.xml']);

// ---------------------------------------------------------------- the rules

test('every supported university carries the guide it came from and the day it was read', () => {
  assert.ok(THESIS_UNIVERSITIES.length >= 8);
  for (const u of THESIS_UNIVERSITIES) {
    assert.ok(u.guide?.url?.startsWith('http'), `${u.id} has a source address`);
    assert.match(u.guide.readOn, /^\d{4}-\d{2}-\d{2}$/, `${u.id} has the day it was read`);
    assert.ok(u.en && u.ar, `${u.id} is named in English and Arabic`);
    assert.ok(u.rules && u.rules.body && u.rules.headings, `${u.id} has body and heading rules`);
    assert.ok(Array.isArray(u.notes) && Array.isArray(u.conflicts), `${u.id} keeps notes and conflicts`);
  }
});

test('no supported university is named twice', () => {
  const ids = THESIS_UNIVERSITIES.map((u) => u.id);
  assert.equal(new Set(ids).size, ids.length);
  const unsupported = UNSUPPORTED_THESIS_UNIVERSITIES.map((u) => u.id);
  assert.equal(new Set(unsupported).size, unsupported.length);
  for (const id of unsupported) assert.ok(!ids.includes(id), `${id} is only in one list`);
});

test('every unsupported university says what was looked at', () => {
  assert.ok(UNSUPPORTED_THESIS_UNIVERSITIES.length >= 10);
  for (const u of UNSUPPORTED_THESIS_UNIVERSITIES) {
    assert.ok(u.en && u.ar, `${u.id} is named in both languages`);
    assert.ok(u.reason && u.reason.length > 40, `${u.id} gives a reason, not a blank`);
  }
});

test('a rule the guide does not settle stays empty rather than being filled in', () => {
  const ainShams = universityById('ain-shams');
  assert.equal(ainShams.rules.paper, null, 'the guide gives two page sizes');
  assert.equal(ainShams.rules.margins, null, 'the guide gives two margin sets');
  assert.ok(ainShams.conflicts.some((c) => /Paper size/.test(c)));
  const tanta = universityById('tanta');
  assert.equal(tanta.rules.paper, null);
  assert.ok(tanta.conflicts.some((c) => /Page size/.test(c)));
});

test('the format of a university is the numbers the Word writer needs', () => {
  const f = thesisFormatFromUniversity('alexandria');
  assert.equal(f.paper.name, 'A4');
  assert.equal(f.paper.w, mm(210));
  assert.equal(f.margins.binding, mm(30));
  assert.equal(f.margins.outer, mm(20));
  assert.equal(f.body.size, 12);
  assert.equal(f.headings.chapter, 18);
  assert.equal(thesisFormatFromUniversity('nowhere'), null);
  const skipped = thesisFormatFromUniversity('ain-shams');
  assert.ok(skipped.skipped.includes('page size'));
  assert.ok(skipped.skipped.includes('margins'));
});

test('the rules read as lines a person can check before applying them', () => {
  const lines = thesisRuleLines(universityById('assiut'), L);
  const labels = lines.map((l) => l.label);
  for (const want of ['Page size', 'Margins', 'Body text', 'Headings', 'Figures and tables', 'Page numbers']) {
    assert.ok(labels.includes(want), `${want} is shown`);
  }
  assert.match(lines.find((l) => l.label === 'Margins').value, /3\.5 cm/);
  const unsaid = thesisRuleLines(universityById('suez-canal'), L);
  assert.match(unsaid.find((l) => l.label === 'Margins').value, /Not stated/);
});

test('a university is named in both languages in the picker', () => {
  assert.equal(universityLabel(universityById('cairo')), 'Cairo University — جامعة القاهرة');
});

// ---------------------------------------------------------------- the Word file

test('the page setup is the guide\'s page, with the binding edge on the left', () => {
  const xml = pageSetupXml(thesisFormatFromUniversity('alexandria'));
  assert.match(xml, /<w:pgSz w:w="11906" w:h="16838"\/>/);
  assert.match(xml, /<w:pgMar w:top="1417" w:right="1134" w:bottom="1417" w:left="1701"/);
  assert.match(xml, /<w:mirrorMargins\/>/, 'a wider binding edge swaps sides on the back of the sheet');
  const b5 = pageSetupXml(thesisFormatFromUniversity('cairo'));
  assert.match(b5, new RegExp(`<w:pgSz w:w="${mm(182)}" w:h="${mm(257)}"/>`), 'Cairo prints on B5');
});

test('line spacing is Word\'s own scale', () => {
  assert.equal(lineOf(1), 240);
  assert.equal(lineOf(1.5), 360);
  assert.equal(lineOf(2), 480);
  assert.equal(lineOf(null), null);
});

test('chapter titles take the numbering the guide asks for', () => {
  assert.equal(numberedChapterTitle('Chapter 3: Materials and Methods', 3, 'decimal'), '3. Materials and Methods');
  assert.equal(numberedChapterTitle('Chapter 2: Literature Review', 2, 'slash'), '2. Literature Review');
  assert.equal(numberedChapterTitle('Chapter 2: Literature Review', 2, 'none'), 'Chapter 2: Literature Review');
  assert.equal(numberedChapterTitle('', 4, 'decimal'), '4. Chapter 4');
  assert.equal(numberedChapterTitle('Chapter 7: Discussion', 3, 'decimal'), '7. Discussion', 'the number in the title wins over the position');
  assert.equal(chapterNumber('Chapter 5: Results', 1), 5);
  assert.equal(chapterNumber('Results', 4), 4);
  assert.equal(subNumber(2, 2, 3, 'decimal'), '2.3');
  assert.equal(subNumber(2, 2, 3, 'slash'), '2/3');
  assert.equal(subNumber(2, 2, 3, 'none'), null);
});

test('a chapter body keeps its sub-headings and marks its table and figure titles', () => {
  const parts = bodyParagraphs('First paragraph.\n\n## Sample size\n\nTable 2.1: Baseline characteristics\n\nFigure 2: Flow of participants');
  assert.deepEqual(parts.map((p) => p.kind), ['text', 'sub', 'caption', 'caption']);
  assert.equal(parts[1].level, 2);
});

test('the thesis Word file carries the cover, the front matter, the chapters and two numbering schemes', async () => {
  const blob = buildThesisDocx({
    meta: { university: 'Assiut University', faculty: 'Faculty of Medicine', title: 'Failure to thrive', author: 'Qusay Eltayeb', supervisor: 'Dr Ahmed', year: '2027', degree: 'MSc' },
    abstract: 'Background: failure to thrive is common.',
    chapters: [{ title: 'Chapter 1: Introduction', body: 'The problem.\n\n## The gap\n\nTable 1.1: Studies' }],
    references: 'Ali A. A paper. 2020.',
    format: thesisFormatFromUniversity('assiut'),
  });
  const files = await docxFiles(blob);
  const xml = strFromU8(files['word/document.xml']);
  assert.match(xml, /Failure to thrive/);
  assert.match(xml, /Chapter 1: Introduction/, 'Assiut numbers no headings, so the title stands as written');
  assert.match(xml, /<w:pgNumType w:fmt="lowerRoman"\/>/, 'the front matter is numbered in roman');
  assert.match(xml, /<w:pgNumType w:fmt="decimal" w:start="1"\/>/, 'the chapters start again at 1');
  assert.ok(files['word/footer1.xml'] && files['word/footer2.xml'], 'each section has its own page number');
  assert.match(strFromU8(files['word/styles.xml']), /<w:sz w:val="24"\/>/, 'body text is 12 pt');
});

test('Tanta numbers its headings with slashes, the way its guide writes them', async () => {
  const blob = buildThesisDocx({
    meta: { title: 'T' },
    chapters: [{ title: 'Chapter 1: Introduction', body: 'Text.\n\n## The gap' }],
    format: thesisFormatFromUniversity('tanta'),
  });
  const xml = await docXml(blob);
  assert.match(xml, /1\. Introduction/);
  assert.match(xml, /1\/1 The gap/, 'a sub-heading is 1/1 under Tanta\'s scheme');
  assert.match(xml, /<w:pgNumType w:fmt="lowerLetter"\/>/, 'the opening pages are lettered');
});

test('a decimal scheme numbers the sub-heading 1.1', async () => {
  const format = { numbering: 'decimal', pageNumbers: { front: 'roman-lower', body: 'arabic' }, body: { size: 12 }, headings: { chapter: 16 } };
  const xml = await docXml(buildThesisDocx({ meta: { title: 'T' }, chapters: [{ title: 'Chapter 2: Methods', body: 'Text.\n\n## Sampling' }], format }));
  assert.match(xml, /2\. Methods/, 'a chapter that names its own number keeps it');
  assert.match(xml, /2\.1 Sampling/);
});

test('a university that numbers no headings keeps the chapter titles as written', async () => {
  const blob = buildThesisDocx({
    meta: { title: 'T' }, chapters: [{ title: 'Chapter 1: Introduction', body: 'Text.' }], format: thesisFormatFromUniversity('cairo'),
  });
  const xml = await docXml(blob);
  assert.match(xml, /Chapter 1: Introduction/);
  assert.doesNotMatch(xml, /1\. Introduction/);
});

test('the format says what it applied and what it could not', () => {
  const lines = appliedSummary(thesisFormatFromUniversity('ain-shams'), L);
  assert.ok(lines.some((l) => /Page size not stated/.test(l)));
  assert.ok(lines.some((l) => /Body 13 pt/.test(l)));
  assert.match(appliedSummary(null, L)[0], /app default/);
});

// ---------------------------------------------------------------- reading a thesis

const tinyDocx = (documentXml, extra = {}) => {
  const files = {
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
    'word/document.xml': strToU8(documentXml),
    ...extra,
  };
  return new File([zipSync(files)], 'thesis.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
};

const HEADING_STYLES = `<?xml version="1.0"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman"/><w:sz w:val="24"/></w:rPr></w:rPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:rFonts w:ascii="Times New Roman"/><w:sz w:val="24"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="caption"/><w:rPr><w:b/><w:sz w:val="20"/></w:rPr></w:style>
</w:styles>`;

const NUMBERING = `<?xml version="1.0"?><w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="decimal"/><w:lvlText w:val="%1.%2"/></w:lvl></w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;

const p = (text, style, num = '') => `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${num}</w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
const BODY = 'The study was carried out in the paediatric outpatient clinic over twelve months and the children were followed for six months after enrolment.';

const structuredThesis = () => `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
${p('Abstract')}${p(BODY)}${p('Table of contents')}${p('Acknowledgements')}
${p('Introduction', 'Heading1', '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>')}${p(BODY)}
${p('Background', 'Heading2', '<w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr>')}${p(BODY)}
<w:tbl><w:tr><w:tc><w:p><w:r><w:t>cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
${p('Table 1.1: Baseline characteristics', 'Caption')}
${p('Methods', 'Heading1', '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>')}${p(BODY)}
${p('References', 'Heading1')}${p('Ali A. A paper. 2020.')}
<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1701" w:right="1134" w:bottom="1701" w:left="1984"/><w:pgNumType w:fmt="lowerRoman"/></w:sectPr>
</w:body></w:document>`;

test('an uploaded thesis is read for its page, its styles, its numbering and its captions', async () => {
  const file = tinyDocx(structuredThesis(), { 'word/styles.xml': strToU8(HEADING_STYLES), 'word/numbering.xml': strToU8(NUMBERING) });
  const r = await readThesisStructure(file);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.format.paper.name, 'A4');
  assert.equal(r.format.margins.binding, 1984, 'the binding edge is read from the left margin');
  assert.equal(r.format.body.font, 'Times New Roman');
  assert.equal(r.format.body.size, 12);
  assert.equal(r.format.headings.chapter, 16);
  assert.equal(r.format.headings.chapterAlign, 'center');
  assert.equal(r.format.numbering, 'decimal', 'headings numbered 1. and 1.1');
  assert.equal(r.format.captions.table, 'below', 'the table title sits under the table it names');
  assert.equal(r.format.pageNumbers.front, 'roman-lower');
  const labels = r.summary.map((s) => s.label);
  assert.ok(labels.includes('Page') && labels.includes('Body text') && labels.includes('References'));
  assert.match(r.summary.find((s) => s.label === 'Opening pages').value, /Abstract/);
});

test('a PDF, a scan and a file with no headings are reported, not turned into a template', async () => {
  const pdf = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], 'thesis.pdf');
  const pdfRead = await readThesisStructure(pdf);
  assert.equal(pdfRead.ok, false);
  assert.match(pdfRead.error, /PDF/);

  const scan = tinyDocx(`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${p('Page 1')}</w:body></w:document>`);
  const scanRead = await readThesisStructure(scan);
  assert.equal(scanRead.ok, false);
  assert.match(scanRead.error, /almost no text/);

  const noHeadings = tinyDocx(`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${p(BODY)}${p(BODY)}${p(BODY)}</w:body></w:document>`, { 'word/styles.xml': strToU8(HEADING_STYLES) });
  const flat = await readThesisStructure(noHeadings);
  assert.equal(flat.ok, false);
  assert.match(flat.error, /No heading styles/);
});

test('a file that is not a Word document at all is named as such', async () => {
  const notDocx = new File([strToU8('hello')], 'thesis.docx');
  const r = await readThesisStructure(notDocx);
  assert.equal(r.ok, false);
  assert.match(r.error, /could not be opened/);
});

test('numbering schemes are read from what Word writes', () => {
  assert.equal(schemeFrom('%1.'), 'decimal');
  assert.equal(schemeFrom('%1.%2'), 'decimal');
  assert.equal(schemeFrom('%1/%2'), 'slash');
  assert.equal(schemeFrom(''), 'none');
  assert.equal(pageName(11906, 16838), 'A4');
  assert.equal(pageName(10319, 14570), 'B5 (JIS)');
  assert.match(pageName(12000, 17000), /cm/);
});

test('a caption above its table and one below its figure are both read', () => {
  const paras = [
    { kind: 'p', text: 'Table 1: Cases' },
    { kind: 'table' },
    { kind: 'p', text: 'text after' },
    { kind: 'p', text: 'text before' },
    { kind: 'p', text: 'Figure 1: Flow', hasPicture: false },
    { kind: 'p', text: '', hasPicture: true },
  ];
  const caps = captionPlacement(paras);
  assert.equal(caps.table, 'above', 'the table stands under its title, so the title is above');
  assert.equal(caps.figure, 'above', 'the picture stands under its title, so the title is above');
});

test('the style table keeps the size and bold a style sets', () => {
  const { styles, defaults } = readStyles(HEADING_STYLES);
  assert.equal(styles.get('Heading1').size, 16);
  assert.equal(styles.get('Heading1').bold, true);
  assert.equal(styles.get('Heading1').headingLevel, 1);
  assert.equal(defaults.size, 12);
});
