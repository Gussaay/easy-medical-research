import test from 'node:test';
import assert from 'node:assert/strict';
import { protect, restore, compare, paraphrasePrompt } from './paraphrase.js';

test('citations and numbers are masked and come back exactly', () => {
  const text = 'Anaemia affected 42.5% of children under 5 years (n = 312) [3, 4], as Smith et al. (2019) reported; COVID-19 cut visits (WHO, 2021; Ali 2020).';
  const { masked, tokens } = protect(text);
  const texts = tokens.map((t) => t.text);
  assert.ok(texts.includes('42.5%'));
  assert.ok(texts.includes('[3, 4]'));
  assert.ok(texts.includes('Smith et al. (2019)'));
  assert.ok(texts.includes('(WHO, 2021; Ali 2020)'));
  assert.ok(texts.includes('COVID-19'));
  assert.ok(!/\d/.test(masked.replace(/⟦\d+⟧/g, '')), masked);
  // A good reply: marks moved around, words changed.
  const ids = tokens.map((t) => `⟦${t.id}⟧`);
  const reply = `${ids[0]} of under-${ids[1]}s were anaemic ${ids[2]} ${ids[3]}. ${ids[4]} found the same, and ${ids[5]} reduced attendance ${ids[6]}.`;
  const back = restore(reply, tokens);
  assert.equal(back.ok, true, JSON.stringify(back));
  assert.ok(back.text.includes('42.5%') && back.text.includes('(WHO, 2021; Ali 2020)'));
});

test('a reply that drops, repeats or invents is refused', () => {
  const { tokens } = protect('Mortality fell by 30% [2].');
  assert.equal(restore('Deaths dropped ⟦1⟧.', tokens).ok, false);
  assert.equal(restore('Deaths dropped ⟦1⟧ ⟦1⟧ ⟦2⟧.', tokens).ok, false);
  const invented = restore('Deaths dropped ⟦1⟧ in 2019 ⟦2⟧.', tokens);
  assert.equal(invented.ok, false);
  assert.deepEqual(invented.added, ['2019']);
  assert.equal(restore('Deaths dropped [[1]] [[2]].', tokens).ok, true);
});

test('Arabic citations and digits are protected', () => {
  const { masked, tokens } = protect('بلغت نسبة الإصابة ٣٥٪ بين الأطفال (أحمد، 2018) وكانت 12 حالة.');
  assert.equal(tokens.length, 3, JSON.stringify(tokens));
  assert.ok(masked.includes('⟦2⟧'));
  assert.match(paraphrasePrompt(masked, { arabic: true }), /فصحى/);
});

test('compare counts new words', () => {
  const c = compare('the rate was high in boys', 'boys had a high rate');
  assert.ok(c.added > 0 && c.kept > 0);
  assert.ok(c.newShare > 0 && c.newShare <= 100);
});
