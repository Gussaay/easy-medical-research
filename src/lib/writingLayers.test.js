// Writing help in three layers (owner's spec, 21 Dec 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { layerA, needsAfterA, runLayers, assertPaid, layerOfSuggestion } from './writingLayers.js';

test('layer a: terms and numbers, no model', () => {
  assert.equal(layerA('Zscores were computed with WHO Anthro.').text, 'Z-scores were computed with WHO Anthro.');
  assert.equal(layerA('The mean weight-for-age zscore was low.').text, 'The mean weight-for-age Z-score was low.');
  assert.equal(layerA('Chi square test showed p=0.000.').text, 'χ² test showed p < 0.001.');
  assert.equal(layerA('Odd ratio 2.1 (CI 95%: 1.2 - 3.4).').text, 'odds ratio 2.1 (95% CI 1.2–3.4).');
  assert.equal(layerA('Mean weight 5kg +/- 1.2kg, 33.333 % were stunted.').text, 'Mean weight 5 kg ± 1.2 kg, 33.3% were stunted.');
  assert.equal(layerA('p = .04567').text, 'p = 0.046');
  assert.equal(layerA('Ahmed et al reported').text, 'Ahmed et al. reported');
  assert.equal(layerA('Nothing to fix here.').fixes.length, 0);
});

test('routing: style goes to b, study questions go to c', () => {
  assert.deepEqual(needsAfterA('It is worth mentioning that data were collected.').style.includes('filler'), true);
  assert.ok(needsAfterA('This descriptive cross-sectional hospital-based study was conducted in Khartoum.').design.includes('design'));
  assert.ok(needsAfterA('Poverty caused malnutrition in these children.').design.includes('causal'));
  // significance with its number beside it needs no judgement
  assert.equal(needsAfterA('Stunting was associated with age (p = 0.01).').design.length, 0);
});

test('runner: b only sees what a left, c only what b passed on, c needs a paid key', async () => {
  const seen = { b: 0, c: 0 };
  const local = async (prompt) => { seen.b += (prompt.match(/^\d+\. /gm) || []).length; return JSON.stringify({ items: [{ n: 1, edit: 'Data were collected.', why: 'filler' }, { n: 2, edit: 'JUDGE' }] }); };
  const strong = { paid: true, ask: async (prompt) => { seen.c += (prompt.match(/^\d+\. /gm) || []).length; return JSON.stringify({ items: [{ n: 1, judgement: 'This reads as a cross-sectional study; follow STROBE.', guideline: 'STROBE' }, { n: 2, judgement: 'x' }] }); } };
  const out = await runLayers([{ section: 'Methods', text: 'Zscores were computed. It is worth mentioning that data were collected. In order to assess this, a cross-sectional design was used. Poverty caused malnutrition. The clinic opened at eight.' }], { local, strong });
  assert.equal(out.counts.sentences, 5);
  assert.equal(seen.b, 2, 'two sentences had style questions');
  assert.equal(seen.c, 2, 'the judged one and the causal one');
  assert.equal(out.counts.suggestions.a, 1);
  assert.equal(out.counts.suggestions.b, 1);
  assert.equal(out.counts.suggestions.c, 2);
  await assert.rejects(runLayers([{ text: 'Poverty caused malnutrition.' }], { strong: { ask: async () => '' } }), /paid/);
  assert.throws(() => assertPaid({ paid: 'yes' }));
});

test('a number-changing rewrite from the local model is dropped', async () => {
  const local = async () => JSON.stringify({ items: [{ n: 1, edit: 'Data from 300 children were collected.' }] });
  const out = await runLayers([{ text: 'It should be noted that data from 200 children were collected.' }], { local });
  assert.equal(out.counts.suggestions.b, 0);
});

test('existing review suggestions are split by layer', () => {
  assert.equal(layerOfSuggestion({ from: 'Zscores', to: 'Z-scores' }), 'a');
  assert.equal(layerOfSuggestion({ why: 'Use passive voice consistently' }), 'b');
  assert.equal(layerOfSuggestion({ why: 'This reads as a cross-sectional study; follow STROBE' }), 'c');
});

test('a hosted layer (b) model must be on a paid key too', async () => {
  await assert.rejects(runLayers([{ text: 'It should be noted that data were collected.' }], { local: { ask: async () => '' } }), /paid/);
  const out = await runLayers([{ text: 'It should be noted that data were collected.' }], { local: { paid: true, ask: async () => JSON.stringify({ items: [{ n: 1, edit: 'Data were collected.' }] }) } });
  assert.equal(out.counts.suggestions.b, 1);
});
