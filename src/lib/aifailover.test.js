import test from 'node:test';
import assert from 'node:assert/strict';
import { geminiModelsFor } from './ai.js';
import { isInterruption } from './fullreview.js';
import { interruptionWords, midSentence, mismatchWords, noAiWords, stopWords } from './reviewrunner.js';

test('the pinned model is asked first and the rest of the line-up after it', () => {
  const line = geminiModelsFor({ model: 'gemini-3.5-flash-lite' });
  assert.equal(line[0], 'gemini-3.5-flash-lite');
  assert.ok(line.length >= 2, 'there is a second model to fall back to');
  assert.equal(new Set(line).size, line.length, 'no model is asked twice');
});

test('a plan with no model starts at the first of the line-up', () => {
  const line = geminiModelsFor({});
  assert.equal(line[0], 'gemini-3.5-flash');
});

test('a provider outage is not called a quota', () => {
  const words = stopWords({ name: 'Gemini (your key)', down: true, status: 503, appAi: 'on' });
  assert.match(words, /Your key is fine\. Google is busy/);
  assert.match(words, /503/);
  assert.doesNotMatch(words, /allowance/i);
  assert.doesNotMatch(words, /quota/i);
});

test('a spent allowance says so, and never claims no AI is switched on while the app AI is off', () => {
  const off = stopWords({ name: "The app's free AI", spent: true, appAi: 'off' });
  assert.match(off, /used today’s allowance/);
  assert.match(off, /switched off/);
  assert.doesNotMatch(off, /No other AI is switched on/);
  const signedOut = stopWords({ name: 'Claude', spent: true, appAi: 'signed-out' });
  assert.match(signedOut, /Sign in/);
  const on = stopWords({ name: "The app's free AI", spent: true, appAi: 'on' });
  assert.match(on, /Add your own Gemini or Groq key/);
  for (const x of [{ spent: true }, { status: 429 }, { down: true, status: 503 }]) assert.doesNotMatch(stopWords({ name: 'Gemini (your key)', ...x }), /add your own/i);
});

test('a rate limit is named as a rate limit', () => {
  const words = stopWords({ name: 'Gemini (your key)', status: 429, appAi: 'on' });
  assert.match(words, /rate-limited/);
  assert.doesNotMatch(words, /used today’s allowance/);
});

test('when another AI in the order was tried too, the message says that', () => {
  const words = stopWords({ name: 'Gemini (your key)', spent: true, others: 1, appAi: 'on' });
  assert.match(words, /did not answer either/);
});

test('a different model answering is never reported as a refusal', () => {
  // 19 Dec 2026: the guard in our own code held the part back, and the panel told the
  // person the app's AI "refused" and the next AI did not answer either. It answered.
  const shared = mismatchWords({ provider: 'gemini', model: 'gemini-3.5-flash-lite', serverPicked: true }, { model: 'gemini-3.5-flash' });
  assert.doesNotMatch(shared, /refus/i);
  assert.match(shared, /answered with a different model/);
  assert.match(shared, /gemini-3\.5-flash/);
  const own = mismatchWords({ model: 'gemini-3.5-flash' }, { model: 'openai/gpt-oss-120b' });
  assert.doesNotMatch(own, /refus/i);
  assert.match(own, /different model/);
  assert.match(own, /instead of gemini-3\.5-flash/);
});

test('a cut-off answer is our interruption, not the provider refusing', () => {
  // 19 Dec 2026: a reload killed account B's answer mid-call, the run read it as a
  // refusal, moved the whole review to the app's AI, and told the person his key had
  // refused. No failed call exists in that log.
  const abort = Object.assign(new Error('The user aborted a request.'), { name: 'AbortError' });
  assert.equal(isInterruption(abort), true);
  assert.equal(isInterruption(new Error('Failed to fetch')), true);
  assert.equal(isInterruption(new Error('Load failed')), true);
  assert.equal(isInterruption(Object.assign(new Error('x'), { interrupted: true })), true);
  // A provider answering with a real limit is not an interruption.
  assert.equal(isInterruption(Object.assign(new Error('quota exceeded'), { status: 429 })), false);
  assert.equal(isInterruption(new Error('The AI is busy, try again later')), false);
  assert.equal(isInterruption(null), false);
  const words = interruptionWords('Gemini (your key)');
  assert.doesNotMatch(words, /refus/i, 'a cut-off answer never says anyone refused');
  assert.match(words, /cut off/);
});

test('a name mid-sentence keeps its own capitals and loses only a leading article', () => {
  // "Gemini (your key) refused, so The app's free AI is reading the rest" (tester, 19 Dec 2026).
  assert.equal(midSentence("The app's free AI"), "the app's free AI");
  assert.equal(midSentence('Gemini (your key)'), 'Gemini (your key)');
  assert.equal(midSentence('Claude'), 'Claude');
  assert.equal(midSentence('A new reading'), 'a new reading');
  assert.equal(midSentence(''), '');
});

test('a stop with no AI says what to do about it', () => {
  // The reading stopped at 5 of 10 with no reason on screen; every stop names its cause now.
  assert.match(noAiWords(), /Settings/);
  assert.doesNotMatch(noAiWords(), /refus/i);
});
