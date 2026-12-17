import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AUDIT_TSV_COLUMNS, auditTsv } from './refAudit.js';

// A real shaped result set: one verified reference with a record, one that the
// index had nothing for, and one whose typed text carries a tab and a newline.
const RESULTS = [
  {
    number: 1,
    state: 'verified',
    raw: 'Eltayeb QA, Ahmed SM. Oral rehydration therapy in children. Sudan J Paediatr. 2025;15(2):112-20.',
    record: { title: 'Oral rehydration therapy in children', journal: 'Sudan Journal of Paediatrics', year: 2025, doi: '10.24911/SJP.2025.15.2.112', authors: [{ family: 'Eltayeb' }, { family: 'Ahmed' }] },
    index: 'Crossref',
    checkedAt: '2026-12-18T00:10:00Z',
  },
  { number: 2, state: 'no-index-record', raw: 'Ministry of Health. Annual report. Khartoum; 2024.', record: null, index: 'PubMed', checkedAt: '2026-12-18T00:10:00Z' },
  { number: 3, state: 'unverified', raw: 'Omar K.\tA title\nsplit over lines. 2019.', record: null, index: 'Crossref' },
];

test('the TSV audit is one header line and one row per reference', () => {
  const tsv = auditTsv(RESULTS);
  const lines = tsv.split('\n');
  assert.equal(lines.at(-1), '', 'the file ends with a newline');
  const rows = lines.slice(0, -1);
  assert.equal(rows.length, RESULTS.length + 1);
  assert.equal(rows[0], AUDIT_TSV_COLUMNS.join('\t'));
  assert.equal(rows[0], 'number\tstate\ttyped\ttitle\tjournal\tyear\tdoi\tindex\tauthors\tcheckedAt');
});

test('every row has the header\'s column count, and tabs or newlines inside a reference never split it', () => {
  const rows = auditTsv(RESULTS).split('\n').slice(0, -1);
  const width = AUDIT_TSV_COLUMNS.length;
  for (const row of rows) assert.equal(row.split('\t').length, width, `row keeps ${width} columns: ${row}`);
  // The typed text keeps its words, with the tab and the line break turned into single spaces.
  assert.ok(rows[3].startsWith('3\tunverified\tOmar K. A title split over lines. 2019.\t'), rows[3]);
  // A reference with no index record leaves the record columns empty rather than writing "undefined".
  assert.equal(rows[2].split('\t')[3], '');
  assert.ok(!/undefined|null/.test(auditTsv(RESULTS)));
});

test('the verified row carries the record and the author comparison', () => {
  const cells = auditTsv(RESULTS).split('\n')[1].split('\t');
  assert.equal(cells[0], '1');
  assert.equal(cells[1], 'verified');
  assert.equal(cells[3], 'Oral rehydration therapy in children');
  assert.equal(cells[4], 'Sudan Journal of Paediatrics');
  assert.equal(cells[5], '2025');
  assert.equal(cells[6], '10.24911/SJP.2025.15.2.112');
  assert.equal(cells[7], 'Crossref');
  assert.equal(cells[8], '', 'the typed authors match the record, so nothing is added');
  assert.equal(cells[9], '2026-12-18T00:10:00Z');
});

test('an empty audit still writes the header', () => {
  assert.equal(auditTsv([]), `${AUDIT_TSV_COLUMNS.join('\t')}\n`);
});
