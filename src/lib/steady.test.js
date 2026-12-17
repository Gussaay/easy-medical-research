import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AI_SEED, AI_TEMPERATURE, answerKey, fingerprint, keepAnswer, keptAnswer } from './steady.js';

test('the same text always gives the same fingerprint, a changed text another', () => {
  const chapter = 'Failure to thrive was found in 45 of 70 infants (64.3%).';
  assert.equal(fingerprint(chapter), fingerprint(`${chapter}`));
  assert.notEqual(fingerprint(chapter), fingerprint(chapter.replace('45', '46')));
  assert.notEqual(fingerprint('ab'), fingerprint('ba'));
});

test('the key names the kind of work, so a review and a chat on the same text do not mix', () => {
  assert.notEqual(answerKey('x', 'review2'), answerKey('x', 'ai'));
  assert.equal(answerKey('x', 'review2'), answerKey('x', 'review2'));
});

test('every AI call is pinned: temperature 0 and one seed', () => {
  assert.equal(AI_TEMPERATURE, 0);
  assert.equal(Number.isInteger(AI_SEED), true);
});

test('a kept answer comes back for the same question (in memory when there is no database)', async () => {
  const key = answerKey('the same chapter text', 'review2');
  await keepAnswer(key, '{"summary":"s","items":[]}', 'gemini');
  const hit = await keptAnswer(key);
  assert.equal(hit.text, '{"summary":"s","items":[]}');
  assert.equal(hit.by, 'gemini');
  assert.equal(await keptAnswer(answerKey('another text', 'review2')), null);
});
