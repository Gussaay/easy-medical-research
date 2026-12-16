import test from 'node:test';
import assert from 'node:assert/strict';
import { retrieve } from '../../agent-functions/core/agent.js';

test('the caller can keep passages out before anything else sees them', async () => {
  const passages = [
    { id: 'a', paperId: 'p1', text: 'Amoxicillin for pneumonia in children', similarity: 0.9 },
    { id: 'b', paperId: 'reg', text: 'Programme summary on pneumonia in children', similarity: 0.95 },
  ];
  const deps = { papers: { p1: { title: 'Trial' }, reg: { title: 'Register', register: true } }, vectorSearch: async () => passages, getPassages: async () => new Map() };
  const all = await retrieve('amoxicillin pneumonia children', deps, { rerank: false });
  assert.ok(all.passages.some((p) => p.id === 'b'));
  const kept = await retrieve('amoxicillin pneumonia children', { ...deps, keepOnly: (c) => c.filter((p) => !deps.papers[p.paperId].register) }, { rerank: false });
  assert.deepEqual(kept.passages.map((p) => p.id), ['a']);
});
