// Consistency suite (developer review, 17 Dec 2026): the reference cache only adds coverage,
// and the originality verdict never says finished on thin coverage. Runs in CI before deploy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { refKey } from './sources.js';
import { originalityVerdict, thinCoverage } from './originalityverdict.js';

test('a reference keeps the same cache key however its DOI is written', () => {
  assert.equal(refKey({ doi: '10.1000/ABC.1' }), refKey({ doi: ' 10.1000/abc.1 ' }));
  assert.equal(refKey({ raw: 'Smith J. Growth in infants. Lancet 2020.' }), refKey({ raw: 'smith j  growth in infants, lancet 2020' }));
  assert.notEqual(refKey({ doi: '10.1000/abc.1' }), refKey({ doi: '10.1000/abc.2' }));
});

test('under half the references read is never a verdict', () => {
  assert.equal(thinCoverage({ refs: 69, abstracts: 7 }), true);
  const v = originalityVerdict({ index: 3, coverage: { refs: 69, abstracts: 7 } });
  assert.equal(v.judged, false);
  assert.equal(v.band, null);
  assert.match(v.shortEn, /Read 7 of 69/);
  assert.equal(originalityVerdict({ index: 3, coverage: { refs: 69, abstracts: 35 } }).judged, true);
});

import { trustReport } from './trustReport.js';

test('counter consistency: the submit line names every state, so its parts add up to the total', () => {
  const counts = { verified: 46, 'partially-verified': 4, mismatch: 14, 'no-index-record': 3, 'could-not-check': 2 };
  const line = trustReport({ verifyRun: { counts } }).items.find((i) => i.id === 'verified').value;
  const parts = [...line.matchAll(/(\d+) (?:verified|partly verified|mismatched|not found|other)/g)].map((m) => Number(m[1]));
  assert.equal(parts.reduce((a, b) => a + b, 0), 69);
  assert.match(line, /of 69$/);
});

// Chapter split (owner's spec, 17 Dec 2026): the cover page is not a chapter, the Arabic
// abstract is kept as a part of its own, and a thesis's chapters come out the same whether it
// was read from Word or from a PDF. Generic fixtures, not any one thesis.
import { newDoc } from './tracked.js';
import { outline } from './outline.js';
import { reviewUnits } from './fullreview.js';
import { docxXmlToText } from './manuscript.js';

const prose = (topic, n = 40) => Array.from({ length: n }, (_, i) => `${topic} sentence ${i} describes the study setting and its participants in plain words.`).join(' ');
const THESIS_LINES = [
  'Faculty of Medicine and Health Sciences',
  'Asthma control among schoolchildren in a district hospital',
  'By: Dr. Example Student, MBBS',
  'Supervised by: Prof. Example Supervisor',
  'Dedication',
  'To my parents and my teachers.',
  'Abstract',
  'Background:', prose('Background', 3),
  'Methods:', prose('Methods', 3),
  'Results:', prose('Results', 3),
  'Conclusion:', prose('Conclusion', 2),
  'الملخص',
  'خلفية: هذه دراسة عن الربو عند أطفال المدارس في مستشفى المنطقة وقد شملت مئة وعشرين طفلا من المدارس الحكومية في المدينة.',
  'النتائج: كانت السيطرة على الربو ضعيفة عند نصف الأطفال تقريبا وكانت أفضل عند من يستخدمون البخاخ الوقائي بانتظام.',
  'Chapter (1) Introduction', prose('Introduction'),
  'Chapter (2) Literature Review', prose('Literature'),
  'Chapter (3) Objectives and Methodology', prose('Objectives', 10),
  'Methods of data collection and tools', prose('Collection', 10),
  'Chapter (4) Results', prose('Results'),
  'Chapter (5) Discussion', prose('Discussion'),
  'References', '1. Author A. Asthma in children. J Ped. 2020;1:1-2.',
];
const CONTENTS = [
  'Contents',
  'Abstract ........................................................ 7',
  'Chapter (1) Introduction ........................................ 9',
  'Chapter (2) Literature Review ................................... 13',
  'List of tables',
  'Table 1 : age of the children in the study ...................... 31',
  'Table 2 : asthma control by inhaler use ......................... 33',
];
const chapters = (text) => {
  const doc = newDoc(text);
  return { tree: outline(doc), units: reviewUnits(doc) };
};
const reviewed = (units) => [...new Set(units.filter((u) => !u.skip).map((u) => u.kind))];

test('chapter split: the cover page is left out of the review, also with a contents list read from a PDF', () => {
  const word = chapters(THESIS_LINES.join('\n'));
  const pdf = chapters([...THESIS_LINES.slice(0, 4), '2 | P a g e', ...CONTENTS, ...THESIS_LINES.slice(4)].join('\n'));
  for (const { tree, units } of [word, pdf]) {
    assert.equal(tree[0].kind, 'cover');
    assert.equal(units.find((u) => u.top === tree[0].key).skip, 'cover');
  }
  assert.deepEqual(reviewed(pdf.units), reviewed(word.units));
  assert.deepEqual(reviewed(word.units), ['abstract', 'introduction', 'literature', 'methods', 'results', 'discussion']);
});

