import test from 'node:test';
import assert from 'node:assert/strict';
import { checklistSplit, checklistPrompt, checklistMerge, checklistLine, parseVerdicts, stabilityOf, stateMap } from './checklistpass.js';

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
  for (const it of s.found) assert.ok(prompt.includes(it.en), `${it.n} is put to the model with its quote`);
  assert.ok(!prompt.includes('undefined'), 'no item reaches the prompt without its wording');
});

test('a model can say a quote is there but does not meet the item', () => {
  const s = checklistSplit('STROBE', MANUSCRIPT, null);
  const target = s.found[0];
  // the element must come from the item's own wording (owner, 19 Dec 2026)
  const element = (target.en.toLowerCase().match(/[a-z][a-z-]{3,}/g) || [])[0];
  const merged = checklistMerge(s, `${target.n}. partial — "${target.where}" — missing: ${element}`, 'gemini-2.5-pro');
  const line = merged.find((i) => i.n === target.n);
  assert.equal(line.verdict, 'partial');
  assert.equal(line.decidedBy, 'model');
  assert.equal(line.model, 'gemini-2.5-pro');
  const text = checklistLine(line);
  assert.ok(text.startsWith('~'), 'partial has its own mark, not a tick');
  assert.match(text, /does not say what the item asks/);
  assert.match(text, new RegExp(element), 'the line names the element that is missing');
  assert.match(text, /gemini-2\.5-pro/);
});

test('a partial with no element of the item is not accepted, and says so', () => {
  const s = checklistSplit('STROBE', MANUSCRIPT, null);
  const target = s.found[0];
  const merged = checklistMerge(s, `${target.n}. partial — "${target.where}" — the sentence does not say what the item asks`, 'gemini-2.5-pro');
  const line = merged.find((i) => i.n === target.n);
  assert.equal(line.verdict, 'unclear', 'an opinion without an element is not a state');
  assert.equal(line.rejected, 'partial-without-element');
  assert.match(checklistLine(line), /named no element/);
  // an element that is not in the item's wording is no better
  const wrong = checklistMerge(s, `${target.n}. partial — "${target.where}" — missing: zebra migration patterns`, 'gemini-2.5-pro');
  assert.equal(wrong.find((i) => i.n === target.n).verdict, 'unclear');
});

test('the same text and the same answer give the same states every run', () => {
  const s = checklistSplit('STROBE', MANUSCRIPT, null);
  const target = s.found[0];
  const element = (target.en.toLowerCase().match(/[a-z][a-z-]{3,}/g) || [])[0];
  const answer = `${target.n}. partial — "${target.where}" — missing: ${element}`;
  const first = stateMap(checklistMerge(s, answer, 'gemini-2.5-pro'));
  const second = stateMap(checklistMerge(s, answer, 'gemini-2.5-pro'));
  assert.deepEqual(first, second, 'the same input must give the same states');
  assert.equal(stabilityOf(first, second).stable, true);
  // a state that flips between runs is what the log has to show
  const flipped = { ...first, [String(target.n)]: 'adequate' };
  const st = stabilityOf(first, flipped);
  assert.equal(st.stable, false);
  assert.equal(st.flips[0].n, String(target.n));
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
