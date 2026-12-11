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
