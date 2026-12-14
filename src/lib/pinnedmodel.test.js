// Pinned model (owner, 2026-12-14): one model name, no moving alias, no silent
// switch to another model when the first is busy, and every reply says which
// model and version answered.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gemini, groq, ask, Busy, PINNED, GEMINI_MODEL } from '../../agent-functions/core/llm.js';

const realFetch = globalThis.fetch;
function stub(replies) {
  const urls = [];
  globalThis.fetch = async (url, init) => {
    urls.push({ url, body: JSON.parse(init.body) });
    const r = replies.shift();
    return { status: r.status, ok: r.status < 300, json: async () => r.body };
  };
  return urls;
}

test('the pinned Gemini name is a fixed stable name, not a -latest alias', () => {
  assert.equal(GEMINI_MODEL, 'gemini-3.5-flash-lite');
  assert.equal(PINNED.temperature, 0);
  for (const name of Object.values(PINNED)) assert.ok(!String(name).includes('latest'));
});

test('a busy Gemini throws Busy and never tries a second model', async () => {
  const urls = stub([{ status: 429, body: {} }, { status: 200, body: { candidates: [{ content: { parts: [{ text: '{}' }] } }] } }]);
  try {
    await assert.rejects(gemini('k', 'p'), Busy);
    assert.equal(urls.length, 1);
    assert.ok(urls[0].url.includes(`/models/${GEMINI_MODEL}:generateContent`));
  } finally { globalThis.fetch = realFetch; }
});

test('a Gemini reply carries the pinned model, the version that answered and temperature 0', async () => {
  const urls = stub([{ status: 200, body: { modelVersion: 'gemini-3.5-flash-lite', candidates: [{ content: { parts: [{ text: '{"a":1}' }] } }] } }]);
  try {
    const r = await gemini('k', 'p');
    assert.equal(r.model, GEMINI_MODEL);
    assert.equal(r.version, 'gemini-3.5-flash-lite');
    assert.equal(r.temperature, 0);
    assert.equal(urls[0].body.generationConfig.temperature, 0);
    assert.equal(urls[0].body.generationConfig.seed, 20261214);
    assert.equal(r.seed, 20261214);
  } finally { globalThis.fetch = realFetch; }
});

test('a busy Groq also throws Busy after one model', async () => {
  const urls = stub([{ status: 429, body: {} }]);
  try {
    await assert.rejects(groq('k', 'p'), Busy);
    assert.equal(urls.length, 1);
  } finally { globalThis.fetch = realFetch; }
});

test('with only Gemini keys in the order, a busy model waits and asks the same model again', async () => {
  const ok = { status: 200, body: { modelVersion: 'gemini-3.5-flash-lite', candidates: [{ content: { parts: [{ text: '{}' }] } }] } };
  const urls = stub([{ status: 429, body: {} }, ok]);
  try {
    const r = await ask([[gemini, 'paid']], 'p');
    assert.equal(r.model, GEMINI_MODEL);
    assert.equal(urls.length, 2);
    assert.ok(urls.every((u) => u.url.includes(`/models/${GEMINI_MODEL}:`)));
  } finally { globalThis.fetch = realFetch; }
});
