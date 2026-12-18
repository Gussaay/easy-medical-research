import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAPABILITIES, CAPABILITY_BUDGET, MODEL_LADDER, candidatesFor, firstModel, inferCapability,
  modelOrder, overBudget,
} from './aiRouter.js';
import { MIN_SAMPLES, rankFromLog, rankingFor, scoreOf } from './aiRanking.js';
import { MAX_ENTRIES, addEntry, cap, summarize } from './aiCallLog.js';

test('a prompt is read for what it needs', () => {
  assert.equal(inferCapability('Reply with valid JSON only. Extract the exact quotes from this abstract.'), 'extract');
  assert.equal(inferCapability('Classify each claim as supported or not.'), 'classify');
  assert.equal(inferCapability('Shorten this abstract to at most 250 words.'), 'summarize');
  assert.equal(inferCapability('Explain why these two papers disagree.'), 'reason');
  assert.equal(inferCapability('Write the introduction of this medical paper.'), 'write');
  assert.ok(CAPABILITIES.includes(inferCapability('anything at all')));
});

test('the cheapest adequate model comes first, and the big one is kept for real work', () => {
  const extract = modelOrder({ provider: 'gemini', capability: 'extract' }).models;
  assert.equal(extract[0], 'gemini-3.5-flash-lite', 'a JSON extraction does not go to the big model');
  const write = modelOrder({ provider: 'gemini', capability: 'write' }).models;
  assert.ok(!write.includes('gemini-3.5-flash-lite'), 'the small model is not offered for writing');
  const reason = candidatesFor('reason').map((m) => m.model);
  assert.ok(reason.includes('gemini-flash-latest'));
  // the ladder is ordered by cost, cheapest first
  const tiers = MODEL_LADDER.map((m) => m.tier);
  assert.deepEqual([...tiers].sort((a, b) => a - b), tiers);
});

test('the router says whether its order is assumed or measured', () => {
  assert.equal(modelOrder({ provider: 'gemini', capability: 'extract' }).source, 'assumed');
  const ranked = rankFromLog(
    Array.from({ length: MIN_SAMPLES * 3 }, (_, i) => ({ capability: 'extract', model: 'gemini-3.5-flash', ok: true, accepted: true })),
    'extract',
  );
  assert.equal(ranked.enough, true);
  const measured = modelOrder({ provider: 'gemini', capability: 'extract', ranking: ranked });
  assert.equal(measured.source, 'measured');
  assert.equal(measured.models[0], 'gemini-3.5-flash', 'the model with the accepted record goes first');
});

test('a ranking with too few samples is not used', () => {
  const few = Array.from({ length: 5 }, () => ({ capability: 'extract', model: 'gemini-3.5-flash', ok: true, accepted: true }));
  assert.equal(rankFromLog(few, 'extract').enough, false);
  assert.equal(rankingFor(few, 'extract'), null);
  assert.equal(modelOrder({ provider: 'gemini', capability: 'extract', ranking: rankingFor(few, 'extract') }).source, 'assumed');
});

test('a model is scored on answering and on being accepted', () => {
  assert.equal(scoreOf({ tries: 10, ok: 10, accepted: 10, rejected: 0 }), 1);
  assert.equal(scoreOf({ tries: 10, ok: 5, accepted: 5, rejected: 5 }), 0.25);
  assert.equal(scoreOf({ tries: 0 }), 0);
  // unjudged results count half, so a never-checked model cannot outrank a proven one
  assert.equal(scoreOf({ tries: 10, ok: 10 }), 0.5);
});

test('a prompt over its capability budget is known to be over', () => {
  assert.equal(overBudget('classify', CAPABILITY_BUDGET.classify.chars + 1), true);
  assert.equal(overBudget('classify', 100), false);
});

test('the call log keeps the last hundred entries and counts them by capability', () => {
  let log = [];
  for (let i = 0; i < MAX_ENTRIES + 25; i += 1) {
    log = addEntry(log, { capability: i % 2 ? 'extract' : 'write', model: 'm', ok: i % 10 !== 0, chars: 10, ms: 5, accepted: i % 4 === 0 });
  }
  assert.equal(log.length, MAX_ENTRIES, 'capped');
  assert.equal(log[log.length - 1].capability, 'write', 'newest last');
  assert.equal(cap(null).length, 0);
  const sum = summarize(log);
  assert.equal(sum.total, MAX_ENTRIES);
  assert.ok(sum.byCapability.extract.calls > 0 && sum.byCapability.write.calls > 0);
  assert.equal(sum.byModel.m.calls, MAX_ENTRIES);
});

test('the first model of a provider is what the call will ask first', () => {
  assert.equal(firstModel({ provider: 'gemini', capability: 'extract' }), 'gemini-3.5-flash-lite');
  assert.equal(firstModel({ provider: 'server', capability: 'write' }), '', 'the server picks its own models');
});