test('chapter split: the Arabic abstract of an English thesis is its own part, kept as it is', () => {
  // Theses name it الملخص or الخلاصة; a PDF can also give a heading the outline reads as a subheading.
  for (const heading of ['الملخص', 'الخلاصة', 'ملخص الدراسة']) {
    const { tree, units } = chapters(THESIS_LINES.join('\n').replace('الملخص', heading));
    const arabic = tree.find((n) => n.title === heading);
    assert.ok(arabic, `${heading} is a top-level part`);
    assert.equal(arabic.kind, 'abstract', heading);
    assert.equal(arabic.arabic, true);
    assert.equal(units.find((u) => u.top === arabic.key).skip, 'arabic');
    assert.equal(tree.filter((n) => n.kind === 'conclusion').length, 0, heading);
  }
});

test('chapter split: "Objectives and Methodology" is the methods chapter, with its subsections inside it', () => {
  const { tree } = chapters(THESIS_LINES.join('\n'));
  const methods = tree.filter((n) => n.kind === 'methods');
  assert.equal(methods.length, 1);
  assert.ok(methods[0].children.some((c) => /data collection/.test(c.title)));
});

test('chapter split: an Arabic Word file keeps the same chapters as its text', () => {
  const para = (t) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
  const lines = ['كلية الطب', 'الملخص', 'هذه دراسة عن الربو عند أطفال المدارس شملت مئة وعشرين طفلا من المدارس الحكومية في المدينة وقد جمعت البيانات بالاستبيان.',
    'المقدمة', 'الربو مرض شائع عند الأطفال ويؤثر على حضورهم في المدارس وعلى نومهم ونشاطهم اليومي وقد زادت نسبته في السنوات الأخيرة في المدن.',
    'النتائج', 'كانت السيطرة على الربو ضعيفة عند نصف الأطفال تقريبا وكانت أفضل عند من يستخدمون البخاخ الوقائي بانتظام كل يوم.',
    'المراجع', '1. مؤلف أ. الربو عند الأطفال. مجلة الأطفال 2020.'];
  const xml = `<w:document><w:body>${lines.map(para).join('')}</w:body></w:document>`;
  const fromWord = outline(newDoc(docxXmlToText(xml))).map((n) => n.kind);
  const fromText = outline(newDoc(lines.join('\n'))).map((n) => n.kind);
  assert.deepEqual(fromWord, fromText);
  for (const kind of ['abstract', 'introduction', 'results', 'references']) assert.ok(fromWord.includes(kind), kind);
});

test('front matter is hidden unless an earlier review left suggestions there, so the count and the chapters agree', async () => {
  const { shownChapters } = await import('./outline.js');
  const tree = [
    { key: 'c', kind: 'cover', children: [] },
    { key: 'f', kind: 'front', children: [] },
    { key: 'i', kind: 'introduction', children: [{ key: 'i1', kind: 'introduction', children: [] }] },
  ];
  const hide = (n) => ['cover', 'front'].includes(n.kind);
  assert.deepEqual(shownChapters(tree, new Map(), hide).map((n) => n.key), ['i']);
  const placed = new Map([['c', [{ state: 'open' }]], ['i1', [{ state: 'open' }]]]);
  assert.deepEqual(shownChapters(tree, placed, hide).map((n) => n.key), ['c', 'i']);
  assert.deepEqual(shownChapters(tree, placed, null).map((n) => n.key), ['c', 'f', 'i']);
});

test('a statistics result has a fingerprint: the same data and choice give the same codes, a changed value does not', async () => {
  const { runAnalysis, resultFingerprint } = await import('./analysisplus.js');
  const rows = Array.from({ length: 40 }, (_, i) => ({ values: { group: i % 3 === 0 ? 'A' : 'B', outcome: i % 4 === 0 ? 'yes' : 'no' } }));
  const ds = { fields: [{ name: 'group', type: 'categorical' }, { name: 'outcome', type: 'categorical' }], records: rows };
  const spec = { test: 'categorical', varA: 'group', varB: 'outcome' };
  const one = resultFingerprint(ds, spec, runAnalysis(ds, spec));
  const two = resultFingerprint(ds, spec, runAnalysis(ds, spec));
  assert.deepEqual(one, two);
  assert.equal(one.records, 40);
  const changed = { ...ds, records: rows.map((r, i) => (i === 5 ? { values: { ...r.values, outcome: 'yes' } } : r)) };
  const three = resultFingerprint(changed, spec, runAnalysis(changed, spec));
  assert.notEqual(three.input, one.input);
  const other = resultFingerprint(ds, { ...spec, varA: 'outcome', varB: 'group' }, runAnalysis(ds, { ...spec, varA: 'outcome', varB: 'group' }));
  assert.notEqual(other.input, one.input);
});
