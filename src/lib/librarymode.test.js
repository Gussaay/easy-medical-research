import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveMode, DEFAULT_MODE, KNOWN, floorFor, isArabic } from '../../agent-functions/core/librarymode.js';

test('a library document with no pointer means the merged library on local Gemma', () => {
  const m = resolveMode({});
  assert.equal(m.collection, 'passages');
  assert.equal(m.embedField, 'embeddingGemma');
  assert.equal(m.embedModel, 'embeddinggemma-300m');
  assert.equal(m.floor, 0.60);
  assert.equal(m.embedder, 'gemma');
  assert.equal(m.servable, true);
});

test('no path falls back to the retired Gemini field', () => {
  assert.notEqual(DEFAULT_MODE.embedField, 'embedding');
  assert.equal(KNOWN['gemini-embedding-001'], undefined);
  const g = resolveMode({ embedField: 'embedding', embedModel: 'gemini-embedding-001' });
  assert.equal(g.servable, false);
  for (const k of Object.values(KNOWN)) assert.equal(k.embedder, 'gemma');
});

test('a pointer naming the Gemini field is refused even without a model', () => {
  const m = resolveMode({ embedField: 'embedding' });
  assert.equal(m.servable, false);
  assert.match(m.why, /does not hold/);
  assert.equal(resolveMode({ embedField: 'embedding', embedModel: 'embeddinggemma-300m' }).servable, false);
});

test('a pointer at Gemma is served with its own floor, once that floor exists', () => {
  // 0.60 is the noise gate derived from the 100-question sweep on 2026-12-21, not the
  // 0.74 that belongs to gemini-embedding-001. A model whose floor has not been derived
  // is still refused - see the unknown-model test below.
  const m = resolveMode({ collection: 'passages', embedField: 'embeddingGemma', embedModel: 'embeddinggemma-300m' });
  assert.equal(m.servable, true);
  assert.equal(m.floor, 0.60);
  assert.equal(m.embedder, 'gemma');
  assert.equal(m.embedField, 'embeddingGemma');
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
  assert.equal(m.embedField, 'embeddingGemma');
  assert.equal(m.embedModel, 'embeddinggemma-300m');
});

// One model, two floors: the number fitted on English questions must not be applied to a
// question written in Arabic. 0.60 comes from the English sweep (run 50741151635) and
// 0.55 from the Arabic one (run 50753905056), both 2026-12-21, both on the owner's own
// questions. At 0.60 five of his forty Arabic clinical questions returned nothing.
const GEMMA = resolveMode({ collection: 'passages', embedField: 'embeddingGemma', embedModel: 'embeddinggemma-300m' });

test('an English question is judged by the English floor', () => {
  assert.equal(floorFor(GEMMA, 'What respiratory rate counts as fast breathing in a child aged 2 to 59 months?'), 0.60);
});

test('an Arabic question is judged by the Arabic floor', () => {
  assert.equal(floorFor(GEMMA, 'ما هو عبء الالتهاب الرئوي عند الأطفال في السودان؟'), 0.55);
});

test('the Arabic floor is not a loosening: it is higher than the loudest off-corpus Arabic question', () => {
  // The loudest off-corpus Arabic question scored 0.522 (sweep 50753905056).
  assert.ok(GEMMA.floorAr > 0.522);
});

test('script detection reads the script, not the keyboard', () => {
  assert.equal(isArabic('ما جرعة الأموكسيسيلين عند الأطفال؟'), true);
  assert.equal(isArabic('What is the dose of amoxicillin?'), false);
  assert.equal(isArabic('amoxicillin 40 mg/kg'), false);
  assert.equal(isArabic(''), false);
});

test('a retired model has no floor for either language', () => {
  const gemini = resolveMode({ embedModel: 'gemini-embedding-001' });
  assert.equal(floorFor(gemini, 'ما جرعة الأموكسيسيلين؟'), null);
  assert.equal(floorFor(gemini, 'What is the dose of amoxicillin?'), null);
});

test('a model with no measured floor has no floor for either language', () => {
  const unknown = resolveMode({ embedModel: 'some-other-model' });
  assert.equal(floorFor(unknown, 'ما جرعة الأموكسيسيلين؟'), null);
  assert.equal(floorFor(unknown, 'What is the dose of amoxicillin?'), null);
});
