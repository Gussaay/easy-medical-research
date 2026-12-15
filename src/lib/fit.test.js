// Library search: a passage must be close, about the same condition and the
// same age group (owner, 2026-12-15).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { questionFacts, passageFits, fitFilter, FLOOR_START } from '../../agent-functions/core/fit.js';

test('the condition is read from English and Arabic questions', () => {
  assert.deepEqual(questionFacts('Is amoxicillin enough for pneumonia in children under five?').conditions, ['pneumonia']);
  assert.deepEqual(questionFacts('ما هو علاج الالتهاب الرئوي عند الأطفال؟').conditions, ['pneumonia']);
  assert.ok(questionFacts('ما العلاج الأول لحمى التيفويد عند الأطفال؟').conditions.includes('typhoid'));
  assert.ok(questionFacts('ما مدة علاج السل الحساس للأدوية عند الأطفال؟').conditions.includes('tuberculosis'));
  assert.deepEqual(questionFacts('What is the capital of Australia?').conditions, []);
});

test('the age group is read, and an exact band wins over "child"', () => {
  assert.deepEqual(questionFacts('طفل عمره ثلاثة أشهر معدل تنفسه 54 في الدقيقة').ages, ['infant']);
  assert.deepEqual(questionFacts('Fast breathing in a newborn').ages, ['newborn']);
  assert.deepEqual(questionFacts('Fast breathing in a child aged 2 to 59 months').ages, ['child']);
});

test('a passage about another condition, another age group or too far away is hidden', () => {
  const f = questionFacts('What respiratory rate counts as fast breathing in a newborn with pneumonia?');
  assert.equal(passageFits(f, { similarity: 0.8, text: 'Fast breathing in neonates with pneumonia was 60/min or more.' }).ok, true);
  assert.equal(passageFits(f, { similarity: 0.8, text: 'In adults with community-acquired pneumonia, a rate over 30 counts.' }, { title: 'CURB-65 in adults' }).why, 'age');
  assert.equal(passageFits(f, { similarity: 0.8, text: 'Malaria in neonates.' }).why, 'condition');
  assert.equal(passageFits(f, { similarity: FLOOR_START - 0.01, text: 'Pneumonia in neonates.' }).why, 'floor');
});

test('a keyword-only passage counts only when it names the condition the question names', () => {
  const f = questionFacts('Pneumonia treatment failure in children');
  assert.equal(passageFits(f, { text: 'Treatment failure of pneumonia in children was 9%.' }).ok, true);
  assert.equal(passageFits(questionFacts('How do I read a funnel plot?'), { text: 'A funnel plot shows...' }).why, 'floor');
});

test('fitFilter counts what each check hid', () => {
  const r = fitFilter('Pneumonia in infants', [
    { paperId: 'a', similarity: 0.8, text: 'Pneumonia in infants.' },
    { paperId: 'b', similarity: 0.6, text: 'Pneumonia in infants.' },
    { paperId: 'c', similarity: 0.8, text: 'Diarrhoea in infants.' },
  ]);
  assert.equal(r.shown.length, 1);
  assert.deepEqual(r.hidden, { floor: 1, condition: 1, age: 0 });
});

test('every in-scope test question (set E, Arabic and English) names a condition the check knows', () => {
  const qs = JSON.parse(readFileSync(new URL('../../agent/testset/honesty/E-pneumonia.json', import.meta.url))).questions;
  const none = qs.filter((q) => !questionFacts(q.question).conditions.length).map((q) => q.id);
  assert.deepEqual(none, []);
});
