// A new reading arrives beside his review, never over it.
//
// Round 4 on 1.0.145 (18 Dec 2026): pressing "Read the whole document again" on a
// finished review of 84 suggestions dropped the panel to none, then rebuilt it part by
// part at 6 and 14. Keeping the old rows underneath was not enough: a re-read of the
// same text is a different, smaller reading, and it must not replace his. The old review
// stays whole until he chooses between them (owner, 18 Dec 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { itemsIn, readingDecision, readingState } from './reviewrunner.js';

const source = (name) => fs.readFileSync(path.join(import.meta.dirname, name), 'utf8');

const unit = (key, items) => ({ key, state: 'done', items: Array.from({ length: items }, (_, i) => ({ id: `${key}#${i}`, status: 'open' })) });

test('a review that holds suggestions is never read over: the new reading goes beside it', () => {
  const review = { at: 1, units: [unit('a:0', 6), unit('b:0', 8)] };
  assert.equal(itemsIn(review), 14);
  assert.equal(readingDecision({ review, reading: null, fresh: true }), 'beside');
});

test('with nothing to protect, reading again is the same review read again', () => {
  assert.equal(readingDecision({ review: null, reading: null, fresh: true }), 'again');
  assert.equal(readingDecision({ review: { at: 1, units: [unit('a:0', 0)] }, reading: null, fresh: true }), 'again');
  // Carrying on a review that is only part read is not a fresh read.
  assert.equal(readingDecision({ review: { at: 1, units: [unit('a:0', 4)] }, reading: null, fresh: false }), 'again');
});

test('a reading he has not answered yet is not thrown away by pressing again', () => {
  const reading = { at: 2, status: 'running', units: [unit('a:0', 2)] };
  assert.equal(readingDecision({ review: { at: 1, units: [unit('a:0', 9)] }, reading, fresh: true }), 'carry');
  assert.equal(readingDecision({ review: null, reading, fresh: false }), 'carry');
});

