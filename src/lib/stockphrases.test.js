import test from 'node:test';
import assert from 'node:assert/strict';
import { findStockPhrases, humanizeCheck, STOCK_PHRASES } from './stockphrases.js';
import { extractByRules, fieldsNeedingModel } from './studyextract.js';

test('stock phrases are found with their positions, ignoring case', () => {
  const found = findStockPhrases('We delve into this. Furthermore, it is important to note the landscape.');
  const names = found.map((f) => f.phrase);
  assert.ok(names.includes('delve'));
  assert.ok(names.includes('furthermore'));
  assert.ok(names.includes('it is important to note'));
  assert.ok(names.includes('landscape'));
});

test('clean text does not buy a model call', () => {
  const r = humanizeCheck('We measured 210 infants. Weight rose by 12% over six weeks.');
  assert.equal(r.clean, true);
  assert.equal(r.found.length, 0);
  assert.match(r.why, /nothing was sent to a model/i);
});

test('dirty text says what it found and why a model is worth it', () => {
  const r = humanizeCheck('We delve into the robust landscape.');
  assert.equal(r.clean, false);
  assert.match(r.why, /stock phrase/);
});

test('every listed phrase is a phrase, not a sentence fragment', () => {
  for (const p of STOCK_PHRASES) assert.ok(p.trim().length > 2, `${p} is usable`);
});

test('the numbers in a study are read by rules, with their sentence', () => {
  const text = 'A total of 210 infants were enrolled. The mean age was 7.4 months. Weight rose (p<0.001) over 6 weeks.';
  const r = extractByRules(text, ['sampleSize', 'age', 'pValue', 'duration']);
  assert.equal(r.sampleSize.value, 'A total of 210');
  assert.match(r.age.value, /7\.4/);
  assert.match(r.pValue.value, /p<0\.001/);
  assert.match(r.duration.value, /6 weeks/);
  assert.ok(r.sampleSize.evidence.includes('210 infants'));
});

test('fields rules cannot settle are the ones left for a model', () => {
  const text = 'A total of 210 infants were enrolled.';
  const left = fieldsNeedingModel(text, ['sampleSize', 'studyDesign']);
  assert.deepEqual(left, ['studyDesign']);
});
