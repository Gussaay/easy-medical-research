// One reading, one model (developer review, 17 Dec 2026): a busy or over-quota
// AI is an error the person can act on, never a quiet change of model in the
// middle of a review.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BUSY, Busy, KeyRejected, askPinned } from './pinned.js';

function stub(replies) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    const r = replies.shift() || { status: 500 };
    return {
      status: r.status,
      ok: r.status < 300,
      headers: { get: (name) => (name === 'retry-after' ? (r.retryAfter ?? null) : null) },
      json: async () => r.body,
    };
  };
  return { calls, fetchImpl };
}

const geminiOk = { status: 200, body: { candidates: [{ content: { parts: [{ text: '{"summary":"ok"}' }] } }] } };
const groqOk = { status: 200, body: { choices: [{ message: { content: '{"summary":"ok"}' } }] } };

test('a busy pinned model fails with "busy, try again later" and never asks a second model', async () => {
  const { calls, fetchImpl } = stub([{ status: 429 }, geminiOk]);
  await assert.rejects(
    askPinned({ provider: 'gemini', model: 'gemini-3.5-flash', prompt: 'p', geminiKey: 'k', fetchImpl }),
    (e) => e instanceof Busy && /busy/i.test(e.message) && /try again later/i.test(e.message),
  );
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /models\/gemini-3\.5-flash:generateContent/);
});

test('an over-quota Groq key fails instead of falling to the next model in the list', async () => {
  const { calls, fetchImpl } = stub([{ status: 429, retryAfter: '12' }, groqOk]);
  await assert.rejects(
    askPinned({ provider: 'groq', model: 'openai/gpt-oss-120b', prompt: 'p', groqKey: 'k', fetchImpl }),
    (e) => e instanceof Busy && e.retryAfter === 12,
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.model, 'openai/gpt-oss-120b');
});

test('the pinned model answers at temperature 0 with the fixed seed, and says which model it was', async () => {
  const { calls, fetchImpl } = stub([geminiOk]);
  const out = await askPinned({ provider: 'gemini', model: 'gemini-3.5-flash', prompt: 'p', geminiKey: 'k', fetchImpl, temperature: 0, seed: 20261217 });
  assert.deepEqual(out, { text: '{"summary":"ok"}', provider: 'gemini', model: 'gemini-3.5-flash' });
  assert.equal(calls[0].body.generationConfig.temperature, 0);
  assert.equal(calls[0].body.generationConfig.seed, 20261217);
});

test('an empty reply is an error, not a reason to ask another model', async () => {
  const { calls, fetchImpl } = stub([{ status: 200, body: { candidates: [{ content: { parts: [{ text: '  ' }] } }] } }, geminiOk]);
  await assert.rejects(
    askPinned({ provider: 'gemini', model: 'gemini-3.5-flash', prompt: 'p', geminiKey: 'k', fetchImpl }),
    (e) => e instanceof Busy && /empty/i.test(e.message),
  );
  assert.equal(calls.length, 1);
});

test('a refused key says so, and is not retried on another model', async () => {
  const { calls, fetchImpl } = stub([{ status: 401 }, groqOk]);
  await assert.rejects(
    askPinned({ provider: 'groq', model: 'openai/gpt-oss-120b', prompt: 'p', groqKey: 'k', fetchImpl }),
    (e) => e instanceof KeyRejected && /key/i.test(e.message),
  );
  assert.equal(calls.length, 1);
});

test('a model the key does not have is named, and nothing else is asked', async () => {
  const { calls, fetchImpl } = stub([{ status: 404 }, geminiOk]);
  await assert.rejects(
    askPinned({ provider: 'gemini', model: 'gemini-9-flash', prompt: 'p', geminiKey: 'k', fetchImpl }),
    (e) => !(e instanceof Busy) && /gemini-9-flash/.test(e.message),
  );
  assert.equal(calls.length, 1);
});

test('the words a person reads when the AI is busy are plain', () => {
  assert.equal(BUSY, 'The AI is busy. Try again later.');
});

// A 400 is not a refused key (owner, 19 Dec 2026). Google answers 400 for a
// malformed request, a stopped prompt and a bad key alike, so the body decides:
// only its own key words are a refused key, and anything else says what came back.
const gemini400 = (message) => ({ status: 400, body: { error: { code: 400, message, status: 'INVALID_ARGUMENT' } } });

test('a 400 that is about the key is a refused key', async () => {
  const { fetchImpl } = stub([gemini400('API key not valid. Please pass a valid API key.')]);
  await assert.rejects(
    askPinned({ provider: 'gemini', model: 'gemini-3.5-flash', prompt: 'p', geminiKey: 'k', fetchImpl }),
    (e) => e instanceof KeyRejected && /refused your key/i.test(e.message),
  );
});

test('any other 400 says what came back and is not called a refused key', async () => {
  const { fetchImpl } = stub([gemini400('The request was blocked by the safety filter.')]);
  await assert.rejects(
    askPinned({ provider: 'gemini', model: 'gemini-3.5-flash', prompt: 'p', geminiKey: 'k', fetchImpl }),
    (e) => !(e instanceof KeyRejected)
      && /400/.test(e.message)
      && /safety filter/.test(e.message),
  );
});

test('a 403 is a refused key', async () => {
  const { fetchImpl } = stub([{ status: 403, body: { error: { message: 'permission denied' } } }]);
  await assert.rejects(
    askPinned({ provider: 'gemini', model: 'gemini-3.5-flash', prompt: 'p', geminiKey: 'k', fetchImpl }),
    (e) => e instanceof KeyRejected,
  );
});

test('a Groq 400 says what came back instead of blaming the model list', async () => {
  const { fetchImpl } = stub([{ status: 400, body: { error: { message: 'messages: role must be user or assistant' } } }]);
  await assert.rejects(
    askPinned({ provider: 'groq', model: 'openai/gpt-oss-120b', prompt: 'p', groqKey: 'k', fetchImpl }),
    (e) => /400/.test(e.message) && /role must be user/.test(e.message) && !/not available on this key/.test(e.message),
  );
});
