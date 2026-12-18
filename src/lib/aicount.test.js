import test from 'node:test';
import assert from 'node:assert/strict';
import { allowanceNote, allowanceView } from './aicount.js';

const now = new Date('2026-12-18T09:00:00Z');
const today = '2026-12-18';

test('the two counters are told apart: actions here, allowance on the app', () => {
  // The case the tester saw: three actions on this device, the app's allowance untouched.
  const v = allowanceView({ usage: { day: today, count: 3, last: 'gemini', lastModel: 'gemini-3.5-flash' }, quota: { day: now.toDateString(), used: 0, left: 25, limit: 25 }, now });
  assert.equal(v.actions, 3);
  assert.equal(v.answeredBy, 'gemini');
  assert.equal(v.answeredByOwnKey, true);
  assert.equal(v.appLeft, 25);
  assert.equal(v.appUsed, 0);
  assert.match(allowanceNote(v), /your own key/, 'the screen says why the allowance did not move');
});

test('an action the app answered moves the allowance, and the note stays quiet', () => {
  const v = allowanceView({ usage: { day: today, count: 4, last: 'shared' }, quota: { day: now.toDateString(), used: 4, left: 21, limit: 25 }, now });
  assert.equal(v.answeredByApp, true);
  assert.equal(v.answeredByOwnKey, false);
  assert.equal(v.appLeft, 21);
  assert.equal(allowanceNote(v), '');
});

test('yesterday counts for nothing, and a stale allowance is not shown as today', () => {
  const v = allowanceView({ usage: { day: '2026-12-17', count: 9, last: 'shared' }, quota: { day: new Date('2026-12-17T09:00:00Z').toDateString(), used: 25, left: 0, limit: 25 }, now });
  assert.equal(v.actions, 0);
  assert.equal(v.appKnown, false);
  assert.equal(v.appLeft, null);
  assert.equal(allowanceNote(v), '');
});

test('an unlimited plan says so instead of showing an allowance', () => {
  const v = allowanceView({ usage: { day: today, count: 2, last: 'shared' }, quota: { day: now.toDateString(), unlimited: true, used: 2, left: null, limit: null }, now });
  assert.equal(v.unlimited, true);
  assert.match(allowanceNote(v), /no allowance/);
});

test('the app AI served by Groq is still the app AI, not the person’s Groq key', () => {
  // Live 1.0.110: a Test on the app's AI was answered by Groq inside the pool, and the
  // allowance line wrongly said "your own key answered" while the allowance had moved.
  const v = allowanceView({ usage: { day: today, count: 14, last: 'shared', servedBy: 'groq' }, quota: { day: now.toDateString(), used: 1, left: 24, limit: 25 }, now });
  assert.equal(v.answeredByApp, true);
  assert.equal(v.answeredByOwnKey, false);
  assert.equal(v.servedBy, 'groq');
  assert.equal(v.appLeft, 24);
  assert.equal(allowanceNote(v), '', 'no note when the allowance did move');
});
