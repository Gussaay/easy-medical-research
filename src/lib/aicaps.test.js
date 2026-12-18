import test from 'node:test';
import assert from 'node:assert/strict';
import { AI_DEFAULTS } from '../../functions/aiCore.js';
import { AI_CAP_FIELDS, aiCapsDraft, cleanAiCaps, effectiveAiCaps } from './aiCaps.js';

test('with nothing saved, both values come from the code default', () => {
  const eff = effectiveAiCaps({});
  assert.deepEqual(eff.perUserDaily, { value: AI_DEFAULTS.perUserDaily, from: 'default' });
  assert.deepEqual(eff.dailyPool, { value: AI_DEFAULTS.dailyPool, from: 'default' });
});

test('a value saved in the document wins and is reported as coming from it', () => {
  const eff = effectiveAiCaps({ perUserDaily: 300, dailyPool: 9000 });
  assert.deepEqual(eff.perUserDaily, { value: 300, from: 'document' });
  assert.deepEqual(eff.dailyPool, { value: 9000, from: 'document' });
});

test('a value the server would ignore falls back to the default, not to the bad number', () => {
  for (const bad of ['', 'abc', -5, null, undefined, NaN]) {
    const eff = effectiveAiCaps({ perUserDaily: bad });
    assert.equal(eff.perUserDaily.value, AI_DEFAULTS.perUserDaily);
    assert.equal(eff.perUserDaily.from, 'default');
  }
  // zero is a real answer: the cap is switched off for everyone, not missing
  assert.deepEqual(effectiveAiCaps({ perUserDaily: 0 }).perUserDaily, { value: 0, from: 'document' });
});

test('the draft starts at what is in force, document first', () => {
  assert.equal(aiCapsDraft({}).perUserDaily, String(AI_DEFAULTS.perUserDaily));
  assert.equal(aiCapsDraft({ perUserDaily: 12 }).perUserDaily, '12');
});

test('the draft keeps both fields and refuses a pool smaller than one person allowance', () => {
  assert.deepEqual(cleanAiCaps({ perUserDaily: '200', dailyPool: '6400' }), { caps: { perUserDaily: 200, dailyPool: 6400 } });
  assert.deepEqual(cleanAiCaps({ perUserDaily: '300', dailyPool: '200' }), { error: 'poolBelowPerson' });
  assert.deepEqual(cleanAiCaps({ perUserDaily: 'many', dailyPool: '200' }), { error: 'perUserDaily' });
  assert.deepEqual(cleanAiCaps({ perUserDaily: '10', dailyPool: '' }), { error: 'dailyPool' });
});

test('the default cap clears a full review', () => {
  // a review makes dozens of shared calls; the per-person default has to be
  // well clear of that, and the pool has to clear one person's whole day
  assert.ok(AI_DEFAULTS.perUserDaily >= 200);
  assert.ok(AI_DEFAULTS.dailyPool >= AI_DEFAULTS.perUserDaily);
  assert.equal(AI_CAP_FIELDS.length, 2);
});
