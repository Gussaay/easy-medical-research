// The supervisor round: reading Word comments, deciding each one, and the two
// files that come out. The fixture is the Arabic thesis in
// tests/fixtures/arabic-thesis-supervisor.docx, which carries four comments:
// two over words in the body, one over a table cell, one point comment on a
// reference, and one of them already resolved in Word.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync } from 'fflate';

import {
  buildManifest, checkProposal, parseProposal, proposalPrompt, readComments, responseLetter, runRound,
} from './writeback/index.ts';
import type { WordComment } from './writeback/index.ts';

const FIXTURE = join(import.meta.dirname, '../../tests/fixtures/arabic-thesis-supervisor.docx');
const docx = new Uint8Array(readFileSync(FIXTURE));
const WHEN = new Date('2026-12-18T09:00:00Z');
const read = readComments(docx);
const manifest = buildManifest(docx, { now: WHEN });
const byId = new Map(manifest.paragraphs.map((p) => [p.id, p]));
const comment = (id: string): WordComment => {
  const found = read.comments.find((c) => c.id === id);
  assert.ok(found, `comment ${id} is in the file`);
  return found;
};

test('every comment is read with its author, its date, its words and its paragraph', () => {
  assert.equal(read.comments.length, 4);
  const first = comment('1');
  assert.equal(first.author, 'د. حسن');
  assert.equal(first.date, '2026-12-11T08:30:00Z');
  assert.equal(first.status, 'range');
  assert.equal(first.anchoredText, 'استبيان مُعتمد');
  assert.equal(first.paragraphId, 'p0004');
  assert.match(first.text, /أي استبيان/);
  assert.equal(first.inBody, true);
  assert.equal(first.problem, null);
});

test('the words a comment points at sit at its offsets in the paragraph it names', () => {
  for (const c of read.comments) {
    if (c.status !== 'range' || !c.paragraphId) continue;
    assert.ok(c.start !== null && c.end !== null);
    assert.equal(c.paragraphText.slice(c.start, c.end), c.anchoredText, `comment ${c.id}`);
  }
});

test('a comment over a table cell is read against that cell, not the cell before it', () => {
  const cell = comment('2');
  assert.equal(cell.paragraphId, 'p0015');
  assert.equal(cell.anchoredText, '52.8%');
  assert.equal(cell.start, 0);
  assert.equal(cell.end, 5);
  assert.equal(cell.paragraphText, '52.8%');
});

test('a comment on a hyperlink is readable, and a point comment is marked as a point', () => {
  const link = comment('4');
  assert.equal(link.status, 'range');
  assert.equal(link.anchoredText, 'دليل منظمة الصحة العالمية');
  assert.equal(link.paragraphId, 'p0005');

  const point = comment('3');
  assert.equal(point.status, 'point');
  assert.equal(point.anchoredText, '');
  assert.equal(point.paragraphId, 'p0022');
  assert.equal(point.start, point.end);
  assert.match(String(point.problem), /point/);
});

test('whether Word has the comment resolved comes from the file', () => {
  assert.equal(comment('1').resolved, false);
  assert.equal(comment('2').resolved, false);
  assert.equal(comment('3').resolved, true);
});

test('the read carries the hash of the file it came from', () => {
  assert.equal(read.sha256, manifest.source.sha256);
  assert.equal(read.sha256.length, 64);
});

// ---------------------------------------------------------------- the round

function roundWith(decisions: Record<string, { newText?: string; reason?: string }>) {
  return runRound({
    docx, manifest, comments: read.comments, decisions, author: 'Easy Research Assistant', now: WHEN,
  });
}

test('one applied comment, one reason and one open comment come out as a row each', () => {
  const applied = byId.get('p0004')!.text.replace('استبيان مُعتمد', 'استبيان مُعتمد ومُحكَّم');
  const result = roundWith({
    '1': { newText: applied },
    '2': { reason: 'النسبة صحيحة، والمجموع لا يشمل أربع حالات ناقصة البيانات.' },
  });

  assert.equal(result.rows.length, 4);
  const rowOf = (id: string) => result.rows.find((r) => r.comment.id === id)!;
  assert.equal(rowOf('1').outcome, 'applied');
  assert.equal(rowOf('1').newText, applied);
  assert.equal(rowOf('2').outcome, 'reason');
  assert.equal(rowOf('2').reason, 'النسبة صحيحة، والمجموع لا يشمل أربع حالات ناقصة البيانات.');
  assert.equal(rowOf('3').outcome, 'open');
  assert.equal(result.receipt.comments, 4);
  assert.equal(result.receipt.applied, 1);
  assert.equal(result.receipt.reasons, 1);
  assert.equal(result.receipt.open, 2);
  assert.ok(result.docx, 'a file was written');

  // The applied comment is really in the delivered file, as a tracked change.
  const xml = new TextDecoder().decode(unzipSync(result.docx!)[('word/document.xml')]);
  assert.match(xml, /<w:ins [^>]*>/, 'the edit is an insertion');
  assert.match(xml, /<w:delText[^>]*>/, 'and a deletion');
  assert.ok(xml.includes('<w:commentRangeStart w:id="1"/>'), 'the comment anchor is still there');
});

