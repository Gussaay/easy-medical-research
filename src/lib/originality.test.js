import { test } from 'node:test';
import assert from 'node:assert/strict';
import { similarity, distinctivePhrases, aiLikeness } from './originality.js';

const source = 'Oral rehydration salts remain the cornerstone of treatment for acute watery diarrhoea in children under five years of age worldwide today.';
const draft = 'In our clinic we found that oral rehydration salts remain the cornerstone of treatment for acute watery diarrhoea in children under five. Mothers were taught at discharge.';

test('similarity finds the copied run and measures it', () => {
  const r = similarity(draft, source);
  assert.ok(r.percent > 40 && r.percent < 90, `percent ${r.percent}`);
  assert.ok(r.passages[0].includes('cornerstone of treatment'));
  assert.equal(similarity('Completely different words about surgery and anaesthesia in adults.', source).percent, 0);
});

test('distinctive phrases become quoted searches', () => {
  const phrases = distinctivePhrases(`${draft} Zinc supplementation shortened the duration of episodes significantly in the intervention group compared with controls.`);
  assert.ok(phrases.length >= 1);
  assert.ok(phrases[0].scholar.includes('scholar.google.com'));
  assert.ok(decodeURIComponent(phrases[0].web).includes('"'));
});

test('ai likeness flags uniform stock-phrase text, spares varied human text', () => {
  const machine = Array.from({ length: 6 }, () => 'Furthermore, it is important to note that this comprehensive approach plays a crucial role in the ever-evolving landscape of modern paediatric care today.').join(' ');
  const human = 'We saw forty children that week. Most were fine by morning. Two needed IV fluids, and one — a tiny girl from the village — stayed three nights while her mother learned to mix the salts at home. It worked.';
  assert.ok(aiLikeness(machine).score > 70);
  assert.ok(aiLikeness(human).score < aiLikeness(machine).score);
  assert.equal(aiLikeness('Too short.').score, null);
});

test('Arabic text is compared too, with its spelling variants folded', async () => {
  const { similarity, wordsOf } = await import('./originality.js');
  assert.deepEqual(wordsOf('أُجريت الدراسة'), wordsOf('اجريت الدراسه'));
  const src = 'أجريت هذه الدراسة الوصفية في مستشفى الخرطوم التعليمي للأطفال خلال الفترة من يناير إلى يونيو';
  const draft = 'أُجريت هذه الدراسة الوصفية في مستشفى الخرطوم التعليمي للأطفال خلال الفترة المذكورة';
  assert.ok(similarity(draft, src).percent > 50);
});

const { similarityReport, methodsMask } = await import('./similarityReport.js');
const { wordsOf } = await import('./originality.js');
test('methods wording can be left out', () => {
  const src = 'Data were analysed using the statistical package for the social sciences version 26 and a p value of less than 0.05 was considered statistically significant in all tests run here.';
  const draft = 'Data were analysed using the statistical package for the social sciences version 26 and a p value of less than 0.05 was considered statistically significant in all tests run here.';
  const on = similarityReport(draft, [{ title: 's', text: src }], { excludeMethods: false });
  const off = similarityReport(draft, [{ title: 's', text: src }], { excludeMethods: true });
  assert.ok(off.index < on.index, `${off.index} vs ${on.index}`);
  assert.ok(off.exemptWords > 10);
  assert.equal(methodsMask(wordsOf('ethical approval was obtained from the board')).filter(Boolean).length, 5);
});
