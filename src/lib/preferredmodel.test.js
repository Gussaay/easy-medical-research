import test from 'node:test';
import assert from 'node:assert/strict';
import { preferredModelFor, reviewPin, serverPickedModel } from './ai.js';

// The shared provider's pool chooses the model per request, so two readings of the same
// part were answered by different models and disagreed (tester, 20 Dec 2026: 13 against
// 10 suggestions on Objectives with 3 in common). The fix asks for the model that read
// the rest of the review; it never constrains a personal key's line-up, which is pinned
// by a model list already.

test('the shared provider is asked for the model that read the rest of the review', () => {
  const plan = { provider: 'shared', model: 'shared', temperature: 0, seed: 20261217 };
  assert.equal(serverPickedModel(plan.provider, plan.model), true);
  assert.equal(preferredModelFor(plan, { provider: 'shared', model: 'gemini-3.5-flash-lite', serverPicked: true }), 'gemini-3.5-flash-lite');
});

test('a model from another provider is never asked for', () => {
  const plan = { provider: 'shared', model: 'shared' };
  assert.equal(preferredModelFor(plan, { provider: 'gemini', model: 'gemini-3.5-flash' }), '');
});

test('a personal key keeps its model list, not a preference', () => {
  const plan = { provider: 'gemini', model: 'gemini-3.5-flash' };
  assert.equal(serverPickedModel(plan.provider, plan.model), false);
  assert.equal(preferredModelFor(plan, { provider: 'gemini', model: 'gemini-3.5-flash' }), '');
});

test('nothing to prefer before the first answer', () => {
  const plan = { provider: 'shared', model: 'shared' };
  assert.equal(preferredModelFor(plan, null), '');
  assert.equal(preferredModelFor(plan, { provider: 'shared', model: '' }), '');
  assert.equal(preferredModelFor(null, { provider: 'shared', model: 'x' }), '');
});

test('a review that re-pinned does not carry the old provider’s model across', () => {
  const plan = { provider: 'groq', model: 'openai/gpt-oss-120b' };
  const readBy = reviewPin({ provider: 'shared', model: 'shared' }, { provider: 'shared', model: 'gemini-3.5-flash', serverPicked: true });
  assert.equal(preferredModelFor(plan, readBy), '');
});

test('a re-read keeps the model the first reading used', async () => {
  // "Read the whole document again" builds a fresh review; the model travels with it, or the
  // second reading is a different model's reading of the same paper.
  const src = await import('node:fs').then((fs) => fs.readFileSync(new URL('./reviewrunner.js', import.meta.url), 'utf8'));
  assert.match(src, /readBy: carriedReadBy\(previous && previous\.readBy\)/);
});

test('a legacy readBy naming the provider is not carried into a re-read', async () => {
  const { carriedReadBy } = await import('./reviewrunner.js').catch(() => ({}));
  // reviewrunner imports React and the store, so the rule is checked where it lives.
  const src = await import('node:fs').then((fs) => fs.readFileSync(new URL('./reviewrunner.js', import.meta.url), 'utf8'));
  assert.match(src, /readBy: carriedReadBy\(previous && previous\.readBy\)/, 'a re-read carries the model through carriedReadBy');
  assert.match(src, /readBy\.model !== readBy\.provider \? readBy : null/, 'the provider name is not a model');
});
