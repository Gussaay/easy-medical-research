import test from 'node:test';
import assert from 'node:assert/strict';
import { checklistSplit, checklistPrompt, checklistMerge, checklistLine, parseVerdicts } from './checklistpass.js';

const MANUSCRIPT = `Title: Growth of infants in an orphanage: a cross-sectional study

Abstract
We measured 210 infants.

Methods
Inclusion criteria were age under five. Statistical analysis used SPSS.

Results
Weight rose in 45% of infants (95% CI 1.2 to 3.4).

Discussion
Limitations include the single site.
Funding: none.`;

test('the rules pass splits found from not found, with quotes', () => {
  const s = checklistSplit('STROBE', MANUSCRIPT, null);
  assert.ok(s.found.length > 0);
  assert.equal(s.found.length + s.missing.length, s.items.length);
  for (const it of s.found) assert.ok(it.where, `${it.n} carries its quote`);
});

test('the model is asked about every item, and a found item is not treated as a pass', () => {
  const s = checklistSplit('STROBE', MANUSCRIPT, null);
  const prompt = checklistPrompt('STROBE', s);
  assert.match(prompt, /the words being present is not the same as the item being met/);
  assert.match(prompt, /partial — "the quote" — missing:/);
  for (const it of s.found) assert.ok(prompt.includes(it.text), `${it.n} is put to the model with its quote`);
});

test('a model can say a quote is there but does not meet the item', () => {
  const s = checklistSplit('STROBE', MANUSCRIPT, null);
  const target = s.found[0];
  const merged = checklistMerge(s, `${target.n}. partial — "${target.where}" — missing: how bias was addressed`, 'gemini-2.5-pro');
  const line = merged.find((i) => i.n === target.n);
  assert.equal(line.verdict, 'partial');
  assert.equal(line.decidedBy, 'model');
  assert.equal(line.model, 'gemini-2.5-pro');
  const text = checklistLine(line);
  assert.ok(text.startsWith('~'), 'partial has its own mark, not a tick');
  assert.match(text, /does not say what the item asks/);
  assert.match(text, /gemini-2\.5-pro/);
});

test('an item the model did not address keeps the rules answer', () => {
  const s = checklistSplit('STROBE', MANUSCRIPT, null);
  const merged = checklistMerge(s, 'nothing parseable here', 'groq');
  for (const it of merged) {
    assert.equal(it.decidedBy, 'rules');
    assert.equal(it.verdict, it.found ? 'found' : 'missing');
  }
});

test('only the agreed line format is read', () => {
  const v = parseVerdicts('12. adequate — "we randomised" \n 13. missing — methods\nrandom prose');
  assert.equal(v['12'].verdict, 'adequate');
  assert.equal(v['13'].verdict, 'missing');
  assert.equal(Object.keys(v).length, 2);
});
