// A fresh review must actually read.
//
// Round 2 on 1.0.143: "Read the whole document again" rebuilt the review and then
// reused the account's kept reading for every part, so every unit came back
// fresh:false, reused:true and the document was never re-read. The panel said so
// honestly, but the control promised a read. These tests hold the two halves that
// made that possible: the decision not to reuse, and the flags the unit carries
// when it is read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { reuseKept } from './fullreview.js';
import { nextPlan } from './ai.js';

const source = (name) => fs.readFileSync(path.join(import.meta.dirname, name), 'utf8');

test('a fresh review never reuses the reading the account already holds', () => {
  assert.equal(reuseKept(true), false, 'fresh: ask again, do not replay');
  assert.equal(reuseKept(false), true, 'not fresh: the kept reading may be shown again');
});

test('the runner asks the reuse decision with the review\'s own fresh flag', () => {
  const runner = source('reviewrunner.js');
  // The decision is made once, from the flag carried by the review, and it gates keptAnswer.
  assert.match(runner, /const kept = reuseKept\(fresh\) \? await keptAnswer\(/, 'readUnit must gate the kept reading on the flag');
  assert.match(runner, /readUnit\(projectId, unit, \{ fresh: Boolean\(review\.fresh\), where \}\)/, 'run() must hand the review\'s flag to each unit');
  assert.match(runner, /fresh: Boolean\(fresh\) \}/, 'the review must record that it is a fresh one');
});

test('a unit that was read says fresh, and a unit that was reused says reused', () => {
  const runner = source('reviewrunner.js');
  // The reading actually made: fresh true, not reused.
  assert.match(runner, /at: run\.at, fresh: true, by: run\.model \|\| run\.provider, run, reused: false/,
    'a unit read now is fresh and not reused');
  // The reading replayed from the account: fresh false, reused true.
  assert.match(runner, /fresh: false, by: run\.model \|\| run\.provider, run, reused: true/,
    'a replayed unit is not fresh');
});

test('a pinned model that refuses hands the review to the next AI in his order', () => {
  const settings = { aiProvider: 'gemini,groq', geminiKey: 'g', groqKey: 'r' };
  const plan = { provider: 'gemini', model: 'gemini-3.5-flash', temperature: 0, seed: 1 };
  const next = nextPlan(plan, settings);
  assert.ok(next, 'there is a next AI when the order has one');
  assert.equal(next.provider, 'groq', 'the pool he pays for is the fallback');
  // Nothing after the last provider: the review waits and says so rather than inventing one.
  assert.equal(nextPlan({ ...plan, provider: 'groq' }, { aiProvider: 'groq', groqKey: 'r' }), null);
});

test('a refusing model re-pins the review instead of retrying the same one', () => {
  const runner = source('reviewrunner.js');
  assert.match(runner, /const next = nextPlan\(plan\);/, 'the runner must ask for the next AI');
  assert.match(runner, /repinned: \{ from: plan\.provider, to: next\.provider/, 'and record that the review moved');
});

test('reading again never clears the review he already has', () => {
  const runner = source('reviewrunner.js');
  // The parts keep their suggestions until the new reading is written over them.
  assert.match(runner, /summary: kept \? kept\.summary \|\| '' : '', items: kept \? kept\.items \|\| \[\] : \[\]/,
    'a fresh review must carry the previous items forward');
  assert.match(runner, /freshReview\(doc, \{ fresh, previous: old \}\)/, 'and it must be given the previous review');
});
