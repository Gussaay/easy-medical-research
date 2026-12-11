import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileMonth, markListed, normIssn, parseDiscontinued } from './scopusParse.js';
import { buildIndex, findJournal, monthText, normTitle, warning } from './scopus.js';

const SHEETS = [
  { name: 'Scopus Sources Nov. 2026', rows: [['Sourcerecord ID', 'Source Title', 'ISSN', 'EISSN', 'Active or Inactive'], ['1', 'Lancet', '01406736', '1474547X', 'Active']] },
  { name: 'Discontinued Titles Nov. 2026', rows: [
    ['Status (recently discontinued titles in bold): November 2026', '', '', '', '', '', 'FINAL COVERAGE'],
    ['Sourcerecord ID', 'Source Title (newly added titles are highlighted in red)', 'ISSN', 'EISSN', 'Publisher', 'Indexation Change', 'Year', 'Volume', 'Issue', 'Page Range'],
    ['11', 'Journal of Fast Results', '1234-5678', '', 'Quick Press', 'Discontinuation', '2024', '13', '1', '1-9'],
    ['12', 'The Journal of Policy & Change', '', '2345-678x', 'P Ltd', 'Journal change policy', '2025', '', '', ''],
    ['13', 'Journal of Fast Results', '1234-5678', '', 'Quick Press', 'Discontinuation', '2024', '13', '1', '1-9'],
  ] },
];

test('reads the discontinued sheet, not the full source list', () => {
  const r = parseDiscontinued(SHEETS);
  assert.equal(r.sheet, 'Discontinued Titles Nov. 2026');
  assert.equal(r.items.length, 2);
  assert.deepEqual(r.items[0], ['Journal of Fast Results', '12345678', '', 'Quick Press', '2024', '', 'vol. 13, issue 1']);
  assert.equal(r.items[1][2], '2345678X');
  assert.equal(r.items[1][5], 'Journal change policy');
  assert.equal(normIssn('2041-172x'), '2041172X');
  assert.equal(normIssn('12-34'), '');
});

test('knows which titles are new this month', () => {
  assert.equal(fileMonth('ext_list_Nov_2026.xlsx'), '2026-11');
  assert.equal(fileMonth('list.xlsx'), '');
  const items = parseDiscontinued(SHEETS).items;
  const marked = markListed(items, [items[0].concat('2026-05')], '2026-11');
  assert.equal(marked[0][7], '2026-05');
  assert.equal(marked[1][7], '2026-11');
  assert.equal(markListed(items, null, '2026-11')[1][7], '');
  assert.equal(monthText('2026-11'), 'November 2026');
  assert.equal(monthText('2026-11', true), 'نوفمبر 2026');
});

test('matches on ISSN first, and on the full name only when it is safe', () => {
  const index = buildIndex({ month: '2026-11', items: markListed(parseDiscontinued(SHEETS).items, [], '2026-11') });
  assert.equal(findJournal(index, { issns: ['1234-5678'], title: 'Something else' })?.how, 'issn');
  assert.equal(findJournal(index, { title: 'journal of policy and change' })?.how, 'title');
  assert.equal(normTitle('The Journal of Policy & Change'), 'journal of policy and change');
  // Same name, different ISSN: another journal.
  assert.equal(findJournal(index, { issns: ['9999-9999'], title: 'Journal of Fast Results' }), null);
  assert.equal(findJournal(index, { title: 'Lancet' }), null);
  assert.equal(findJournal(index, { title: 'Jou' }), null);
  assert.equal(findJournal(null, { title: 'Journal of Fast Results' }), null);
});

test('the warning says what it means for the person', () => {
  const index = buildIndex({ items: [['Journal of Fast Results', '12345678', '', 'Q', '2024', '', 'vol. 13, issue 1', '2026-11']] });
  const hit = findJournal(index, { issns: ['12345678'] });
  const choose = warning(hit, { choosing: true });
  assert.match(choose.head, /stopped indexing Journal of Fast Results \(November 2026 list\)/);
  assert.match(choose.body, /may not count for promotion/);
  assert.match(choose.body, /Scopus Q1/);
  assert.match(choose.body, /2024 \(vol\. 13, issue 1\)/);
  assert.match(warning(hit, { paperYear: 2019 }).body, /most likely still in Scopus/);
  assert.match(warning(hit, { paperYear: 2025 }).body, /not in Scopus/);
  assert.match(warning(hit, { ar: true, choosing: true }).head, /أوقفت Scopus/);
  assert.equal(warning(null), null);
  assert.match(warning(findJournal(index, { title: 'Journal of Fast Results' })).note, /name only/);
});

test('the list shipped with the app is Elsevier’s and well formed', () => {
  const list = JSON.parse(readFileSync(new URL('../../public/data/scopus-discontinued.json', import.meta.url), 'utf8'));
  assert.ok(list.count > 500);
  assert.equal(list.items.length, list.count);
  assert.match(list.page, /^https:\/\/www\.elsevier\.com\//);
  assert.match(list.month, /^\d{4}-\d{2}$/);
  for (const row of list.items) {
    assert.equal(row.length, 8);
    assert.ok(row[0]);
    assert.ok(!row[1] || /^\d{7}[\dX]$/.test(row[1]));
  }
  const index = buildIndex(list);
  assert.ok(index.byIssn.size > 500);
});
