import test from 'node:test';
import assert from 'node:assert/strict';
import {
  pagesOf, withMarkers, sourceOf, findQuote, checkCell, rowsFromReply, summaryFromReply, asPages,
  compareFromReply, citedFromReply, tableRows, toCsv, columnOf, rankForQuestion, extractPrompt, fileNameFor,
} from './reading.js';

const pdfText = '\n--- Page 1 ---\nZinc for diarrhoea in children. Methods: a randomised trial in Khartoum.\n--- Page 2 ---\nWe enrolled 240 children aged 6 to 59 months. Zinc 20 mg daily for 10 days reduced the duration of diarrhoea by 18 hours.\n--- Page 3 ---\nLimitations: single centre, no blinding of carers.';
const doc = { id: 'd1', name: 'zinc-trial.pdf', pages: pagesOf(pdfText) };

test('pages come back in order and markers go back in', () => {
  assert.equal(doc.pages.length, 3);
  assert.match(doc.pages[1], /240 children/);
  assert.match(withMarkers(doc.pages), /--- Page 3 ---\nLimitations/);
  assert.deepEqual(pagesOf('no markers here'), ['no markers here']);
});

test('a quote is found on its page, even with small differences', () => {
  assert.deepEqual(findQuote('We enrolled 240 children aged 6 to 59 months', doc.pages), { found: true, page: 2, exact: true });
  const near = findQuote('“zinc 20 mg daily for 10 days reduced the duration of diarrhoea by 18 hours”', doc.pages);
  assert.equal(near.found, true);
  assert.equal(near.page, 2);
  assert.equal(findQuote('Zinc cured every child within a day', doc.pages).found, false);
  const lib = sourceOf({ id: 'p1', title: 'T', abstract: 'Mortality fell by 12% in the intervention arm.', authors: [{ family: 'Ali' }, { family: 'Omer' }], year: 2021 });
  assert.equal(lib.cite, 'Ali et al., 2021');
  assert.deepEqual(findQuote('mortality fell by 12%', lib.pages), { found: true, page: null, exact: true });
});

test('a cell names the right page, flags a wrong page and an invented quote', () => {
  assert.equal(checkCell({ v: '240 children, 6–59 months', q: 'We enrolled 240 children aged 6 to 59 months', p: 2 }, doc.pages).check, 'found');
  const moved = checkCell({ v: 'single centre', q: 'single centre, no blinding of carers', p: 1 }, doc.pages);
  assert.equal(moved.check, 'moved');
  assert.equal(moved.page, 3);
  assert.equal(checkCell({ v: '300 children', q: 'We enrolled 300 infants from five hospitals', p: 2 }, doc.pages).check, 'not-found');
  assert.equal(checkCell({ v: 'not stated', q: '' }, doc.pages).check, 'not-stated');
  assert.equal(checkCell({ v: 'something', q: '' }, doc.pages).check, 'not-found');
});

