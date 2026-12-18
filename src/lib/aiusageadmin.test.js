import test from 'node:test';
import assert from 'node:assert/strict';
import { RETENTION_DAYS, alertFor, answeredByOf, averageMs, causeOf, compareToBaseline, dayOf, expiredDays, foldBatch, foldEntry, keyIdOf, modelShare } from '../../functions/aiUsage.js';

test('a call is counted against its day, its key, its model and its task', () => {
  const f = foldEntry({ at: '2026-12-19T00:30:00+02:00', provider: 'gemini', model: 'gemini-3.5-flash', task: 'review', ms: 1200, ok: true, accepted: true });
  assert.equal(f.day, '2026-12-19', 'the day is Cairo time');
  assert.equal(f.keyId, 'shared:gemini');
  assert.equal(f.modelId, 'gemini-3.5-flash');
  assert.equal(f.taskId, 'review');
  assert.deepEqual(f.modelDoc, { calls: 1, ok: 1, ms: 1200, accepted: 1, rejected: 0 });
  assert.deepEqual(f.dayDoc, { calls: 1, ms: 1200, ok: 1, failed: 0, shared: 1, personal: 0 });
});

test('a personal key and the shared pool are kept apart, and a wall is named', () => {
  const own = foldEntry({ at: '2026-12-19T10:00:00Z', provider: 'groq', key: 'personal', ms: 500, ok: false, wall: 'rate' });
  assert.equal(own.keyId, 'personal:groq');
  assert.equal(own.keyDoc.rateLimited, 1);
  assert.equal(own.dayDoc.personal, 1);
  assert.equal(own.dayDoc.shared, 0);
  const quota = foldEntry({ at: '2026-12-19T10:00:00Z', provider: 'shared', ok: false, wall: 'quota' });
  assert.equal(quota.keyDoc.quotaWall, 1);
  assert.equal(keyIdOf({ provider: 'gemini', ownKey: true }), 'personal:gemini');
});

test('a batch folds into one write per document, not one per call', () => {
  const entries = Array.from({ length: 50 }, (_, i) => ({
    at: '2026-12-19T12:00:00Z', provider: 'gemini', model: 'gemini-3.5-flash-lite', task: 'extract', ms: 100, ok: i % 10 !== 0, accepted: i % 2 === 0,
  }));
  const plan = foldBatch(entries);
  assert.equal(plan.count, 50);
  assert.equal(plan.days.length, 1);
  assert.equal(plan.models.length, 1);
  assert.equal(plan.tasks.length, 1);
  assert.equal(plan.days[0].patch.calls, 50);
  assert.equal(plan.days[0].patch.failed, 5);
  assert.equal(plan.models[0].patch.accepted, 25);
  assert.deepEqual(foldBatch([]).days, []);
});

test('retention drops old days and keeps the counters', () => {
  const ids = ['2026-11-01', '2026-12-01', '2026-12-18', 'aiUsageTotals', 'nonsense'];
  const gone = expiredDays(ids, { now: new Date('2026-12-19T12:00:00Z'), days: RETENTION_DAYS });
  assert.deepEqual(gone, ['2026-11-01'], 'only a dated day older than the window goes');
  assert.ok(RETENTION_DAYS >= 14);
});

test('the page reads an average latency, never a divide by zero', () => {
  assert.equal(averageMs({ calls: 4, ms: 1000 }), 250);
  assert.equal(averageMs({}), 0);
  assert.equal(dayOf('nonsense'), '');
});

test('the rules-versus-model split and the failure causes are first-class', () => {
  const rule = foldEntry({ at: '2026-12-19T10:00:00Z', answeredBy: 'rules', provider: 'rules', task: 'counts', ok: true });
  assert.equal(rule.taskDoc.rules, 1);
  assert.equal(rule.taskDoc.model, 0);
  const model = foldEntry({ at: '2026-12-19T10:00:00Z', provider: 'gemini', model: 'gemini-3.5-flash', task: 'review', ok: true, fellBack: true });
  assert.equal(model.taskDoc.model, 1);
  assert.equal(model.taskDoc.rules, 0);
  assert.equal(model.taskDoc.fellBack, 1, 'a rule tried and could not settle it');
  assert.equal(answeredByOf({ provider: 'rules' }), 'rules');
  assert.equal(answeredByOf({ provider: 'gemini' }), 'model');
  assert.equal(causeOf({ ok: false, wall: 'quota' }), 'refusal');
  assert.equal(causeOf({ ok: false, why: 'The AI took too long' }), 'timeout');
  assert.equal(causeOf({ ok: false, why: 'the answer could not be read' }), 'unintelligible');
  assert.equal(causeOf({ ok: false, why: 'retry this one' }), 'retry');
  assert.equal(causeOf({ ok: true }), '');
});

test('the batch carries calls per model per task', () => {
  const plan = foldBatch([
    { at: '2026-12-19T10:00:00Z', provider: 'gemini', model: 'gemini-3.5-flash-lite', task: 'extract', ms: 100 },
    { at: '2026-12-19T10:01:00Z', provider: 'gemini', model: 'gemini-3.5-flash-lite', task: 'extract', ms: 300 },
    { at: '2026-12-19T10:02:00Z', provider: 'gemini', model: 'gemini-3.5-flash', task: 'extract', ms: 500 },
  ]);
  assert.equal(plan.taskModels.length, 2);
  const lite = plan.taskModels.find((r) => r.id.startsWith('gemini-3.5-flash-lite'));
  assert.equal(lite.patch.calls, 2);
  assert.equal(lite.patch.ms, 400);
});

test('an alert fires on the model share or the failure rate, and never on too little data', () => {
  assert.equal(alertFor({ calls: 10, model: 10, failed: 0 }).alert, false, 'ten calls prove nothing');
  const share = alertFor({ calls: 100, model: 90, failed: 1 });
  assert.equal(share.alert, true);
  assert.equal(share.reasons[0].kind, 'model-share');
  const fails = alertFor({ calls: 100, model: 10, failed: 40 });
  assert.equal(fails.alert, true);
  assert.equal(fails.reasons[0].kind, 'failure-rate');
  assert.equal(alertFor({ calls: 100, model: 10, failed: 1 }).alert, false);
});

test('the baseline compares a release with the one before it', () => {
  const first = compareToBaseline({ calls: 100, model: 40, failed: 2, ms: 1000 }, null);
  assert.equal(first.first, true, 'the first release has nothing to compare with');
  const cmp = compareToBaseline({ calls: 120, model: 70, failed: 2, ms: 900 }, { calls: 100, model: 40, failed: 2, ms: 1000 });
  assert.deepEqual(cmp.rose, ['calls', 'model']);
  assert.deepEqual(cmp.fell, ['ms']);
  assert.equal(cmp.modelShare.rose, true, 'the share rising is what the page warns about');
  assert.equal(modelShare({ calls: 4, model: 1 }), 0.25);
  assert.equal(modelShare({}), 0);
});
