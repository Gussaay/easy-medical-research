// A provider that says its day is used up is routed around, not fatal, and the
// owner's own daily limit counts the requests that are in flight (owner, 19 Dec 2026).
//
// Two questions were open. First: when a provider reports a cap, does the pool skip
// it and answer from another provider, or does the call fail and take the review with
// it? Second: a Groq key read 112 of 100 - is the counter on the wrong day boundary?
// These tests hold the answers.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { keyDay, keyOrder, keyState, nextDailyReset, restAfter } from '../../functions/keyPool.js';

const source = (name) => fs.readFileSync(path.join(import.meta.dirname, name), 'utf8');
const fnSource = fs.readFileSync(path.join(import.meta.dirname, '..', '..', 'functions', 'index.js'), 'utf8');
const NOW = Date.UTC(2026, 11, 19, 6, 0, 0);

test('a provider that reports its day is spent is rested until the provider\'s own day starts', () => {
  const rest = restAfter({ status: 429, daily: true }, NOW, 1);
  assert.equal(rest.exhaustedUntil, nextDailyReset(NOW), 'rested until the provider day resets');
  assert.ok(rest.exhaustedUntil > NOW, 'which is in the future');
  assert.equal(rest.restUntil, 0, 'not a short rest: the day is what ran out');
});

test('a key that is rested for the day is skipped, and the pool answers from the next key', () => {
  const spent = { id: 'groq-1', provider: 'groq', on: true, exhaustedUntil: nextDailyReset(NOW) };
  const ready = { id: 'groq-2', provider: 'groq', on: true };
  assert.equal(keyState(spent, NOW), 'exhausted');
  assert.deepEqual(keyOrder('groq', [spent, ready], {}, NOW, { on: false, has: false }), ['groq-2'],
    'the exhausted key is not offered, the ready one is');
});

test('a per-minute cap rests the key for the time the provider asks, not for the day', () => {
  const rest = restAfter({ status: 429, daily: false, retryAfter: 30 }, NOW, 1);
  assert.equal(rest.exhaustedUntil, 0);
  assert.equal(rest.restUntil, NOW + 30000);
});

test('the pool walks the providers in order and keeps going after a refusal', () => {
  const pool = fnSource.slice(fnSource.indexOf('async function askPool'), fnSource.indexOf('export const aiShared'));
  assert.match(pool, /for \(const provider of order\)/, 'every provider is tried');
  assert.match(pool, /await noteKeyFail\(id, provider, e\);/, 'a refusal rests that key');
  assert.match(pool, /return \{ out: \{ text: out\.text, model: out\.model \}, provider \};/, 'and the next key or provider answers');
});

test('the provider day and its reset are the same day: both Los Angeles', () => {
  const reset = nextDailyReset(NOW);
  assert.equal(keyDay(new Date(reset - 1000)), keyDay(new Date(NOW)), 'a second before the reset is the same provider day');
  assert.notEqual(keyDay(new Date(reset)), keyDay(new Date(NOW)), 'the reset opens a new one');
});

test('a request is reserved against the cap before it is made, and given back if it fails', () => {
  assert.match(fnSource, /const reserved = await reserveKeyUse\(id\);/, 'reserved before the call');
  assert.match(fnSource, /await noteKeyUse\(id, uid, out, \{ reserved \}\);/, 'the answer is not counted twice');
  assert.match(fnSource, /if \(reserved\) await releaseKeyUse\(id\);/, 'a failed request gives its reservation back');
  assert.match(fnSource, /\.\.\.\(reserved \? \{\} : \{ requests: FieldValue\.increment\(1\) \}\)/, 'only an unreserved request is counted on the answer');
  assert.match(fnSource, /if \(pool\.keys\.some\(\(k\) => Number\(k\.dailyLimit\) > 0\)\) pool = await loadPool\(true\);/, 'a cap is read fresh, not from a 30-second-old snapshot');
});
