import test from 'node:test';
import assert from 'node:assert/strict';
import { outline } from './outline.js';
import { splitSections } from './manuscript.js';
import { reviewUnits } from './fullreview.js';

const docOf = (lines) => ({ paras: lines.map((o, i) => ({ id: `p${i}`, o })) });
const filler = 'This paragraph has enough words in it to be read as running text and not as a heading of any kind at all here.';

test('a questionnaire appendix stays one part, not a chapter per item (owner test, 2026-12-16)', () => {
  const doc = docOf(['INTRODUCTION', filler, 'METHODS', filler, 'REFERENCES', '1. Ali A. A paper. 2020.',
    'APPENDIX 1: QUESTIONNAIRE', 'SECTION A: SOCIODEMOGRAPHIC DATA', '1. Age of the mother', 'SECTION B: FEEDING PRACTICES', '2. Breastfeeding']);
  const top = outline(doc);
  assert.deepEqual(top.map((n) => n.kind), ['introduction', 'methods', 'references', 'appendix']);
  const units = reviewUnits(doc, top);
  assert.equal(units.find((u) => u.kind === 'appendix').skip, 'appendix');
});

test('the Arabic abstract of an English thesis is left out of English checks', () => {
  const arabic = 'هدفت هذه الدراسة إلى تحديد مدى انتشار فشل النمو بين الأطفال في مركز مايقوما للأيتام في الخرطوم السودان وعوامله المرتبطة';
  const doc = docOf(['ABSTRACT', filler, 'الملخص', arabic, 'INTRODUCTION', filler, filler]);
  const top = outline(doc);
  const ar = top.find((n) => n.arabic);
  assert.ok(ar, 'the Arabic part is marked');
  assert.equal(reviewUnits(doc, top).find((u) => u.top === ar.key).skip, 'arabic');
});

test('the abstract does not take the contents pages or the Arabic abstract with it', () => {
  const text = ['Abstract', 'Background: Failure to thrive is common.', 'الملخص', 'هدفت هذه الدراسة إلى تحديد مدى انتشار فشل النمو', 'Table of contents', 'Introduction ........ 1', 'Methods ........ 5', 'Introduction', 'Text.'].join('\n');
  const s = splitSections(text);
  assert.equal(s.abstract, 'Background: Failure to thrive is common.');
  assert.match(s.abstractAr, /هدفت/);
  assert.match(s.contents, /Methods/);
});

test('in a paper written in Arabic the Arabic abstract is the abstract', () => {
  const s = splitSections(['الملخص', 'هدفت هذه الدراسة إلى تحديد مدى انتشار فشل النمو بين الأطفال في الخرطوم'].join('\n'));
  assert.match(s.abstract, /هدفت/);
});

test('the cover page is not a chapter, and "CHAPTER ONE" starts the introduction after a structured abstract', () => {
  const lines = ['UNIVERSITY OF KHARTOUM', 'FACULTY OF MEDICINE', 'Prevalence of Failure to Thrive among Infants in an Orphanage, Khartoum', 'By Dr A B', 'Supervisor: Dr C D', '2025',
    'ABSTRACT', 'Background', filler, 'Methods', filler, 'CHAPTER ONE', 'INTRODUCTION', filler, 'CHAPTER TWO', 'LITERATURE REVIEW', filler];
  const doc = docOf(lines);
  const top = outline(doc);
  assert.deepEqual(top.map((n) => n.kind), ['cover', 'cover', 'abstract', 'introduction', 'literature']);
  const units = reviewUnits(doc, top);
  assert.ok(units.filter((u) => u.kind === 'cover').every((u) => u.skip === 'cover'));
  assert.ok(!units.find((u) => u.kind === 'abstract').ids.includes('p13'), 'the introduction is not read as part of the abstract');
});

test('the Arabic singular ملحق is an appendix, in the outline and in the sections (review 1.0.55)', () => {
  const doc = docOf(['INTRODUCTION', filler, 'METHODS', filler, 'REFERENCES', '1. Ali A. A paper. 2020.',
    'ملحق 1: الاستبيان', 'القسم أ: البيانات الديموغرافية', '1. عمر الأم']);
  const top = outline(doc);
  assert.equal(top.at(-1).kind, 'appendix');
  assert.equal(reviewUnits(doc, top).find((u) => u.kind === 'appendix').skip, 'appendix');
  const s = splitSections(['Introduction', 'Text here.', 'ملحق (2)', 'نموذج الموافقة'].join('\n'));
  assert.ok(Object.keys(s).includes('appendix') || JSON.stringify(s).includes('appendix'), 'splitSections finds the appendix');
});
