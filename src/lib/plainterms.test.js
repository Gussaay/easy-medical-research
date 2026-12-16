import test from 'node:test';
import assert from 'node:assert/strict';
import { plainTerms, tryTwice } from './sources.js';

test('a question typed as a sentence keeps only its content words', () => {
  assert.equal(plainTerms('What is the best antibiotic for pneumonia in children under five?'), 'antibiotic pneumonia children five');
  assert.equal(plainTerms('Does zinc reduce diarrhoea duration in children?'), 'zinc reduce diarrhoea duration children');
});

test('keywords already typed as keywords stay the same', () => {
  assert.equal(plainTerms('zinc diarrhoea children'), 'zinc diarrhoea children');
  assert.equal(plainTerms('low-birth-weight'), 'low-birth-weight');
});

test('a source that fails once is asked once more, and a second failure still fails', async () => {
  let calls = 0;
  assert.equal(await tryTwice(async () => { calls += 1; if (calls === 1) throw new Error('busy'); return 'ok'; }, 1), 'ok');
  calls = 0;
  await assert.rejects(tryTwice(async () => { calls += 1; throw new Error('busy'); }, 1));
  assert.equal(calls, 2);
});
