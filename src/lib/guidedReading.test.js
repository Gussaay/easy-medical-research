import test from 'node:test';
import assert from 'node:assert/strict';
import { checkQuestions, flashcards, isRightAnswer, passesDone, PASSES, sentencesOf } from './guidedReading.js';

// stand-in abstract for the tests, not a real paper
const ABSTRACT = [
  'BACKGROUND: Stand-in background sentence about diarrhoea in children, for tests only.',
  'METHODS: We enrolled 240 children aged 6 to 59 months in a stand-in trial (not real data).',
  'RESULTS: Diarrhoea lasted shorter with the stand-in treatment, 3.1 vs 4.2 days (p = 0.03). Recovery by day 5 was 82% against 61%.',
  'CONCLUSIONS: The stand-in treatment shortened illness in this test text, e.g. by about one day.',
].join('\n');

test('sentences keep their section, and "e.g." and decimals do not split a sentence', () => {
  const s = sentencesOf([ABSTRACT]);
  assert.deepEqual(s.map((x) => x.section), ['background', 'methods', 'results', 'results', 'conclusions']);
  assert.ok(s[2].text.includes('3.1 vs 4.2 days (p = 0.03).'));
  assert.ok(s[4].text.endsWith('about one day.'));
});

test('check questions hide a number from the paper and keep the rest word for word', () => {
  const qs = checkQuestions(sentencesOf([ABSTRACT]), 3);
  assert.ok(qs.length >= 2);
  for (const q of qs) assert.equal(q.before + q.answer + q.after, q.text);
  assert.ok(qs.some((q) => q.section === 'results'));
});

test('answers are matched kindly but not loosely', () => {
  assert.ok(isRightAnswer('82', '82%'));
  assert.ok(isRightAnswer(' 82 % ', '82%'));
  assert.ok(isRightAnswer('.03', 'p = 0.03'.replace('p = ', '')));
  assert.ok(isRightAnswer('1,240', '1240'));
  assert.ok(!isRightAnswer('8.2', '82%'));
  assert.ok(!isRightAnswer('', '82%'));
});

test('flashcards are exact quotes: highlights first, else the labelled results', () => {
  const s = sentencesOf([ABSTRACT]);
  const starters = flashcards(s, []);
  assert.ok(starters.length >= 2 && starters.every((c) => c.starter));
  assert.ok(starters.every((c) => s[c.sentence].text === c.quote));
  const mine = flashcards(s, [1]);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].quote, s[1].text);
  assert.equal(mine[0].starter, false);
});

test('a pass counts only when all its prompts have an answer', () => {
  const all = Object.fromEntries(PASSES[0].prompts.map(([id]) => [id, 'yes, short']));
  assert.equal(passesDone({ answers: all }), 1);
  assert.equal(passesDone({ answers: { ...all, clarity: '' } }), 0);
  assert.equal(passesDone(), 0);
});

test('labelled parts joined on one line, as PubMed gives them, are still found', () => {
  const s = sentencesOf([ABSTRACT.replace(/\n/g, ' ')]);
  assert.deepEqual(s.map((x) => x.section), ['background', 'methods', 'results', 'results', 'conclusions']);
  const mixed = sentencesOf(['Background: Stand-in opening sentence for tests only. Results: Stand-in finding of 45% for tests only.']);
  assert.deepEqual(mixed.map((x) => x.section), ['background', 'results']);
});

test('contents lines, references and page footers are never used as questions', async () => {
  const { isJunkSentence, checkQuestions } = await import('./guidedReading.js');
  const junk = [
    '5.2 Recommendations ........................................................ 31',
    'Mohammed, A. B., & Ali, S. (2019). Feeding practices in orphanages. Journal of Child Health, 12(3), 45-52. https://doi.org/10.1234/jch.2019.45',
    'Growth outcomes among 120 orphans | P a g e',
    'Feeding and growth in 45 infants Page 12 of 80',
  ];
  for (const t of junk) assert.equal(isJunkSentence(t), true, t);
  assert.equal(isJunkSentence('Of the 120 infants, 45% were stunted at 12 months (p = 0.011).'), false);
  const qs = checkQuestions(junk.map((text, i) => ({ i, page: 0, section: '', text }))
    .concat([{ i: 9, page: 1, section: 'results', text: 'Of the 120 infants, 45% were stunted at 12 months.' }]), 5);
  assert.equal(qs.length, 1);
  assert.equal(qs[0].sentence, 9);
});
