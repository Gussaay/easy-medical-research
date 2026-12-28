import test from 'node:test';
import assert from 'node:assert/strict';
import { newAiRunScope } from './aiRunScope.js';
import { askJson, clearStop, pauseItem, finishAiRun } from './readingrunner.js';
import { onFreeAiAsk, answerFreeAiAsk } from './aiconsent.js';
import { setStore } from './store.js';

const account = uid => setStore('account', { uid, role: 'researcher', status: 'active' });
test('background run scope is stable but cannot survive pause or account change', () => {
  account('first'); const a = newAiRunScope();
  assert.equal(a.options().consentScope, a.options().consentScope);
  a.abort(); assert.throws(() => a.options(), /stopped/);
  const b = newAiRunScope(); account('second'); assert.throws(() => b.options(), /stopped/);
});

test('actual background reader asks once per run, and pause denies transfer before consent', async () => {
  account('background');
  setStore('settings', { aiProvider: 'gemini', geminiKey: 'synthetic-key' });
  const real = globalThis.fetch; let calls = 0, questions = 0;
  globalThis.fetch = async () => {
    calls++;
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }] }) };
  };
  let off = onFreeAiAsk(q => { if (q) { questions++; answerFreeAiAsk('yes'); } });
  try {
    clearStop('demo');
    await askJson('demo', () => 'Synthetic research question one.', 'first');
    await askJson('demo', () => 'Synthetic research question two.', 'second');
    assert.equal(questions, 1); assert.equal(calls, 2);
    finishAiRun('demo'); off();
    off = onFreeAiAsk(q => { if (q) questions++; });
    clearStop('pause-demo');
    const p = askJson('pause-demo', () => 'Synthetic third prompt.', 'third');
    pauseItem('pause-demo');
    await assert.rejects(p, /stopped/);
    assert.equal(calls, 2);
    finishAiRun('pause-demo');
  } finally { off(); globalThis.fetch = real; }
});