test('a comment whose paragraph the engine refuses is shown as refused, with the reason', () => {
  const link = byId.get('p0005')!.text.replace('دليل منظمة الصحة العالمية', 'معايير 2006');
  const result = roundWith({ '4': { newText: link } });
  const row = result.rows.find((r) => r.comment.id === '4');
  assert.ok(row);
  assert.equal(row.outcome, 'refused');
  assert.equal(row.code, 'CHANGE_TOUCHES_HYPERLINK');
  assert.match(String(row.message), /hyperlink/);
  assert.equal(row.newText, null);
  assert.equal(result.docx, null, 'nothing was written when the only decision was refused');
  assert.equal(result.receipt.refused, 1);
});

test('two comments on one paragraph cannot both be applied in one pass, and the second says so', () => {
  const text = byId.get('p0004')!.text;
  const twin: WordComment = { ...comment('1'), id: 'twin' };
  const result = runRound({
    docx,
    manifest,
    comments: [comment('1'), twin],
    decisions: { '1': { newText: text.replace('مُعتمد', 'موثّق') }, twin: { newText: text.replace('مُعتمد', 'مُحكَّم') } },
    now: WHEN,
  });
  assert.equal(result.rows[0].outcome, 'applied');
  assert.equal(result.rows[1].outcome, 'refused');
  assert.equal(result.rows[1].code, 'ANOTHER_COMMENT_CHANGED_THIS_PARAGRAPH');
});

test('the receipt links the file that went in to the file that comes out', () => {
  const applied = byId.get('p0015')!.text.replace('52.8%', '52.9%');
  const result = roundWith({ '2': { newText: applied } });
  assert.equal(result.receipt.before, manifest.source.sha256);
  assert.ok(result.receipt.after && result.receipt.after !== result.receipt.before);
  const again = readComments(result.docx!);
  assert.equal(again.sha256, result.receipt.after, 'the hash is of the delivered file');
  assert.equal(again.comments.length, 4, 'the comments travel with the file');
});

// ---------------------------------------------------------------- proposals

test('a proposal that brings in a reference or a year is refused outright', () => {
  const check = checkProposal({
    original: 'أظهرت النتائج تحسّنًا ملحوظًا.',
    proposed: 'أظهرت النتائج تحسّنًا ملحوظًا (Smith et al., 2021).',
    comment: 'ادعم العبارة بمرجع.',
  });
  assert.equal(check.ok, false);
  assert.deepEqual(check.problems.map((p) => p.code), ['ADDS_CITATION']);
  assert.equal(check.problems[0].severity, 'block');
});

test('a proposal that brings in a number is offered, but flagged for the person to check', () => {
  const check = checkProposal({
    original: 'بلغت النسبة 52.8% من العينة.',
    proposed: 'بلغت النسبة 52.9% من العينة.',
    comment: 'النسبة لا تساوي مجموع الفئتين. راجع الحساب.',
  });
  assert.equal(check.ok, true, 'a recomputation the supervisor asked for is not fabrication');
  assert.deepEqual(check.problems.map((p) => p.code), ['ADDS_NUMBER']);
  assert.equal(check.problems[0].severity, 'warn');
});

test('a proposal that changes nothing, or comes back empty, is not offered', () => {
  assert.equal(checkProposal({ original: 'نص الفقرة', proposed: 'نص الفقرة', comment: 'x' }).ok, false);
  assert.equal(checkProposal({ original: 'نص الفقرة', proposed: '  ', comment: 'x' }).ok, false);
  assert.equal(checkProposal({ original: 'نص الفقرة', proposed: 'NO_EDIT', comment: 'x' }).ok, false);
  const long = checkProposal({ original: 'نص', proposed: 'نص '.repeat(400), comment: 'x' });
  assert.equal(long.ok, false);
  assert.ok(long.problems.some((p) => p.code === 'TOO_LONG'));
});