test('the beside branch writes the reading and leaves the review untouched', () => {
  const runner = source('reviewrunner.js');
  // The new reading is built into the reading slot.
  assert.match(runner, /setReading\(projectId, \(\) => \(\{\n\s*\.\.\.freshReview\(doc, \{ fresh: true, previous: null \}\),/,
    'the beside branch must build a reading of its own, with nothing carried into it');
  // It records what it sits beside, so the screen can say what he already has.
  assert.match(runner, /beside: \{[\s\S]*?items: itemsIn\(old\),/, 'it records the review it sits beside');
  // And the run is sent to the reading slot, not to his review.
  assert.match(runner, /run\(projectId, 'reading'\);/, 'the run writes into the reading');
});

test('taking the new reading keeps the one it replaced, and undo brings it back', () => {
  const runner = source('reviewrunner.js');
  assert.match(runner, /export function keepReading/, 'there is a way to take the new reading');
  assert.match(runner, /setReviewBefore\(projectId, old \|\| null\)/, 'the review it replaces is kept, not deleted');
  assert.match(runner, /export function discardReading/, 'and a way to keep his own review');
  assert.match(runner, /export function undoKeep/, 'taking a reading can be undone');
});

test('a resumed run knows which of the two it was reading', () => {
  const runner = source('reviewrunner.js');
  assert.match(runner, /run\(entry\.id, 'review'\)/, 'a review that was running resumes as the review');
  assert.match(runner, /run\(entry\.id, 'reading'\)/, 'a reading that was running resumes as the reading');
});

const done = (key, n) => ({ key, state: 'done', items: Array.from({ length: n }, (_, i) => ({ id: `${key}#${i}`, status: 'open' })) });

test('a reading is ready only when every part it set out to read was read', () => {
  const ready = readingState({ status: 'done', units: [done('a:0', 3), done('b:0', 5), { key: 'c:0', state: 'skipped', items: [] }] });
  assert.equal(ready.state, 'ready');
  assert.equal(ready.parts, 2);
  assert.equal(ready.items, 8);

  // Round 5 on 1.0.146: "A new reading is ready" over 0 of 10 parts. It is not ready.
  const empty = readingState({ status: 'done', units: Array.from({ length: 10 }, (_, i) => ({ key: `u${i}:0`, state: 'waiting', items: [] })) });
  assert.equal(empty.state, 'stopped');
  assert.equal(empty.ready, false);
  assert.equal(empty.done, 0);
  assert.equal(empty.parts, 10);
});

test('a reading still being made says it is reading, not ready', () => {
  const st = readingState({ status: 'running', units: [done('a:0', 2), { key: 'b:0', state: 'working', items: [] }] });
  assert.equal(st.state, 'reading');
  assert.equal(st.ready, false);
});

test('a stopped reading carries the reason it stopped', () => {
  const st = readingState({ status: 'paused', error: 'Gemini (your key) is busy or out of quota, and no other AI is switched on.', units: [{ key: 'a:0', state: 'failed', error: 'Gemini is busy.', items: [] }] });
  assert.equal(st.state, 'stopped');
  assert.match(st.reason, /busy/);
});

test('a reading that read nothing cannot be taken as his review', () => {
  const runner = source('reviewrunner.js');
  assert.match(runner, /if \(readingState\(reading\)\.done === 0\) return getReview\(projectId\);/, 'taking an empty reading must be refused');
});

test('the day\'s allowance running out is a refusal the review can act on, not a missing key', () => {
  const ai = source('ai.js');
  // It must carry the flags the runner reads: busy, a code, and when it comes back.
  assert.match(ai, /code: 'exhausted'/, 'a used-up allowance must carry the exhausted code');
  assert.match(ai, /const err = busyError\(/, 'and it must be a busy error, not a plain one');
  const runner = source('reviewrunner.js');
  assert.match(runner, /has used today.s allowance/, 'and the panel must name the allowance as the cause');
  // 19 Dec 2026: the panel may no longer say "no other AI is switched on" while the
  // app's own AI exists and is only switched off, so the wording moved into stopWords.
  assert.doesNotMatch(runner, /No other AI is switched on/, 'and it must not claim no other AI exists');
});

test('a new reading clears the previous reading’s verdict', () => {
  // 19 Dec 2026: the old reading's stop sentence stayed on screen beside the new one, so
  // one screen carried a verdict from a run that was not the one in progress.
  const runner = source('reviewrunner.js');
  assert.match(runner, /if \(old && \(old\.error \|\| old\.movedTo\)\)/, 'the beside branch clears the old verdict');
  assert.match(runner, /\{ \.\.\.r, error: '', movedTo: null \}/, 'the error and the moved-to line both go');
});

test('trying the new reading again never wipes what it could not continue', () => {
  const runner = source('reviewrunner.js');
  // The replacement is started only when an AI can answer, and the partial reading is kept first.
  assert.match(runner, /export function restartReading/, 'there is a restart that protects the partial reading');
  assert.match(runner, /if \(!hasKey\(\)\) return \{ started: false, reason: noAiWords\(\) \};/, 'with no AI it changes nothing and says why');
  assert.match(runner, /setStore\(`readingKept:\$\{projectId\}`/, 'the partial reading is kept aside before the new one starts');
  assert.match(runner, /restorePartialReading\(projectId\)/, 'and comes back when the new one read nothing');
  const panel = source('../components/FullReview.jsx');
  assert.doesNotMatch(panel, /onRetry=\{\(\) => \{ discardReading/, 'the retry no longer discards first');
  assert.match(panel, /const out = restartReading\(project.id\);/, 'the panel calls the protected restart');
});

test('a skipped suggestion can be brought back without hunting for its row', () => {
  const panel = source('../components/FullReview.jsx');
  assert.match(panel, /data-testid="skipped-here"/, 'the section says how many were skipped here');
  assert.match(panel, /data-testid="bring-back-all"/, 'and brings them back in one press');
});

test('a reading that switched model says where it switched and what the key said', () => {
  const runner = source('reviewrunner.js');
  assert.match(runner, /part: unit\.title \|\| '',/, 'the switch records the part');
  assert.match(runner, /reason: String\(reason \|\| ''\)\.slice\(0, 160\),/, 'and the reason the key gave');
  const panel = source('../components/FullReview.jsx');
  assert.match(panel, /midSentence\(review\.movedTo\.to\)/, 'the sentence does not capitalise mid-sentence');
});
