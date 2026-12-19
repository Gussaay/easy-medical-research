// A model name is not portable between providers (Malaz test, 19 Dec 2026).
//
// The page repeated ten times: POST .../models/openai%2Fgpt-oss-120b:generateContent
// with his Gemini key, and Google answered 400 "unexpected model name format". A Groq
// model name was reaching Google because the plan carried a provider and a model that
// had drifted apart, and because the review handed the model that read the earlier
// parts to whatever provider it was pinned to now.
import test from 'node:test';
import assert from 'node:assert/strict';
import { askPinnedOnce, geminiModelsFor, modelBelongs, modelForProvider } from './ai.js';
import { askPinned } from './pinned.js';

const ok = { status: 200, ok: true, headers: { get: () => null }, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"summary":"ok"}' }] } }] }) };

test('a model belongs to one provider and not the other', () => {
  assert.equal(modelBelongs('gemini', 'gemini-3.5-flash'), true);
  assert.equal(modelBelongs('gemini', 'openai/gpt-oss-120b'), false, 'a Groq name is not a Gemini model');
  assert.equal(modelBelongs('groq', 'openai/gpt-oss-120b'), true);
  assert.equal(modelBelongs('groq', 'gemini-3.5-flash'), false);
  assert.equal(modelForProvider('gemini', 'openai/gpt-oss-120b'), 'gemini-3.5-flash', 're-pinned to the provider');
});

test('a Gemini plan carrying a Groq model asks Google with a Gemini model, never the Groq name', async () => {
  const calls = [];
  const fetchImpl = async (url) => { calls.push(String(url)); return ok; };
  const out = await askPinned({ provider: 'gemini', model: 'openai/gpt-oss-120b', prompt: 'p', geminiKey: 'k', fetchImpl });
  assert.equal(calls.length, 1);
  assert.doesNotMatch(calls[0], /gpt-oss/, 'the Groq name never reaches Google');
  assert.match(calls[0], /models\/gemini-3\.5-flash:generateContent/);
  assert.equal(out.model, 'gemini-3.5-flash');
});

test('the pinned path re-pins the plan before it asks', async () => {
  const { setStore } = await import('./store.js');
  setStore('account', { uid: 'u1', role: 'researcher', status: 'active' });
  setStore('settings', { aiProvider: '', geminiKey: 'AIza-key', groqKey: '' });
  const seen = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => { seen.push(String(url)); return ok; };
  try {
    const out = await askPinnedOnce('p', { provider: 'gemini', model: 'openai/gpt-oss-120b', temperature: 0, seed: 1 });
    assert.doesNotMatch(seen[0], /gpt-oss/, 'the Groq name never reaches Google');
    assert.match(seen[0], /models\/gemini-3\.5-flash:generateContent/);
    assert.equal(out.provider, 'gemini');
  } finally {
    globalThis.fetch = realFetch;
    setStore('settings', {});
    setStore('account', null);
  }
});

test('a model list from another provider is dropped, not sent', async () => {
  const calls = [];
  const fetchImpl = async (url) => { calls.push(String(url)); return ok; };
  await askPinned({ provider: 'gemini', model: 'gemini-3.5-flash', prompt: 'p', geminiKey: 'k', fetchImpl });
  assert.match(calls[0], /gemini-3\.5-flash/);
  // geminiModelsFor ignores a foreign model in the plan
  assert.equal(geminiModelsFor({ model: 'openai/gpt-oss-120b' })[0], 'gemini-3.5-flash');
});

test('the runner only constrains the model on the provider that read the rest', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const runner = fs.readFileSync(path.join(import.meta.dirname, 'reviewrunner.js'), 'utf8');
  assert.match(runner, /const sameProvider = fixedModel && fixedModel\.provider === plan\.provider;/, 'the model is only a constraint on its own provider');
  assert.match(runner, /readBy: \{ provider: next\.provider, model: next\.model \},/, 'a re-pin moves the model with the provider');
});
