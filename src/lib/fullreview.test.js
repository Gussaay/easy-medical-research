import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newDoc, editPara, docText } from './tracked.js';
import { outline, flatten, headingLevel } from './outline.js';
import { applySuggestion, canRetry, checkReply, reviewUnits, unitText, waitFor } from './fullreview.js';
import { historyStep, pruneHistory, undoStep } from './manudoc.js';

const THESIS = [
  'Knowledge of mothers about danger signs in Khartoum',
  'Table of Contents',
  'Chapter One: Introduction ..... 1',
  'Chapter Three: Methodology ..... 12',
  'Chapter Four: Results ..... 20',
  'Abstract',
  'Background',
  'Danger signs are often missed by mothers of young children in Sudan and this delays care for sick newborns.',
  'Methods',
  'A cross-sectional study was done among 300 mothers attending Omdurman hospital in 2023.',
  'Results',
  'Of the 300 mothers, 120 (40%) knew three or more danger signs.',
  'CHAPTER ONE: INTRODUCTION',
  '1.1 Background',
  'Neonatal mortality remains high in Sudan and many deaths follow late care seeking by families who do not recognise the danger signs of illness in time.',
  '1.2 Problem statement',
  'Few studies in Khartoum have measured what mothers know about newborn danger signs, and the programme lacks local data for planning its messages.',
  'CHAPTER THREE: METHODOLOGY',
  '3.1 Study design',
  'This was a descriptive cross-sectional hospital based study done between January and March 2023 in the paediatric clinics.',
  '3.2 Sample size',
  'The sample size was 300 mothers, calculated with the single proportion formula with a prevalence of 50 percent and a margin of error of five percent.',
  '1. To assess the knowledge of mothers',
  'CHAPTER FOUR: RESULTS',
  'Of the 300 mothers, 120 (40%) knew three or more danger signs and 180 (60%) knew fewer.',
  'Table 1 Distribution of mothers by age',
  'REFERENCES',
  '1. Smith J. Danger signs. Lancet. 2020;1:1-5.',
].join('\n');

const doc = () => newDoc(THESIS, { lines: true });

test('headings get the depth the document gives them', () => {
  assert.equal(headingLevel('CHAPTER THREE: METHODOLOGY'), 1);
  assert.equal(headingLevel('3.1 Study design'), 2);
  assert.equal(headingLevel('3.1.2 Inclusion criteria'), 3);
  assert.equal(headingLevel('Table 1 Distribution of mothers by age'), 0);
  assert.equal(headingLevel('Male 45 (30%)'), 0);
  assert.equal(headingLevel('This is a sentence.'), 0);
});

test('the outline follows the chapters and their numbered subsections, skipping the contents lines', () => {
  const tree = outline(doc());
  const titles = tree.map((n) => n.title);
  assert.ok(titles.includes('CHAPTER ONE: INTRODUCTION'));
  assert.ok(titles.includes('CHAPTER THREE: METHODOLOGY'));
  assert.ok(!titles.some((t) => /\.{3}/.test(t)), 'contents lines are not sections');
  const methods = tree.find((n) => n.title === 'CHAPTER THREE: METHODOLOGY');
  assert.deepEqual(methods.children.map((c) => c.title), ['3.1 Study design', '3.2 Sample size']);
  // A structured abstract keeps its parts inside it.
  const abs = tree.find((n) => n.title === 'Abstract');
  assert.deepEqual(abs.children.map((c) => c.title), ['Background', 'Methods', 'Results']);
  assert.equal(abs.kind, 'abstract');
  // "1. To assess …" is an objective, not a chapter.
  assert.ok(!flatten(tree).some((n) => /^1\. To assess/.test(n.title)));
  assert.equal(tree.find((n) => n.title === 'REFERENCES').kind, 'references');
});

test('review units cover each section once and leave the contents and references out', () => {
  const d = doc();
  const units = reviewUnits(d);
  const skipped = units.filter((u) => u.skip).map((u) => u.kind);
  assert.ok(skipped.includes('references'));
  assert.ok(skipped.includes('contents'));
  const methods = units.find((u) => u.kind === 'methods');
  assert.match(unitText(d, methods), /single proportion formula/);
  const ids = units.flatMap((u) => u.ids);
  assert.equal(new Set(ids).size, ids.length, 'no paragraph is read twice');
});

