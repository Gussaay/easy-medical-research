// A press must either fire a call or say the exact wait (owner, 19 Dec 2026).
//
// "Try now" woke a sleeper and nothing else. When there was no sleeper - the run
// had stopped, the app had been reopened, the review was finished - the press did
// nothing at all and the screen did not change, so the button read as broken. It
// now returns what it did, and says what the review is waiting for when it cannot
// act, and both panels show that sentence.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tryNow } from './reviewrunner.js';

const source = (name) => fs.readFileSync(path.join(import.meta.dirname, name), 'utf8');
const panel = (name) => fs.readFileSync(path.join(import.meta.dirname, '..', 'components', name), 'utf8');

test('a press with no review says so instead of doing nothing', () => {
  const out = tryNow('no-such-project');
  assert.equal(out.fired, false);
  assert.match(out.reason, /no review here to carry on with/i);
});

test('the press reports whether it fired, and never returns nothing', () => {
  const runner = source('reviewrunner.js');
  assert.match(runner, /const wake = \(projectId\) => \{ const done = sleepers\.get\(projectId\); if \(!done\) return false; done\(\); return true; \}/,
    'waking must say whether there was anything to wake');
  assert.match(runner, /if \(wake\(projectId\)\) return go\(\);/, 'a sleeping review is woken and that is a fired press');
  assert.match(runner, /run\(projectId, where\);\n    return go\(\);/, 'a running review with nothing asleep is started again, which fires a call');
  assert.match(runner, /status: 'running', error: '',\n      units: r\.units\.map\(\(u\) => \(u\.state === 'failed' \? \{ \.\.\.u, state: 'waiting', rounds: 0 \} : u\)\),/,
    'a paused review carries on from where it stopped');
});

test('a press that cannot act leaves a sentence on the panel, not silence', () => {
  const runner = source('reviewrunner.js');
  assert.match(runner, /const say = \(text\) => \{ setLive\(projectId, \{ \.\.\.here, wait: null, note: text \}\); return \{ fired: false, where, reason: text \}; \}/,
    'the reason is put where the panel reads it');
  assert.match(panel('FullReview.jsx'), /\{live\?\.note && <p/, 'the review panel shows it');
  assert.match(panel('ManuscriptStart.jsx'), /\{reviewLive\?\.note && <p/, 'the analysis panel shows it');
});

test('a finished review says it is finished rather than pretending to retry', () => {
  const runner = source('reviewrunner.js');
  assert.match(runner, /if \(review\.status === 'done'\) return say\('This review is finished\. Read the document again to ask the AI once more\.'\)/);
});
