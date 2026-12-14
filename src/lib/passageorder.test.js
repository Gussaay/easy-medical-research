// The model may choose the kept passages but not their order (owner, 2026-12-14).
import test from 'node:test';
import assert from 'node:assert/strict';
import { retrieve, chosenFirst } from '../../agent-functions/core/agent.js';

test('chosenFirst: the same choice in another order gives the same list', () => {
  const list = ['a', 'b', 'c', 'd', 'e'];
  assert.deepEqual(chosenFirst(list, [3, 0, 2]), ['a', 'c', 'd', 'b', 'e']);
  assert.deepEqual(chosenFirst(list, [2, 3, 0]), ['a', 'c', 'd', 'b', 'e']);
});

test('retrieve: two rerank replies with the same passages in another order give the same passage order', async () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({ id: `p${String(i).padStart(2, '0')}`, paperId: `x${i}`, section: 'results', text: `Pneumonia amoxicillin finding number ${i} in children under five.`, similarity: 0.9 - i * 0.01 }));
  const run = async (order) => {
    const deps = {
      index: null,
      papers: Object.fromEntries(rows.map((r) => [r.paperId, { id: r.paperId, pubTypes: ['Randomized Controlled Trial'] }])),
      getPassages: async () => [],
      vectorSearch: async () => rows,
      llm: async () => ({ text: JSON.stringify({ order, entity: 'amoxicillin', claim_type: 'EFFECT_SIZE' }), provider: 'gemini', model: 'm' }),
    };
    return (await retrieve('amoxicillin for pneumonia in children', deps, { keep: 4 })).passages.map((p) => p.id);
  };
  const first = await run(['C5', 'C2', 'C9', 'C1']);
  const second = await run(['C9', 'C1', 'C5', 'C2']);
  assert.deepEqual(first, second);
  assert.equal(new Set(first).size, 4);
});
