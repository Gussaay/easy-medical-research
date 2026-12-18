import test from 'node:test';
import assert from 'node:assert/strict';
import { TASKS, PROVIDER_MODELS, route, taskNames, LONG_TEXT } from './routing.js';

test('every task routes to a model that exists for that provider', () => {
  for (const name of taskNames()) {
    const r = route(name);
    if (r.by === 'rules') {
      assert.equal(r.provider, null, `${name}: a rules task asks no provider`);
      assert.equal(r.model, null, `${name}: a rules task asks no model`);
      continue;
    }
    assert.ok(r.provider && r.model, `${name}: routed to a provider and a model`);
    assert.ok(PROVIDER_MODELS[r.provider].includes(r.model), `${name}: ${r.model} is one of ${r.provider}'s models`);
    assert.ok(r.why && r.why.length > 10, `${name}: says why`);
  }
});

test('an unknown task is not quietly sent to a model', () => {
  const r = route('somethingNobodyDeclared');
  assert.equal(r.by, 'unknown');
  assert.equal(r.model, null);
});

test('the deterministic tasks never involve a model', () => {
  for (const name of ['wordCount', 'sectionBounds', 'referenceFormat', 'citationPresent', 'chapterChecks', 'bannedPhrases']) {
    assert.equal(route(name, { chars: 50000 }).by, 'rules', `${name} stays rules whatever the size`);
  }
});

test('Arabic goes to Gemini, whatever the size', () => {
  const r = route('reviewSection', { chars: 40000, arabic: true });
  assert.equal(r.provider, 'gemini');
});

test('long text goes to Groq at speed, deep work goes to the deeper model', () => {
  assert.equal(route('editManuscript', { chars: LONG_TEXT + 1 }).provider, 'groq');
  assert.equal(route('contradictions', { chars: 3000 }).model, 'gemini-2.5-pro');
});

test('short shallow work uses the smallest model', () => {
  assert.equal(route('refineQuestion', { chars: 900 }).model, 'openai/gpt-oss-20b');
});
