// The Arabic section vocabulary: the same headings as English, matched the same
// way, and a literature review chapter that is a section like any other.
//
// The vocabulary is written in one form and the heading is reduced to it, so a
// heading that comes out of a PDF with or without the hamza, with س or ص, with ة
// or ه is the same section rather than a heading the app failed to place.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sectionSpans, splitSections, unmatchedHeadings } from './manuscript.js';

// A clean Arabic-headed document, one heading per section, all six.
const ARABIC = [
  'انتشار نقص النمو بين الأطفال دون سن السادسة',
  'الملخص',
  'أجريت دراسة مقطعية لقياس الانتشار.',
  'المقدمة',
  'يُعد نقص النمو من أهم المشكلات الصحية في السودان.',
  'المنهجية',
  'أُجريت دراسة مقطعية وصفية في ثلاث دور رعاية.',
  'النتائج',
  'بلغ معدل الانتشار 38%.',
  'المناقشة',
  'تتفق هذه النتيجة مع ما وجده الباحثون.',
  'الخلاصة',
  'التوصيات: متابعة النمو لكل طفل.',
  'المراجع',
  '1. WHO. Child growth standards. 2006.',
].join('\n');

const ids = (text) => sectionSpans(text).map((s) => s.id);

test('a clean Arabic document places all six sections', () => {
  // In an Arabic paper its Arabic abstract is the abstract.
  assert.deepEqual(ids(ARABIC), ['front', 'abstract', 'introduction', 'methods', 'results', 'discussion', 'conclusion', 'references']);
  const sections = splitSections(ARABIC);
  assert.match(sections.methods, /دراسة مقطعية وصفية/);
  assert.match(sections.results, /38%/);
  assert.match(sections.conclusion, /التوصيات/);
  assert.match(sections.references, /WHO/);
  // Nothing in it is a heading the app failed to place.
  assert.deepEqual(unmatchedHeadings(ARABIC), []);
});

test('every Arabic heading word the model has is the section it names', () => {
  const cases = [
    ['المقدمة', 'introduction'], ['مقدمة', 'introduction'], ['تمهيد', 'introduction'], ['الخلفية', 'introduction'],
    ['الأهداف', 'objectives'], ['الاهداف', 'objectives'], ['أهداف الدراسة', 'objectives'],
    ['المنهجية', 'methods'], ['منهجية البحث', 'methods'], ['طرق البحث', 'methods'], ['المواد والطرق', 'methods'],
    ['النتائج', 'results'], ['المناقشة', 'discussion'],
    ['الخلاصة', 'conclusion'], ['الاستنتاج', 'conclusion'], ['التوصيات', 'conclusion'],
    ['المراجع', 'references'], ['المصادر', 'references'],
    ['مراجعة الأدبيات', 'literature'],
  ];
  for (const [heading, want] of cases) {
    const got = ids(`x\n${heading}\nbody text here\n`);
    assert.ok(got.includes(want), `${heading} should be ${want}, got ${got.join(',')}`);
  }
});

test('the spelling variants a PDF produces are the same section', () => {
  // His own الخلاصة arrived from the PDF as الخالصة.
  for (const heading of ['الخلاصة', 'الخالصة']) {
    assert.ok(ids(`x\n${heading}\nbody\n`).includes('conclusion'), heading);
  }
  // Hamza or no hamza, ة or ه, and the same word twice in one document.
  assert.deepEqual(ids('x\nالاهداف\nbody\n'), ids('x\nالأهداف\nbody\n'));
  assert.deepEqual(ids('x\nمراجعه الادبيات\nbody\n'), ids('x\nمراجعة الأدبيات\nbody\n'));
  assert.deepEqual(ids('x\nالمقدمة\nbody\n'), ids('x\nالمقدمه\nbody\n'));
});

test('a combined Arabic heading is matched on its parts, the last part naming the section', () => {
  // The same rule as "Objectives and Methodology" and "Results and Discussion".
  assert.ok(ids('x\nالأهداف والمنهجية\nbody\n').includes('methods'));
  assert.ok(ids('x\nالنتائج والمناقشة\nbody\n').includes('discussion'));
});

test('a literature review is a section, in either language', () => {
  for (const heading of ['Literature Review', 'Review of Literature', 'Literature review', 'literature', 'مراجعة الأدبيات', 'الدراسات السابقة']) {
    assert.ok(ids(`x\n${heading}\nbody text here\n`).includes('literature'), heading);
  }
});

test('a document with no literature review gains no section, and loses none', () => {
  const english = [
    'Prevalence of Failure to Thrive',
    'Introduction',
    'Failure to thrive is common.',
    'Methods',
    'A cross-sectional study was conducted.',
    'Results',
    '38% were stunted.',
    'Discussion',
    'This agrees with earlier work.',
    'References',
    '1. WHO. 2006.',
  ].join('\n');
  assert.deepEqual(ids(english), ['front', 'introduction', 'methods', 'results', 'discussion', 'references']);
  // The same for Arabic: no empty literature span appears just because the model has one.
  assert.equal(ids(ARABIC).includes('literature'), false);
});
