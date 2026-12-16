import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILTIN_ID, FREE_DAILY_REQUESTS, cleanEntry, groqHeaders, keyOrder, keyProblem, keyState, maskKey,
  nextDailyReset, poolSummary, remainingToday, restAfter, topUsers,
} from '../../functions/keyPool.js';

const G = 'AIza' + 'x'.repeat(35);
const Q = 'gsk_' + 'a'.repeat(48);

test('a key is only ever shown masked', () => {
  assert.equal(maskKey(G), 'AIza…xxxx');
  assert.ok(!maskKey(G).includes('x'.repeat(5)));
  assert.equal(maskKey(''), '');
});

test('keys are checked for their provider before they are saved', () => {
  assert.equal(keyProblem('gemini', G), '');
  assert.equal(keyProblem('groq', Q), '');
  assert.match(keyProblem('gemini', Q), /AIza/);
  assert.match(keyProblem('groq', G), /gsk_/);
  assert.match(keyProblem('claude', G), /Gemini or Groq/);
  assert.equal(keyProblem('gemini', ` ${G}\n`), '');
});

test('Gemini left today is an estimate; Groq uses its own figure', () => {
  const g = cleanEntry({ provider: 'gemini' });
  assert.deepEqual(remainingToday(g, { requests: 40 }), { used: 40, limit: FREE_DAILY_REQUESTS.gemini, left: 210, estimated: true, source: 'typical' });
  const own = cleanEntry({ provider: 'gemini', dailyLimit: 1500 });
  assert.equal(remainingToday(own, { requests: 40 }).left, 1460);
  assert.equal(remainingToday(own, { requests: 40 }).source, 'owner');
  const q = cleanEntry({ provider: 'groq' });
  const r = remainingToday(q, { requests: 12, providerLimit: 1000, providerLeft: 985 });
  assert.equal(r.left, 985);
  assert.equal(r.estimated, false);
  assert.equal(remainingToday(q, { requests: 12 }).estimated, true);
});

test('the pool tries the key with most room first, the built-in key last', () => {
  const keys = [
    { id: 'a', ...cleanEntry({ provider: 'gemini' }) },
    { id: 'b', ...cleanEntry({ provider: 'gemini' }) },
    { id: 'c', ...cleanEntry({ provider: 'gemini', on: false }) },
    { id: 'd', ...cleanEntry({ provider: 'gemini', rejected: true }) },
    { id: 'e', ...cleanEntry({ provider: 'gemini', restUntil: Date.now() + 60000 }) },
    { id: 'f', ...cleanEntry({ provider: 'gemini' }) },
    { id: 'q', ...cleanEntry({ provider: 'groq' }) },
  ];
  const usage = { a: { requests: 100 }, b: { requests: 10 }, f: { requests: 250 } };
  assert.deepEqual(keyOrder('gemini', keys, usage, Date.now(), { on: true, has: true }), ['b', 'a', BUILTIN_ID.gemini]);
  assert.deepEqual(keyOrder('gemini', keys, usage, Date.now(), { on: false, has: true }), ['b', 'a']);
  assert.deepEqual(keyOrder('groq', keys, usage, Date.now(), { on: true, has: false }), ['q']);
  assert.deepEqual(keyOrder('gemini', [], {}, Date.now(), { on: true, has: true }), [BUILTIN_ID.gemini]);
});

test('a refused key rests a minute, or until the provider day starts again', () => {
  const now = Date.UTC(2026, 11, 16, 17, 0);
  assert.equal(restAfter({ status: 429 }, now), now + 65000);
  assert.equal(restAfter({ status: 429, retryAfter: '20' }, now), now + 20000);
  const reset = restAfter({ status: 429, daily: true }, now);
  assert.equal(reset, nextDailyReset(now));
  assert.equal(new Date(reset).toISOString(), '2026-12-17T08:00:00.000Z');
  assert.equal(restAfter({ status: 500 }, now), 0);
  assert.equal(keyState(cleanEntry({ restUntil: now + 1 }), now), 'resting');
  assert.equal(keyState(cleanEntry({}), now), 'ready');
});

test('Groq headers are read as numbers', () => {
  const h = { 'x-ratelimit-limit-requests': '1000', 'x-ratelimit-remaining-requests': '997', 'x-ratelimit-remaining-tokens': '' };
  assert.deepEqual(groqHeaders((k) => h[k] ?? null), { providerLimit: 1000, providerLeft: 997, tokensLeftMinute: null });
});

test('top users are ranked by requests with their share', () => {
  const t = topUsers([{ uid: 'x', requests: 3, tokens: 30 }, { uid: 'y', requests: 1 }, { uid: 'x', requests: 2, tokens: 5 }, { uid: 'z', requests: 0 }]);
  assert.deepEqual(t.map((r) => [r.uid, r.requests, r.tokens, r.share]), [['x', 5, 35, 83.3], ['y', 1, 0, 16.7]]);
});

test('pool summary adds up ready keys only for what is left', () => {
  const keys = [
    { id: 'a', ...cleanEntry({ provider: 'gemini' }) },
    { id: 'b', ...cleanEntry({ provider: 'gemini', on: false }) },
    { id: 'q', ...cleanEntry({ provider: 'groq' }) },
  ];
  const s = poolSummary(keys, { a: { requests: 50 }, b: { requests: 5 }, q: { requests: 1, providerLeft: 999, providerLimit: 1000 } });
  assert.deepEqual(s.gemini, { keys: 2, ready: 1, used: 55, left: 200, limit: 250, estimated: true });
  assert.deepEqual(s.groq, { keys: 1, ready: 1, used: 1, left: 999, limit: 1000, estimated: false });
});
