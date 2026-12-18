import test from 'node:test';
import assert from 'node:assert/strict';
import { byTask, failures, byModel, alerts, analyse } from './aiusage.js';

const rows = (n, extra = {}) => Array.from({ length: n }, (_, i) => ({
  at: 1000 + i, task: 'summarizePaper', answeredBy: 'model', provider: 'groq', model: 'openai/gpt-oss-120b', ms: 900, ...extra,
}));

test('rules and fallbacks are counted side by side per task', () => {
  const list = [
    { task: 'wordCount', answeredBy: 'rules' },
    { task: 'wordCount', answeredBy: 'rules' },
    { task: 'checklistReview', answeredBy: 'model', fellBack: true, ms: 400 },
  ];
  const t = byTask(list);
  const words = t.find((x) => x.task === 'wordCount');
  const check = t.find((x) => x.task === 'checklistReview');
  assert.equal(words.rules, 2);
  assert.equal(check.fellBack, 1);
  assert.equal(check.medianMs, 400);
});

test('failures group by reason, not one row each', () => {
  const list = [
    { task: 'a', answeredBy: 'model', outcome: 'refused', reason: 'quota', at: 5 },
    { task: 'b', answeredBy: 'model', outcome: 'refused', reason: 'quota', at: 9 },
    { task: 'c', answeredBy: 'model', outcome: 'timeout', at: 7 },
    { task: 'd', answeredBy: 'model', outcome: 'ok' },
  ];
  const f = failures(list);
  assert.equal(f[0].count, 2);
  assert.equal(f[0].reason, 'refused: quota');
  assert.equal(f[0].lastAt, 9);
  assert.equal(f.length, 2);
});

test('models are shown per task with their share', () => {
  const m = byModel([...rows(3), { task: 'x', answeredBy: 'model', provider: 'gemini', model: 'gemini-2.5-pro' }]);
  assert.equal(m[0].calls, 3);
  assert.equal(m[0].share, 75);
  assert.equal(m[0].tasks.summarizePaper, 3);
});

test('no alert is raised without enough data to compare', () => {
  const a = alerts(rows(10));
  assert.equal(a.alerts.length, 0);
  assert.match(a.basis, /Needs 40 model calls/);
});

test('a rise in failures is raised with its numbers', () => {
  const before = rows(20, { outcome: 'ok' });
  const after = rows(20, { outcome: 'refused', reason: 'quota' });
  const a = alerts([...before, ...after]);
  const failure = a.alerts.find((x) => x.kind === 'failures');
  assert.ok(failure, 'failures alert raised');
  assert.match(failure.text, /rose from 0% to 100%/);
});

test('what the log cannot measure is named, not shown as zero', () => {
  const a = analyse([{ task: 'x', answeredBy: 'rules' }]);
  assert.ok(a.missing.some((m) => /duration/i.test(m)));
  assert.ok(a.missing.some((m) => /fallback/i.test(m)));
  assert.equal(a.total, 1);
});

test('an empty log says so rather than showing a clean bill of health', () => {
  const a = analyse([]);
  assert.ok(a.missing[0].includes('No calls have been logged'));
  assert.equal(a.alertList.length, 0);
});
