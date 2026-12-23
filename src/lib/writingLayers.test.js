// Writing help in three layers (owner's spec, 21 Dec 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { layerA, needsAfterA, runLayers, layerOfSuggestion } from './writingLayers.js';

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

test('runner: b only sees what a left, c only what b passed on, both through call()', async () => {
  const seen = { languageRepair: 0, designJudgement: 0 };
  const call = async (task, prompt) => {
    seen[task] += (prompt.match(/^\d+\. /gm) || []).length;
    return task === 'languageRepair'
      ? JSON.stringify({ items: [{ n: 1, edit: 'Data were collected.', why: 'filler' }, { n: 2, edit: 'JUDGE' }] })
      : JSON.stringify({ items: [{ n: 1, judgement: 'This reads as a cross-sectional study; follow STROBE.', guideline: 'STROBE' }, { n: 2, judgement: 'x' }] });
  };
  const out = await runLayers([{ section: 'Methods', text: 'Zscores were computed. It is worth mentioning that data were collected. In order to assess this, a cross-sectional design was used. Poverty caused malnutrition. The clinic opened at eight.' }], { call });
  assert.equal(out.counts.sentences, 5);
  assert.equal(seen.languageRepair, 2, 'two sentences had style questions');
  assert.equal(seen.designJudgement, 2, 'the judged one and the causal one');
  assert.deepEqual(out.counts.suggestions, { a: 1, b: 1, c: 2 });
  // with no call only layer (a) runs and the rest waits
  const none = await runLayers([{ section: 'Methods', text: 'Poverty caused malnutrition.' }]);
  assert.equal(none.counts.waiting.c, 1);
});

test('a number-changing rewrite from the local model is dropped', async () => {
  const call = async () => JSON.stringify({ items: [{ n: 1, edit: 'Data from 300 children were collected.' }] });
  const out = await runLayers([{ text: 'It should be noted that data from 200 children were collected.' }], { call });
  assert.equal(out.counts.suggestions.b, 0);
});

test('existing review suggestions are split by layer', () => {
  assert.equal(layerOfSuggestion({ from: 'Zscores', to: 'Z-scores' }), 'a');
  assert.equal(layerOfSuggestion({ why: 'Use passive voice consistently' }), 'b');
  assert.equal(layerOfSuggestion({ why: 'This reads as a cross-sectional study; follow STROBE' }), 'c');
});

test('layer (c) runs on the person\'s own key for everyone; without one it waits and says why', async () => {
  const { makeWritingCall } = await import('./writingCall.js');
  const used = [];
  const aiWrite = async (task) => { used.push(`app:${task}`); return JSON.stringify({ items: [] }); };
  const askOwn = async (prompt, provider) => { used.push(`own:${provider}`); return JSON.stringify({ items: [{ n: 1, judgement: 'Causal wording in a cross-sectional study.' }] }); };
  const text = [{ section: 'Results', text: 'Poverty caused malnutrition.' }];
  const withKey = await runLayers(text, { call: makeWritingCall({ aiWrite, askOwn, ownOrder: () => ['gemini'] }) });
  assert.equal(withKey.counts.suggestions.c, 1);
  assert.deepEqual(used, ['own:gemini']);
  const noKey = await runLayers(text, { call: makeWritingCall({ aiWrite, askOwn, ownOrder: () => [] }) });
  assert.equal(noKey.counts.waiting.c, 1);
  assert.equal(noKey.waitingWhy, 'own-key-needed');
  // layer (b) still goes through the app's gateway
  await runLayers([{ text: 'It should be noted that data were collected.' }], { call: makeWritingCall({ aiWrite, askOwn, ownOrder: () => [] }) });
  assert.ok(used.includes('app:languageRepair'));
});
