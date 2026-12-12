import test from 'node:test';
import assert from 'node:assert/strict';
import { STALL_DAYS, daysOn, firstFix, isStalled, panelForGap, paperScore, progressNudge, reminderId, seenStep } from './nudge.js';

const g = (id, severity, to = '') => ({ id, severity, en: id, ar: id, to: to ? { to } : undefined });

test('paperScore blends the checklist with content gaps', () => {
  const clean = paperScore({ readiness: { score: 100 }, gaps: [g('originality', 'low')] });
  assert.equal(clean.score, 100);
  assert.equal(clean.band, 'good');
  const weak = paperScore({ readiness: { score: 60 }, gaps: [g('sample', 'high'), g('ci', 'medium'), g('ready-ethics', 'high')] });
  assert.ok(weak.score < 70 && weak.score > 40, String(weak.score));
  assert.equal(paperScore({ readiness: { score: 0 }, gaps: Array(10).fill(g('x', 'high')) }).score, 0);
  assert.equal(paperScore(null), null);
});

test('firstFix picks the most severe gap and its panel', () => {
  const f = firstFix([g('originality', 'low', '/studio?tab=originality'), g('few-refs', 'medium', '/literature'), g('ci', 'high', '/analysis')]);
  assert.equal(f.id, 'ci');
  assert.equal(f.panel, 'results');
  assert.equal(firstFix([]), null);
  assert.equal(firstFix([{ id: 'ready-ethics', severity: 'high', en: 'x', ar: 'بيان الموافقة الأخلاقية: غير موجود.' }]).ar, 'أضف بيان الموافقة الأخلاقية إلى ورقتك.');
  assert.equal(panelForGap(g('x', 'high', '/publishing?tab=manuscript')), 'readiness');
  assert.equal(panelForGap(g('x', 'high', '/verify')), 'references');
});

test('progressNudge says how far and what is next', () => {
  const route = [{ en: 'A', ar: 'أ' }, { en: 'B', ar: 'ب' }, { en: 'C', ar: 'ج' }, { en: 'D', ar: 'د' }, { en: 'E', ar: 'هـ' }];
  const n = progressNudge({ route, index: 3 });
  assert.equal(n.pct, 60);
  assert.equal(n.en, '60% done, next: D');
  assert.equal(progressNudge({ route, index: 5 }).en, 'All steps done');
  assert.equal(progressNudge({ route: [] }), null);
  assert.equal(progressNudge({ route, index: 0 }).en, 'First: A');
});

test('a step stalls after STALL_DAYS on it, unless snoozed', () => {
  const day = 24 * 3600 * 1000;
  const t0 = 1_700_000_000_000;
  const rec = seenStep(null, 'claims', t0);
  assert.deepEqual(seenStep(rec, 'claims', t0 + day), rec);
  assert.equal(seenStep(rec, 'language', t0 + day).since, t0 + day);
  assert.equal(daysOn(rec, 'claims', t0 + 2.5 * day), 2);
  assert.equal(isStalled(rec, 'claims', t0 + (STALL_DAYS - 0.5) * day), false);
  assert.equal(isStalled(rec, 'claims', t0 + STALL_DAYS * day), true);
  assert.equal(isStalled(rec, 'claims', t0 + STALL_DAYS * day, t0 + 9 * day), false);
  assert.equal(isStalled(rec, 'other', t0 + 9 * day), false);
});

test('reminderId is a stable positive whole number', () => {
  const a = reminderId('abc123');
  assert.equal(a, reminderId('abc123'));
  assert.ok(Number.isInteger(a) && a > 0 && a < 2 ** 31);
  assert.notEqual(a, reminderId('abc124'));
});
