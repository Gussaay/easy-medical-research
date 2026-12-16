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

test('a paper whose title names another illness is off the question, even if its abstract mentions it', async () => {
  const { paperFits, questionFacts } = await import('../../agent-functions/core/fit.js');
  const facts = questionFacts('What is the best antibiotic for pneumonia in children under five?');
  for (const title of ['Bacterial meningitis in Malawian children', 'Mass azithromycin for trachoma and child mortality', 'Asthma exacerbations in school children', 'Acute sinusitis in children']) {
    assert.equal(paperFits(facts, { title, abstract: 'Children with pneumonia were also seen.' }).ok, false, title);
  }
  assert.equal(paperFits(facts, { title: 'Amoxicillin for chest-indrawing pneumonia in children', abstract: '' }).ok, true);
  assert.equal(paperFits(facts, { title: 'Pneumococcal conjugate vaccine impact in young children', abstract: 'Pneumonia admissions fell.' }).ok, true);
});
