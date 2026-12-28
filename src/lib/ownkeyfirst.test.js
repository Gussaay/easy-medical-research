// His key first, the app's free AI as the fallback (owner, 19 Dec 2026).
//
// The default order put the app's free AI first. His own key sat behind it, so a
// spent app allowance stopped a review he could have finished himself, and the
// handover only appeared after the run had already failed and his key had been
// read as refused. These tests hold the order: a stored key is asked first, the
// app AI is what takes over when it cannot answer, and an order he saved himself
// is never reordered behind his back.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { usableOrder } from './aiorder.js';

const source = (name) => fs.readFileSync(path.join(import.meta.dirname, name), 'utf8');
const signedIn = { signedIn: true, geminiKey: '', groqKey: '', owner: false, manager: false, sharedOff: false };

test('a stored Gemini key is asked before the app\'s free AI', () => {
  assert.deepEqual(usableOrder('', { ...signedIn, geminiKey: 'AIza' }), ['gemini', 'shared']);
  assert.deepEqual(usableOrder(undefined, { ...signedIn, groqKey: 'gsk_x' }), ['groq', 'shared']);
  assert.deepEqual(usableOrder('auto', { ...signedIn, geminiKey: 'AIza', groqKey: 'gsk_x' }), ['gemini', 'groq', 'shared']);
});

test('with no key of his own the app\'s AI is still first, so nothing changes for people without keys', () => {
  assert.deepEqual(usableOrder('', signedIn), ['shared']);
  assert.deepEqual(usableOrder(undefined, { ...signedIn, signedIn: false }), []);
});

test('an order he saved himself is left exactly as he set it', () => {
  assert.deepEqual(usableOrder('shared,gemini', { ...signedIn, geminiKey: 'AIza' }), ['shared', 'gemini']);
  assert.deepEqual(usableOrder('groq,shared', { ...signedIn, groqKey: 'gsk_x' }), ['groq', 'shared']);
});

test('the review is pinned to his key, and the app\'s AI is what takes over from it', () => {
  const ai = source('ai.js');
  // pinnedPlan takes the first of providerOrder, so the first ask is his key.
  assert.match(ai, /export function pinnedPlan\(settings = settingsNow\(\)\) \{\n  const provider = providerOrder\(settings\)\[0\] \|\| 'none';/,
    'the pin comes from the order, which now starts with his key');
  assert.match(ai, /export function nextPlan\(plan, settings = settingsNow\(\)\) \{\n  const order = providerOrder\(settings\)/, 'the handover walks the same order');
});

test('the runner pins the whole review before it asks anything', () => {
  const runner = source('reviewrunner.js');
  assert.match(runner, /const plan = pinnedPlan\(\);\n  write\(projectId, \(r\) => \(r \? \{ \.\.\.r, plan \} : r\), where\);/, 'the plan is saved with the review');
  assert.match(runner, /const answer = await askPinnedOnce\(/, 'and every part asks that one plan');
});

// The acceptance case he is actually in: the app's free tier is spent, his own key
// is in Settings, and a review has to finish without him touching anything. The
// runner asks askPinnedOnce with the plan it pinned, so that is where the claim is
// held: the exhausted free tier is never in the path at all.
test('with the free tier spent and his key stored, the review asks his key and never the app\'s AI', async () => {
  const { setStore } = await import('./store.js');
  const { askPinnedOnce, pinnedPlan, providerOrder } = await import('./ai.js');
  setStore('account', { uid: 'u1', role: 'researcher', status: 'active' });
  setStore('settings', { aiProvider: '', geminiKey: 'AIza-his-key', groqKey: '' });
  assert.deepEqual(providerOrder(), ['gemini', 'shared'], 'his key is first, the app AI is the fallback');

  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push(String(url));
    if (!String(url).startsWith('https://generativelanguage.googleapis.com/')) {
      // The app's own AI is spent: reaching it here is the failure this fixes.
      throw new Error(`the app's free AI should not have been asked: ${url}`);
    }
    return {
      status: 200,
      ok: true,
      headers: { get: () => null },
      json: async () => ({ candidates: [{ content: { parts: [{ text: '{"summary":"one part read","items":[]}' }] } }] }),
    };
  };
  try {
    const plan = pinnedPlan();
    assert.equal(plan.provider, 'gemini', 'the review is pinned to his key');
    const { allowFree } = await import('./aiconsent.js');
    allowFree('test-project:own');
    const out = await askPinnedOnce('read this part', plan, { run: 'acceptance:1', consentScope: 'test-project' });
    assert.equal(out.provider, 'gemini', 'his key answered');
    assert.equal(calls.length, 1, 'one call, to one place');
    assert.match(calls[0], /key=AIza-his-key/, 'and it carried his key');
  } finally {
    globalThis.fetch = realFetch;
    setStore('settings', {});
    setStore('account', null);
  }
});
