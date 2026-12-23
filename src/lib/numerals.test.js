import test from 'node:test';
import assert from 'node:assert/strict';
import { arabicProseText, hasArabic, isTechnicalRun } from './numerals.js';
import { toArabicIndic, formatNumber, BRAND } from './brand.js';

test('Arabic prose: digits become Arabic-Indic (owner, 18 Dec 2026)', () => {
  assert.equal(arabicProseText('قُرئ 35 من 69 مرجعًا'), 'قُرئ ٣٥ من ٦٩ مرجعًا');
  assert.equal(arabicProseText('أنشأ 12 مشروعًا.'), 'أنشأ ١٢ مشروعًا.');
  assert.equal(arabicProseText('3 مراجع و4 أوراق'), '٣ مراجع و٤ أوراق');
});

test('English text and text without digits are left exactly as they are', () => {
  assert.equal(arabicProseText('Read 35 of 69 references'), 'Read 35 of 69 references');
  assert.equal(arabicProseText('قُرئت المراجع كلها'), 'قُرئت المراجع كلها');
  assert.equal(arabicProseText(''), '');
  assert.equal(hasArabic('35 of 69'), false);
  assert.equal(hasArabic('٣٥ من ٦٩'), true);
});

test('a technical value keeps its Latin digits: citations, DOIs, p values, dates, percentages', () => {
  // In-text citation markers and the reference list stay Latin, or the citation breaks.
  assert.equal(arabicProseText('كما ورد [12] في الدراسة'), 'كما ورد [12] في الدراسة');
  assert.equal(arabicProseText('القيمة p < 0.05 عند 95%'), 'القيمة p < 0.05 عند 95%');
  assert.equal(arabicProseText('نُشر في 2026-12-18'), 'نُشر في 2026-12-18');
  assert.equal(arabicProseText('doi 10.1002/abc123'), 'doi 10.1002/abc123');
  assert.equal(arabicProseText('التصنيف ICD-10'), 'التصنيف ICD-10');
  assert.equal(arabicProseText('جائحة COVID-19'), 'جائحة COVID-19');
  assert.equal(arabicProseText('المتوسط 1,250 مريضًا'), 'المتوسط 1,250 مريضًا');
});

test('a prose number keeps converting beside Arabic punctuation', () => {
  assert.equal(arabicProseText('النتيجة: 12 مريضًا، و(35) آخرون'), 'النتيجة: ١٢ مريضًا، و(٣٥) آخرون');
  assert.equal(isTechnicalRun('12 مرجعًا', 0, 2), false);
  assert.equal(isTechnicalRun('ICD-10', 4, 6), true);
});

test('the numeral policy and the helpers agree with the owner decision', () => {
  assert.equal(BRAND.numerals.prose, 'arabic-indic');
  assert.equal(BRAND.numerals.technical, 'latin');
  assert.equal(toArabicIndic('2026'), '٢٠٢٦');
  assert.equal(formatNumber(35), '٣٥');
  assert.equal(formatNumber(35, 'latin'), '35');
  assert.equal(formatNumber('0.8'), '٠.٨');
});

test('a bare count on a tile follows the Arabic around it, and stays Latin in English', () => {
  assert.equal(arabicProseText('2', { arabicContext: true }), '٢');
  assert.equal(arabicProseText('0/0', { arabicContext: true }), '٠/٠');
  assert.equal(arabicProseText('2', { arabicContext: false }), '2');
  assert.equal(arabicProseText('2', {}), '2');
  // A reference number or a DOI stays Latin even inside Arabic text.
  assert.equal(arabicProseText('10.1002/abc', { arabicContext: true }), '10.1002/abc');
});

test('an English text that quotes an Arabic abstract keeps its Latin digits', () => {
  const s = 'Of the 70 infants, 45 had it in 2023. الخلاصة: من بين 70 رضيعا. Table 1 shows the rest of the 70 records in English words here.';
  assert.equal(arabicProseText(s), s);
  assert.match(arabicProseText('من بين 70 رضيعا تم تقييمهم'), /٧٠/);
});