test('extraction rows keep every paper and column, matched by number', () => {
  const sources = [sourceOf(doc), sourceOf({ id: 'p2', title: 'ORS study', abstract: 'Low-osmolarity ORS in 90 infants in Egypt.', year: 2019 })];
  const cols = [columnOf('participants'), columnOf('region'), columnOf('Cost per child')];
  assert.equal(cols[2].custom, true);
  const reply = { papers: [
    { n: 2, rel: 'partly', cells: { participants: { v: '90 infants', q: 'Low-osmolarity ORS in 90 infants in Egypt' }, region: { v: 'Egypt', q: 'in 90 infants in Egypt' } } },
    { n: 1, rel: 'yes', why: 'zinc trial', cells: { participants: { v: '240 children', q: 'We enrolled 240 children', p: 2 }, region: { v: 'Khartoum', q: 'a randomised trial in Khartoum', p: 1 } } },
  ] };
  const rows = rowsFromReply(reply, sources, cols);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].cells.participants.page, 2);
  assert.equal(rows[0].cells.region.check, 'found');
  assert.equal(rows[1].cells.participants.check, 'found');
  assert.equal(rows[1].cells[cols[2].id].check, 'not-stated');
  const prompt = extractPrompt({ question: 'Does zinc shorten diarrhoea?', columns: cols, sources });
  assert.match(prompt, /--- Page 2 ---/);
  assert.match(prompt, /abstract only/);
  const csv = toCsv(tableRows({ columns: cols, rows }));
  assert.ok(csv.startsWith('﻿'));
  assert.match(csv, /"""We enrolled 240 children"" \(page 2\)"/);
  assert.match(csv, /\(abstract\)/);
  assert.equal(fileNameFor('Does zinc shorten diarrhoea?', 'csv'), 'Does-zinc-shorten-diarrhoea.csv');
});

test('ranking puts the papers about the question first', () => {
  const s = [sourceOf({ id: 'a', title: 'Malaria nets', abstract: 'bed nets' }), sourceOf(doc)];
  assert.equal(rankForQuestion('zinc diarrhoea children', s)[0].source.key, 'doc:d1');
});

test('summary, comparison and cited answers are checked against the paper', () => {
  const src = sourceOf(doc);
  const sum = summaryFromReply({ aim: { v: 'Does zinc help?', q: 'Zinc for diarrhoea in children', p: 1 }, findings: { v: '18 hours shorter', q: 'reduced the duration of diarrhoea by 18 hours', p: 2 }, bottom: { v: 'Give zinc.' }, questions: ['Was it blinded?', ''] }, src);
  assert.equal(sum.parts.findings.check, 'found');
  assert.equal(sum.parts.design.check, 'not-stated');
  assert.deepEqual(sum.questions, ['Was it blinded?']);

  const two = [src, sourceOf({ id: 'p2', title: 'ORS', abstract: 'ORS in 90 infants in Egypt.' })];
  const cmp = compareFromReply({ aspects: { participants: [{ n: 1, v: '240', q: 'We enrolled 240 children', p: 2 }, { n: 2, v: '90 infants', q: 'ORS in 90 infants' }] }, agree: 'both children', differ: 'size' }, two, [columnOf('participants')]);
  assert.equal(cmp.rows[0].cells[0].page, 2);
  assert.equal(cmp.rows[0].cells[1].check, 'found');

  const ans = citedFromReply({ parts: [
    { t: 'Zinc shortened diarrhoea by 18 hours.', src: [{ n: 1, p: 2, q: 'reduced the duration of diarrhoea by 18 hours' }] },
    { t: 'It also cut deaths.', src: [{ n: 1, p: 2, q: 'zinc reduced deaths by half' }] },
    { t: 'Made up source.', src: [{ n: 9, p: 1, q: 'x y z' }] },
  ] }, two);
  assert.equal(ans.parts[0].supported, true);
  assert.equal(ans.parts[0].cites[0].page, 2);
  assert.equal(ans.parts[1].supported, false);
  assert.equal(ans.parts[2].cites.length, 0);

  const copied = citedFromReply({ parts: [
    { t: 'statement', src: [{ n: 1, p: 7, q: 'exact words' }] },
    { t: 'Zinc shortened diarrhoea by 18 hours.', src: [{ n: 1, p: 2, q: 'reduced the duration of diarrhoea by 18 hours' }] },
  ] }, two);
  assert.equal(copied.parts.length, 1, 'a statement copied from the template is dropped');
  assert.equal(copied.placeholders, 1);
});

test('meta-analysis export takes only the numbers written in the cells', async () => {
  const { parseEffect, parseGroups, metaRows } = await import('./reading.js');
  assert.deepEqual(parseEffect('OR 0.62 (95% CI 0.45-0.85), p = 0.003'), { measure: 'OR', est: 0.62, lo: 0.45, hi: 0.85, p: '0.003' });
  assert.equal(parseEffect('Mean difference -1.2 kg (95% CI -2.0 to -0.4)').measure, 'MD');
  assert.equal(parseEffect('mortality fell from 12% to 8%'), null);
  assert.equal(parseEffect('OR 3.1 (95% CI 0.4-0.9)'), null, 'an estimate outside its CI is not taken');
  assert.deepEqual(parseGroups('12/60 vs 20/58'), { e1: 12, n1: 60, e2: 20, n2: 58 });
  const rows = metaRows({ rows: [
    { cite: 'Ali, 2020', year: 2020, kind: 'pdf', rel: 'yes', cells: { effect: { value: 'RR 0.5 (95% CI 0.25-1.0)', quote: 'RR 0.5', page: 3, check: 'found' } } },
    { cite: 'Off topic', rel: 'no', cells: {} },
  ] });
  assert.equal(rows.length, 2);
  const [h, r] = rows;
  assert.equal(r[h.indexOf('yi_log')], -0.6931);
  assert.equal(r[h.indexOf('effect_where')], 'page 3');
});

test('a library paper with a journal page range is read as text, not as PDF pages', () => {
  const lib = sourceOf({ id: 'p9', title: 'Zinc trial', year: 2020, pages: '112-120', authors: [{ family: 'Ali' }], abstract: 'Zinc shortened diarrhoea by 18 hours.' });
  assert.equal(lib.kind, 'abstract');
  assert.deepEqual(lib.pages, ['Zinc shortened diarrhoea by 18 hours.']);
  const ranked = rankForQuestion('does zinc shorten diarrhoea in children', [lib]);
  assert.equal(ranked[0].source.key, 'lib:p9');
  assert.ok(ranked[0].score > 0);
  assert.equal(findQuote('zinc shortened diarrhoea', lib.pages).found, true);
  assert.equal(withMarkers(lib.pages).includes('--- Page'), false);
});

test('page text handed in as a plain string does not break the readers', () => {
  assert.equal(withMarkers('one long page of text'), 'one long page of text');
  assert.equal(findQuote('one long page', 'one long page of text').found, true);
  assert.deepEqual(asPages('112-120'), ['112-120']);
  assert.deepEqual(asPages(undefined), []);
});
