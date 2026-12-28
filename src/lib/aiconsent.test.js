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
  const off = onFreeAiAsk((q) => { if (q) answerFreeAiAsk(q.channel === 'own' ? 'yes' : 'no'); });
  try { await assert.rejects(ask('Polish this sentence of my paper.'), /Nothing was sent to it/); } finally { off(); globalThis.fetch = real; }
  assert.ok(calls.length && calls.every((u) => /generativelanguage/.test(u)));
});


test('generic and personal-key permission cannot be reused for another request, app pool, or account', async () => {
  const { setStore } = await import('./store.js');
  const { requestScope, requireAiConsent, assertNoPatientIdentifiers, allowFree } = await import('./aiconsent.js');
  setStore('account', { uid: 'first' });
  const scope = requestScope();
  allowFree(scope + ':own');
  await requireAiConsent(scope, { channel: 'own' });
  await assert.rejects(requireAiConsent(scope), /Nothing was sent/);
  await assert.rejects(requireAiConsent(requestScope(), { channel: 'own' }), /Nothing was sent/);
  setStore('account', { uid: 'second' });
  await assert.rejects(requireAiConsent(scope, { channel: 'own' }), /Nothing was sent/);
  assert.throws(() => assertNoPatientIdentifiers('Patient name: [example]\nMRN: synthetic-test-123'), /identifiable patient/);
  assert.doesNotThrow(() => assertNoPatientIdentifiers('The synthetic cohort comprises 40 participants.'));
});

test('explicit app, paid and personal routes fail before sending when consent is absent', async () => {
  const { setStore } = await import('./store.js');
  const { ask, askPinnedOnce } = await import('./ai.js');
  const { callWritingTask } = await import('./writingCall.js');
  setStore('account', { uid: 'third', role: 'researcher', status: 'active' });
  const real = globalThis.fetch; let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error('network not permitted in test'); };
  try {
    for (const provider of ['shared', 'paid', 'claude', 'gemini', 'groq']) {
      await assert.rejects(ask('Unpublished synthetic proposal.', { provider }), /Nothing was sent/);
      await assert.rejects(askPinnedOnce('Unpublished synthetic proposal.', { provider }), /Nothing was sent/);
    }
    await assert.rejects(callWritingTask('languageRepair', 'Unpublished synthetic proposal.'), /Nothing was sent/);
    await assert.rejects(ask('MRN: fake-id', { provider: 'shared' }), /identifiable patient/);
    assert.equal(calls, 0);
  } finally { globalThis.fetch = real; }
});


test('server text-route gate rejects missing attestation, patient identifiers and oversized inputs', async () => {
  const { aiInputIssue } = await import('../../functions/aiPrivacy.js');
  assert.equal(aiInputIssue({ prompt: 'synthetic' }, 100).code, 'failed-precondition');
  assert.equal(aiInputIssue({ prompt: 'synthetic', dataConsent: 'yes' }, 100).code, 'failed-precondition');
  assert.equal(aiInputIssue({ prompt: 'MRN: synthetic-fake-id', dataConsent: true }, 100).code, 'invalid-argument');
  assert.equal(aiInputIssue({ prompt: 'synthetic', dataConsent: true }, 2).message, 'too long');
  assert.equal(aiInputIssue({ prompt: 'synthetic', dataConsent: true }, 100), null);
});
