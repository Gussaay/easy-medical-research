import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  assistantContext, assistantCounts, countLine, referenceCountAnswer, referenceCountClaims, repairCounts,
} from './assistant.js';

// The tester's project: 69 references, 12 of them needing a look, 67 with a
// readable year, 11 of those from the last five years. The assistant said "15
// references (numbers 3, 16, 23, ...)" and "only 11 of 67 references" when the
// project has 69.
const numbers = [3, 16, 23, 27, 29, 32, 34, 37, 39, 40, 41, 48];
const refs = Array.from({ length: 69 }, (_, i) => ({ number: i + 1, raw: `Reference ${i + 1}.` }));
const checks = refs.map((r, i) => ({ state: numbers.includes(r.number) ? 'mismatch' : i < 60 ? 'verified' : 'could-not-check' }));
const project = {
  id: 'p1', name: 'Growth faltering', pathway: 'publish',
  manuscript: {
    name: 'thesis.docx',
    analysis: {
      kind: 'manuscript', words: 9206, references: refs,
      referenceStats: { total: 69, dated: 67, recent: 11, withDoi: 40 },
      facts: { title: 'Growth faltering', keywords: [] }, sections: [], gaps: [],
    },
    checks,
  },
};
const counts = assistantCounts(project);

test('the counts are the counts the panels show', () => {
  assert.equal(counts.references, 69);
  assert.equal(counts.needLook, 12);
  assert.deepEqual(counts.needLookNumbers, numbers);
  assert.equal(counts.dated, 67);
  assert.equal(counts.recent, 11);
});

test('the context gives the model every number and says not to count', () => {
  const ctx = assistantContext({ project, path: { title: 'Publish' }, question: 'How do I fix the references that need a look?' });
  assert.match(ctx, /References in the list: 69/);
  assert.match(ctx, /Need a look: 12; their numbers in the list are 3, 16, 23, 27, 29, 32, 34, 37, 39, 40, 41, 48/);
  assert.match(ctx, /never count or estimate yourself/i);
  assert.ok(!/\(numbers [^)]*\)/.test(ctx));
});

test('a question about the references that need a look is answered from the counts', () => {
  const answer = referenceCountAnswer('How do I fix the references that need a look?', counts);
  assert.match(answer, /12 of 69 references need a look/);
  assert.match(answer, /3, 16, 23/);
  assert.match(answer, /Of the 67 references with a readable year, 11 are from the last five years/);
  assert.match(answer, /References panel/);
  assert.equal(referenceCountAnswer('What should I do next?', counts), null);
});

test('an answer that miscounts is replaced by one built from the counts', () => {
  const bad = 'Look at the 15 references that need a look (numbers 3, 16, 23, 27, 29, 32, 34, 37, 39, 40, 41, and 48), and only 11 of 67 references are from the last five years.';
  const claims = referenceCountClaims(bad);
  assert.ok(claims.some((c) => c.first === 15 && c.kind === 'needLook'));
  const out = repairCounts(bad, counts);
  assert.equal(out.repaired, true);
  assert.match(out.text, /12 of 69 references need a look/);
  assert.ok(!/15 references/.test(out.text));
  assert.match(out.text, /References panel/);
});

test('a correct answer is left alone', () => {
  const good = 'Of the 69 references, 12 need a look; 11 of the 67 with a readable year are from the last five years.';
  const out = repairCounts(good, counts);
  assert.equal(out.repaired, false);
  assert.equal(out.text, good);
});

test('the count line is the same one the panel shows', () => {
  assert.match(countLine(counts), /^The app's own count: 12 of 69 references need a look\./);
  assert.match(countLine(counts, { arabic: true }), /12 من 69/);
});
