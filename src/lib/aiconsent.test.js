import test from 'node:test';
import assert from 'node:assert/strict';
import { OWN_KEY_TRIES, answerFreeAiAsk, askForFreeAi, askOwnKeyAgain, asksFirst, asksForTool, freeAllowed, onFreeAiAsk } from './aiconsent.js';

test('the free app AI never takes over from a person\'s own key unasked', () => {
  assert.equal(asksFirst({ provider: 'gemini' }, { provider: 'shared' }), true);
  assert.equal(asksFirst({ provider: 'groq' }, { provider: 'shared' }), true);
  assert.equal(asksFirst({ provider: 'gemini' }, { provider: 'shared' }, true), false, 'they said yes');
  assert.equal(asksFirst({ provider: 'gemini' }, { provider: 'groq' }), false, 'both keys are theirs');
  assert.equal(asksFirst({ provider: 'gemini' }, null), false);
});

test('their own key is asked again before anything else, but not for hours', () => {
  const now = 1000;
  assert.equal(askOwnKeyAgain({ provider: 'gemini' }, 1, {}, now), true);
  assert.equal(askOwnKeyAgain({ provider: 'gemini' }, OWN_KEY_TRIES, {}, now), false);
  assert.equal(askOwnKeyAgain({ provider: 'gemini' }, 1, { retryAt: now + 3600000 }, now), false);
  assert.equal(askOwnKeyAgain({ provider: 'gemini' }, 1, { code: 'exhausted' }, now), false);
  assert.equal(askOwnKeyAgain({ provider: 'shared' }, 1, {}, now), false);
});

test('every other tool asks once for a project, shares one question, and a no stands', async () => {
  assert.equal(asksForTool({ own: true }), true); assert.equal(asksForTool({ paper: true }), true);
  assert.equal(asksForTool({}), false); assert.equal(asksForTool({ own: true, allowed: true }), false);
  assert.equal(await askForFreeAi({ projectId: 'x' }), 'no', 'no screen to ask on, so nothing is sent');
  const shown = []; const off = onFreeAiAsk((q) => shown.push(q));
  const both = Promise.all([askForFreeAi({ projectId: 'a', from: 'gemini' }), askForFreeAi({ projectId: 'a', from: 'gemini' })]);
  assert.equal(shown.length, 1); answerFreeAiAsk('yes');
  assert.deepEqual(await both, ['yes', 'yes']); assert.ok(freeAllowed('a')); assert.ok(!freeAllowed('b'));
  const no = askForFreeAi({ projectId: 'b', from: 'groq' }); answerFreeAiAsk('no'); assert.equal(await no, 'no');
  assert.equal(await askForFreeAi({ projectId: 'b', from: 'groq' }), 'no', 'asked and refused, so not asked again at once');
  off();
});
test('a failing key never hands a proposal to the free AI unasked', async () => {
  const { setStore } = await import('./store.js'); const { ask } = await import('./ai.js');
  setStore('account', { uid: 'u1', role: 'researcher', status: 'active' });
  setStore('settings', { aiProvider: '', geminiKey: 'AIza-x', groqKey: '' }); setStore('activeProject', 'c');
  const real = globalThis.fetch; const calls = [];
  globalThis.fetch = async (u) => { calls.push(String(u)); return { ok: false, status: 400, headers: { get: () => null }, json: async () => ({ error: { message: 'API key not valid' } }), text: async () => '' }; };
  try { await assert.rejects(ask('Polish this sentence of my paper.'), /Nothing was sent to it/); } finally { globalThis.fetch = real; }
  assert.ok(calls.length && calls.every((u) => /generativelanguage/.test(u)));
});