test('suggestions are kept only when they quote the text and bring in no new numbers or lost citations', () => {
  const passage = 'The sample size was 300 mothers, calculated with the single proportion formula [3]. Mothers was asked about signs.';
  const reply = JSON.stringify({
    summary: 'Clear. Tense needs work.',
    fixes: [
      { find: 'Mothers was asked about signs.', replace: 'Mothers were asked about danger signs.', type: 'language', why: 'Grammar' },
      { find: 'This sentence is not there at all.', replace: 'Something', type: 'clarity', why: 'x' },
      { find: 'The sample size was 300 mothers', replace: 'The sample size was 350 mothers', type: 'accuracy', why: 'x' },
      { find: 'calculated with the single proportion formula [3].', replace: 'calculated with the single proportion formula.', type: 'clarity', why: 'x' },
    ],
    add: [
      { after: '', text: 'The response rate was [number]%.', why: 'Response rate missing' },
      { after: '', text: 'The response rate was 95%.', why: 'Invented' },
    ],
  });
  const out = checkReply(`Here you go:\n\`\`\`json\n${reply}\n\`\`\``, passage, 'u1');
  assert.equal(out.items.length, 2);
  assert.equal(out.items[0].replace, 'Mothers were asked about danger signs.');
  assert.equal(out.items[1].kind, 'add');
  assert.equal(out.items[1].flag, 'fill');
  assert.equal(out.dropped, 4);
  assert.equal(checkReply('not json at all', passage), null);
});

test('a suggestion goes in within its own section, and can be undone step by step', () => {
  let d = doc();
  const units = reviewUnits(d);
  const methods = units.find((u) => u.kind === 'methods');
  const before = d;
  const out = applySuggestion(d, { kind: 'replace', find: 'This was a descriptive', replace: 'This was a descriptive,', why: 'x' }, methods.ids);
  d = out.doc;
  assert.match(docText(d), /This was a descriptive, cross-sectional/);
  const step = historyStep(before, d, 'Language: comma');
  assert.equal(step.tops.length, 1);
  assert.equal(step.tops[0], methods.top);
  const added = applySuggestion(d, { kind: 'add', after: '', text: 'Data were collected by trained interviewers [names].', why: 'x' }, methods.ids);
  const step2 = historyStep(d, added.doc, 'Content');
  const back = undoStep(added.doc, step2);
  assert.equal(docText(back), docText(d));
  const first = undoStep(back, step);
  assert.equal(docText(first), docText(before));
});

test('undo refuses when the paragraph changed again after that step', () => {
  const d = doc();
  const p = d.paras.find((x) => /descriptive/.test(x.o));
  const a = editPara(d, p.id, 'First change.');
  const step = historyStep(d, a, 'one');
  const b = editPara(a, p.id, 'Second change.');
  assert.throws(() => undoStep(b, step), /changed since/);
});

test('history keeps the newest 30 steps of each section', () => {
  const list = Array.from({ length: 35 }, (_, i) => ({ id: String(i), tops: ['a'], prior: [], next: [] }))
    .concat(Array.from({ length: 3 }, (_, i) => ({ id: `b${i}`, tops: ['b'], prior: [], next: [] })));
  const kept = pruneHistory(list);
  assert.equal(kept.filter((h) => h.tops[0] === 'a').length, 30);
  assert.equal(kept.filter((h) => h.tops[0] === 'b').length, 3);
  assert.equal(kept.find((h) => h.tops[0] === 'a').id, '5');
});

test('limits and busy services are retried; a wrong key is not', () => {
  assert.equal(canRetry(new Error('Gemini error 429.')), true);
  assert.equal(canRetry(new Error('Groq is busy for a moment. Try again in a minute.')), true);
  assert.equal(canRetry(new Error('Failed to fetch')), true);
  assert.equal(canRetry(new Error('Gemini rejected the key. Check it in Settings')), false);
  assert.deepEqual([1, 2, 3, 9].map(waitFor), [15, 30, 45, 180]);
});

test('an abstract written as one block ends at its keywords, so Introduction and Methods are chapters', () => {
  const lines = [
    'Growth of infants in orphanages',
    'Abstract',
    'Background: Failure to thrive is common. Methods: A cross-sectional study of 120 infants. Results: The prevalence was 34.5%. Conclusion: It is high.',
    'Keywords: failure to thrive; infants',
    'Introduction',
    'Failure to thrive is a major public health problem in low-income countries and in institutions.',
    'Methods',
    'This was a cross-sectional study conducted at the orphanage in 2023.',
    'Results',
    'A total of 120 infants were studied.',
  ];
  const tree = outline(newDoc(lines.join('\n'), { lines: true }));
  // The title line above the abstract is the paper's cover, left as it is.
  assert.deepEqual(tree.map((n) => n.kind).filter(Boolean), ['cover', 'abstract', 'introduction', 'methods', 'results']);
});

test('a keywords line with no full stop still ends its paragraph, so the next heading stands', () => {
  const text = ['Abstract', 'Background: Growth is poor. Methods: A survey. Results: It was 34%. Conclusion: It is high.', 'Keywords: growth; infants', 'Introduction', 'Failure to thrive is a major problem.', 'Methods', 'This was a survey.'].join('\n');
  const tree = outline(newDoc(text));
  assert.deepEqual(tree.map((n) => n.kind).filter(Boolean), ['abstract', 'introduction', 'methods']);
});