test('a plain revision of the paragraph passes cleanly', () => {
  const check = checkProposal({
    original: 'تم جمع البيانات باستخدام استبيان مُعتمد.',
    proposed: 'تم جمع البيانات باستخدام استبيان مُعتمد ومُحكَّم.',
    comment: 'اذكر أن الاستبيان محكّم.',
  });
  assert.equal(check.ok, true);
  assert.deepEqual(check.problems, []);
});

test('what the model returns is read as an edit, a refusal, or unusable', () => {
  assert.deepEqual(parseProposal('```\nNO_EDIT\n```'), { kind: 'none' });
  assert.deepEqual(parseProposal(''), { kind: 'none' });
  assert.deepEqual(parseProposal('"النص المعدل"'), { kind: 'edit', text: 'النص المعدل' });
  assert.deepEqual(parseProposal('```text\nالنص المعدل\n```'), { kind: 'edit', text: 'النص المعدل' });
  assert.equal(parseProposal('x'.repeat(7000)).kind, 'invalid');
});

test('the proposal instruction forbids invented numbers and references, in both languages', () => {
  const ar = proposalPrompt({
    comment: 'أي استبيان؟', anchoredText: 'استبيان مُعتمد', paragraphText: 'الفقرة', language: 'ar',
  });
  assert.match(ar, /لا تضف رقمًا أو سنة أو مرجعًا/);
  assert.match(ar, /NO_EDIT/);
  assert.ok(ar.includes('أي استبيان؟'));
  assert.ok(ar.includes('استبيان مُعتمد'));

  const en = proposalPrompt({
    comment: 'Which questionnaire?', anchoredText: 'a validated questionnaire', paragraphText: 'The paragraph', language: 'en',
  });
  assert.match(en, /Do not add any number, year, reference or claim/);
  assert.match(en, /NO_EDIT/);
});

// ---------------------------------------------------------------- the letter

function letterFor(result: ReturnType<typeof roundWith>, language: 'ar' | 'en') {
  const bytes = responseLetter({
    rows: result.rows,
    receipt: result.receipt,
    meta: {
      fileName: 'arabic-thesis-supervisor.docx', date: WHEN, language,
    },
  });
  return new TextDecoder().decode(unzipSync(bytes)['word/document.xml']);
}

test('the response letter has one row per comment, with the words, the edit or the reason', () => {
  const applied = byId.get('p0004')!.text.replace('استبيان مُعتمد', 'استبيان مُعتمد ومُحكَّم');
  const result = roundWith({
    '1': { newText: applied },
    '2': { reason: 'النسبة صحيحة، والمجموع لا يشمل أربع حالات ناقصة البيانات.' },
  });
  const xml = letterFor(result, 'ar');

  assert.match(xml, /<w:tbl>/, 'the letter is a table');
  assert.match(xml, /<w:bidiVisual\/>/, 'and reads right to left');
  assert.equal((xml.match(/<w:tr>/g) ?? []).length, result.rows.length + 1, 'a header and one row per comment');
  for (const row of result.rows) {
    assert.ok(xml.includes(row.comment.text.slice(0, 20)), `the comment of row ${row.number} is in the letter`);
  }
  assert.ok(xml.includes('استبيان مُعتمد'), 'the words the comment points at are in the letter');
  assert.ok(xml.includes('ومُحكَّم'), 'the edit that was made is in the letter');
  assert.ok(xml.includes('أربع حالات ناقصة البيانات'), 'the reason that was given is in the letter');
  assert.ok(xml.includes(result.receipt.before), 'the hash of the reviewed file is in the letter');
  assert.ok(xml.includes(String(result.receipt.after)), 'the hash of the delivered file is in the letter');
  assert.match(xml, /خطاب الرد على ملاحظات المشرف/);
});

test('the letter can be written in English for a supervisor who reads English', () => {
  const result = roundWith({ '1': { reason: 'The questionnaire is cited in chapter two.' } });
  const xml = letterFor(result, 'en');
  assert.match(xml, /Response to supervisor comments/);
  assert.match(xml, /Not applied, with the reason/);
  assert.ok(xml.includes('The questionnaire is cited in chapter two.'));
});
