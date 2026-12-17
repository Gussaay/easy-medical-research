import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROMPT_SECTIONS, promptFor } from './promptLibrary.js';
import { SIX_DAY, sixDayCalendar, sixDayProgress, SPRINT, sprintClock, sprintGates } from './writingPlans.js';
import { REVIEW_TYPES, startOutline } from './reviewBuilder.js';

test('every prompt carries the rules, in English and Arabic', () => {
  for (const s of PROMPT_SECTIONS) {
    const en = promptFor(s.id, { topic: 'zinc in diarrhoea' });
    assert.match(en, /peer-reviewed/);
    assert.match(en, /DOI/);
    assert.match(en, /APA 7/);
    assert.match(en, /Not enough sources found/);
    assert.match(en, /zinc in diarrhoea/);
    const ar = promptFor(s.id, { topic: 'الزنك', arabic: true });
    assert.match(ar, /محكّمة/);
    assert.match(ar, /لم أجد مصادر كافية/);
  }
  assert.match(promptFor('introduction', {}), /Sudan/);
  assert.match(promptFor('introduction', { setting: 'Egypt' }), /Egypt/);
  assert.match(promptFor('results'), /Do not write results/);
});

test('six-day plan: progress, next day and a calendar with six reminders', () => {
  assert.equal(SIX_DAY.length, 6);
  const p0 = sixDayProgress({});
  assert.equal(p0.today, 1);
  assert.equal(p0.done, 0);
  const all = {};
  SIX_DAY.forEach((d) => d.tasks.forEach((_, i) => { all[`${d.day}.${i}`] = true; }));
  const p = sixDayProgress(all);
  assert.equal(p.percent, 100);
  assert.equal(p.today, null);
  const ics = sixDayCalendar(new Date(2026, 11, 20));
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 6);
  assert.match(ics, /DTSTART;VALUE=DATE:20261220/);
  assert.match(ics, /DTSTART;VALUE=DATE:20261225/);
});

test('sprint gates read the app, and the clock places the stage', () => {
  const start = Date.parse('2026-12-17T08:00:00Z');
  const g = sprintGates({ startedAt: start, library: [1, 2, 3, 4, 5], checkRuns: [{ at: '2026-12-17T07:00:00Z' }], originalityAt: 0 });
  assert.deepEqual(g, { library: true, references: false, originality: false });
  assert.equal(sprintGates({ startedAt: start, checkRuns: [{ at: '2026-12-17T09:00:00Z' }] }).references, true);
  assert.equal(sprintClock(start, start + 10 * 60000).stage, 'question');
  assert.equal(sprintClock(start, start + 100 * 60000).stage, 'screen');
  assert.equal(sprintClock(start, start + 24 * 3600000).left, 0);
  assert.ok(SPRINT.some((s) => s.gate === 'references'));
});

test('Arabic-first templates have Arabic headings and ask for Arabic', () => {
  const t = REVIEW_TYPES.find((x) => x.id === 'previous-studies-ar');
  assert.equal(t.language, 'Arabic');
  assert.match(startOutline('previous-studies-ar', ['a'])[3].heading, /التعقيب/);
  assert.equal(startOutline('standalone', []).length, 4);
});
