import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveMode, DEFAULT_MODE, KNOWN } from '../../agent-functions/core/librarymode.js';

test('a library document with no pointer means the v1 corpus on Gemini', () => {
  const m = resolveMode({});
  assert.equal(m.collection, DEFAULT_MODE.collection);
  assert.equal(m.embedField, DEFAULT_MODE.embedField);
  assert.equal(m.embedModel, DEFAULT_MODE.embedModel);
  assert.equal(m.floor, 0.74);
  assert.equal(m.embedder, 'gemini');
  assert.equal(m.servable, true);
});

test('a pointer at Gemma is not served while its floor is unmeasured', () => {
  const m = resolveMode({ collection: 'passages', embedField: 'embeddingGemma', embedModel: 'embeddinggemma-300m' });
  assert.equal(m.servable, false);
  assert.equal(m.floor, null);
  assert.match(m.why, /no measured floor for embeddinggemma-300m/);
});

test('an unknown model is refused rather than given a default floor', () => {
  const m = resolveMode({ embedModel: 'some-other-model' });
  assert.equal(m.servable, false);
  assert.equal(m.floor, null);
});

test('every known model carries a floor and an embedder', () => {
  for (const [name, k] of Object.entries(KNOWN)) {
    assert.ok(k.floor > 0, `${name} has no floor`);
    assert.ok(k.embedder, `${name} has no embedder`);
    assert.equal(k.dims, 768);
  }
});

test('blank fields fall back rather than resolving to an empty collection', () => {
  const m = resolveMode({ collection: '   ', embedField: '', embedModel: null });
  assert.equal(m.collection, 'passages');
  assert.equal(m.embedField, 'embedding');
  assert.equal(m.embedModel, 'gemini-embedding-001');
});
