import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { searchPassages } from '../../agent-functions/core/librarypass.js';
import { lru } from '../../agent-functions/core/lru.js';
import { tracer, searchCounts, latencyBucket } from '../../agent-functions/core/trace.js';
import { precisionAt, recallAt, reciprocalRank, ndcgAt, summarise } from '../../agent-functions/core/retrievalmetrics.js';
import { groupBySource } from './librarysearch.js';

const Q = 'zinc for acute diarrhoea in children';
const papers = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`P${i}`, { id: `P${i}`, title: `Study ${i}`, sourceClass: 'PRIMARY_STUDY' }]));
// the first ten are about something else, the last ten fit
const rows = Array.from({ length: 20 }, (_, i) => ({ id: `P${i}#1`, paperId: `P${i}`, section: 'Results', similarity: 0.8 - i * 0.005, text: i < 10 ? 'Asthma inhaler use in children.' : `Zinc shortened diarrhoea in children, trial ${i}.` }));
const deps = { papers, index: null, getPassages: async () => new Map(), vectorSearch: async () => rows };

test('a fitting passage in 9th place or lower is shown: the fit check runs before the cut', async () => {
  const before = await searchPassages(Q, deps, { floor: 0.6, filterFirst: false });
  assert.equal(before.shown.length, 0); // what the search did until 23 Dec 2026
  const now = await searchPassages(Q, deps, { floor: 0.6 });
  assert.deepEqual(now.shown.map((p) => p.paperId), ['P10', 'P11', 'P12', 'P13', 'P14', 'P15', 'P16', 'P17']);
  assert.equal(now.hidden.condition, 8);
});

test('the floor still holds, and register entries stay hidden', async () => {
  const none = await searchPassages(Q, deps, { floor: 0.9 });
  assert.equal(none.shown.length, 0);
  const reg = await searchPassages(Q, { ...deps, papers: { ...papers, P10: { ...papers.P10, register: true } } }, { floor: 0.6 });
  assert.ok(!reg.shown.some((p) => p.paperId === 'P10'));
});

test('a local scorer sets the order, and a broken one changes nothing', async () => {
  const best = await searchPassages(Q, { ...deps, scorer: async (_, ps) => ps.map((p) => Number(p.paperId.slice(1))) }, { floor: 0.6 });
  assert.equal(best.shown[0].paperId, 'P19');
  for (const scorer of [async () => { throw new Error('x'); }, async () => [1], async (_, ps) => ps.map(() => NaN)]) {
    const r = await searchPassages(Q, { ...deps, scorer }, { floor: 0.6 });
    assert.equal(r.shown[0].paperId, 'P10');
    assert.equal(r.found.debug.reranked, false);
  }
});

test('the app follows the floor the server used, and 0.74 only when none is named', () => {
  const found = { bestSim: 0.65, passages: [{ id: 'a', paperId: 'A', text: 'x', similarity: 0.65 }, { id: 'b', paperId: 'B', text: 'y', similarity: 0.57 }], papers: { A: { title: 'A' }, B: { title: 'B' } } };
  assert.deepEqual(groupBySource({ ...found, floor: 0.6 }).sources.map((s) => s.paperId), ['A']);
  assert.deepEqual(groupBySource({ ...found, floor: 0.55 }).sources.map((s) => s.paperId), ['A', 'B']);
  assert.equal(groupBySource(found).noEvidence, true);
  // the server rounds to three places after its own check
  assert.equal(groupBySource({ ...found, floor: 0.6501 }).sources.length, 1);
});

test('lru: newest kept, oldest dropped, stale entries refused', () => {
  let t = 0;
  const c = lru({ max: 2, ttlMs: 100, now: () => t });
  c.set('a', 1); c.set('b', 2); c.get('a'); c.set('c', 3);
  assert.equal(c.get('b'), undefined);
  assert.equal(c.get('a'), 1);
  t = 100;
  assert.equal(c.get('a'), undefined);
  assert.equal(c.size, 1);
});

test('a trace is numbers only', async () => {
  let t = 0;
  const tr = tracer(() => t);
  await tr.step('embed', async () => { t += 200; });
  await assert.rejects(tr.step('retrieve', async () => { t += 900; throw new Error('x'); }));
  const c = searchCounts(tr, { shown: 3, cold: true });
  assert.deepEqual(c, { timed: 1, msTotal: 1100, lat3s: 1, shownPassages: 3, ms_embed: 200, ms_retrieve: 900, coldStarts: 1 });
  assert.equal(latencyBucket(25000), 'latSlow');
  assert.ok(Object.values(searchCounts(tr, { cached: true })).every(Number.isFinite));
});

test('retrieval scores', () => {
  const rel = { a: 2, b: 1, c: 0, d: 2 };
  const got = ['c', 'a', 'b'];
  assert.equal(precisionAt(got, rel, 3), 2 / 3);
  assert.equal(recallAt(got, rel, 8), 2 / 3);
  assert.equal(reciprocalRank(got, rel), 0.5);
  assert.equal(ndcgAt(['a', 'd', 'b'], rel, 3), 1);
  assert.ok(ndcgAt(got, rel, 3) < 0.7);
  const s = summarise([{ got, rel }, { got: [], rel }, { got: ['z'], rel: { z: 0 } }]);
  assert.equal(s.questions, 3); assert.equal(s.answerable, 2); assert.equal(s.answered, 1);
});

test('the deployed search uses the shared path and never writes a question to the counts', () => {
  const fn = readFileSync(new URL('../../agent-functions/index.js', import.meta.url), 'utf8');
  assert.match(fn, /searchPassages\(question,/);
  assert.doesNotMatch(fn, /lastSearch/);
});
