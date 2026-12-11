import test from 'node:test';
import assert from 'node:assert/strict';
import { isTableRow, makeRow, rowCells, tableRuns } from './tables.js';
import { docxXmlToText } from './manuscript.js';
import { newDoc, toParagraphs } from './tracked.js';
import { headingLevel, outline } from './outline.js';

const cell = (t) => `<w:tc><w:tcPr><w:tcW w:w="100"/></w:tcPr><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:tc>`;
const row = (...c) => `<w:tr><w:trPr/>${c.map(cell).join('')}</w:tr>`;
const p = (t) => `<w:p><w:pPr><w:pStyle w:val="Normal"/></w:pPr><w:r><w:t>${t}</w:t></w:r></w:p>`;

test('a Word table is read as one line a row, not one line a cell', () => {
  const xml = `<w:body>${p('3.2 Study area')}<w:tbl><w:tblPr/><w:tblGrid/>${row('Room', 'Number of bed', 'Number of infant')}${row('Room zero A', '24 beds', '20 infants')}</w:tbl>${p('The unit has two rooms.')}</w:body>`;
  assert.equal(docxXmlToText(xml), '3.2 Study area\n| Room | Number of bed | Number of infant |\n| Room zero A | 24 beds | 20 infants |\nThe unit has two rooms.');
});

test('a cell with two paragraphs, a "|" and an empty row', () => {
  const xml = `<w:tbl>${row('A', 'B')}<w:tr>${cell('')}${cell('')}</w:tr><w:tr><w:tc><w:p><w:r><w:t>one</w:t></w:r></w:p><w:p><w:r><w:t>two | three</w:t></w:r></w:p></w:tc>${cell('x')}</w:tr></w:tbl>`;
  assert.equal(docxXmlToText(xml), '| A | B |\n| one / two / three | x |');
});

test('rows: cells, making, runs', () => {
  assert.ok(isTableRow('| a | b |'));
  assert.ok(!isTableRow('a | b'));
  assert.deepEqual(rowCells('| a |  b c | |'), ['a', 'b c', '']);
  assert.equal(makeRow(['a', ' b ', 'c|d']), '| a | b | c/d |');
  const runs = tableRuns(['x', '| a |', '| b |', 'y'], (s) => s);
  assert.deepEqual(runs.map((r) => [r.table, r.items.length]), [[false, 1], [true, 2], [false, 1]]);
});

test('a row stays its own paragraph when PDF lines are joined', () => {
  assert.deepEqual(toParagraphs('The beds are listed below\n| Room | Beds |\n| A | 24 |\nand more text.'), ['The beds are listed below', '| Room | Beds |', '| A | 24 |', 'and more text.']);
});

test('table cells read as lines are not headings', () => {
  for (const s of ['24 beds', '20 infants', '1 month - 2 months', '5 months – 6 months', '15 January', 'To determine risk factors of failure to thrive', '| Room | Beds |']) {
    assert.equal(headingLevel(s), 0, s);
  }
  assert.equal(headingLevel('3.2. MATERIAL AND METHODS'), 2);
  assert.equal(headingLevel('1 Introduction'), 1);
});

test('"Results" under "Chapter Four: Results" stays in the same chapter', () => {
  const doc = newDoc('CHAPTER FOUR: RESULTS\nResult:\nA total of 120 infants were studied in the unit during the period.\nCHAPTER FIVE: DISCUSSION\nThe prevalence was high compared with other studies.', { lines: true });
  const tree = outline(doc);
  assert.deepEqual(tree.map((n) => n.title), ['CHAPTER FOUR: RESULTS', 'CHAPTER FIVE: DISCUSSION']);
});

test('the Word download writes rows back as a real table', async () => {
  const { docParts } = await import('./manudoc.js');
  const { trackedDocx } = await import('./docx.js');
  const doc = newDoc('Intro\n| Room | Beds |\n| A | 24 |', { lines: true });
  doc.paras[2].t = '| A | 30 |';
  const parts = docParts(doc);
  assert.deepEqual(parts[2].cells, [[['=', 'A']], [['-', '24'], ['+', '30']]]);
  const blob = trackedDocx(parts);
  const { unzipSync, strFromU8 } = await import('fflate');
  const xml = strFromU8(unzipSync(new Uint8Array(await blob.arrayBuffer()))['word/document.xml']);
  assert.equal((xml.match(/<w:tbl>/g) || []).length, 1);
  assert.equal((xml.match(/<w:tr>/g) || []).length, 2);
  assert.match(xml, /<w:del [^>]*><w:r><w:delText xml:space="preserve">24<\/w:delText>/);
});
