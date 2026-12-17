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

// Consistency suite (developer review, 17 Dec 2026): these run in CI before every deploy.
import { readingKey } from './steady.js';

const plan = { provider: 'groq', model: 'openai/gpt-oss-120b', temperature: 0, seed: AI_SEED };

test('model pin: a different AI, model or setting gives a different fingerprint', () => {
  const base = readingKey('chapter', { version: 3, plan });
  assert.equal(base, readingKey('chapter', { version: 3, plan: { ...plan } }));
  assert.notEqual(base, readingKey('chapter', { version: 3, plan: { ...plan, model: 'llama-3.3-70b-versatile' } }));
  assert.notEqual(base, readingKey('chapter', { version: 3, plan: { ...plan, provider: 'gemini' } }));
  assert.notEqual(base, readingKey('chapter', { version: 3, plan: { ...plan, temperature: 0.4 } }));
  assert.notEqual(base, readingKey('chapter', { version: 4, plan }), 'a new review version never serves old answers');
});

test('Read it again is a new round with its own fingerprint, and round 0 stays kept', async () => {
  const r0 = readingKey('same chapter', { version: 3, plan });
  const r1 = readingKey('same chapter', { version: 3, round: 1, plan });
  assert.notEqual(r0, r1);
  await keepAnswer(r0, 'first reading', '{}');
  await keepAnswer(r1, 'second reading', '{}');
  assert.equal((await keptAnswer(r0)).text, 'first reading');
  assert.equal((await keptAnswer(r1)).text, 'second reading');
});

test('cache hit: the same text read twice gives the same answer without asking again', async () => {
  let asked = 0;
  const readTwice = async (text) => {
    const key = readingKey(text, { version: 3, plan });
    const kept = await keptAnswer(key);
    if (kept) return kept.text;
    asked += 1;
    const answer = `answer ${asked}`;
    await keepAnswer(key, answer, '{}');
    return answer;
  };
  const a = await readTwice('Results chapter, version A');
  const b = await readTwice('Results chapter, version A');
  assert.equal(a, b);
  assert.equal(asked, 1);
});
