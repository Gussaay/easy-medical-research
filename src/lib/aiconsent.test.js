import test from 'node:test';
import assert from 'node:assert/strict';
import { OWN_KEY_TRIES, askOwnKeyAgain, asksFirst } from './aiconsent.js';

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
