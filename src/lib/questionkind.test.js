// The question's own words say which kind of source can answer it (owner, 2026-12-15, set B).
import test from 'node:test';
import assert from 'node:assert/strict';
import { methodsQuestion, questionNeeds, offPointCheck, answer } from '../../agent-functions/core/agent.js';

test('methodsQuestion: research-methods questions in English and Arabic, not clinical ones', () => {
  for (const q of ['How should a kappa statistic be interpreted?', 'What is an intention-to-treat analysis?', 'كيف أحسب حجم العينة لتجربة عشوائية عنقودية؟', 'ما هو تحليل النية للعلاج؟', 'ما الفرق بين القيمة الاحتمالية (p-value) وفترة الثقة؟']) assert.equal(methodsQuestion(q), true, q);
  for (const q of ['Does amoxicillin reduce treatment failure in fast-breathing pneumonia?', 'ما علامات الالتهاب الرئوي الشديد؟']) assert.equal(methodsQuestion(q), false, q);
});

test('questionNeeds: a first choice, a regimen, a schedule, a policy or a law asks for a recommendation', () => {
  for (const q of ['ما العلاج الأول بالمضادات الحيوية لتعفن الدم عند حديثي الولادة؟', 'ماذا تقول قوانين العمل عن استراحات الرضاعة الطبيعية في مكان العمل؟', 'ما سياسة التخلص من الديدان في المدارس للأطفال؟', 'What regimen is given to HIV-exposed infants for prophylaxis?']) assert.equal(questionNeeds(q, ''), 'GUIDELINE_RECOMMENDATION', q);
});

test('offPointCheck: a recommendation question answered only from studies is refused, naming the missing guideline', () => {
  const q = 'ما العلاج الأول بالمضادات الحيوية لتعفن الدم عند حديثي الولادة؟';
  const sentences = [{ text: 't', type: 'BACKGROUND', quote: { passageId: 'p1' } }];
  assert.deepEqual(offPointCheck(q, sentences, [{ id: 'p1', paperId: 'x', sourceClass: 'PRIMARY_STUDY' }], {}), { kind: 'noGuideline', rule: 'no_source_of_needed_class' });
  assert.equal(offPointCheck(q, sentences, [{ id: 'p1', paperId: 'x', sourceClass: 'GUIDELINE' }], {})?.rule === 'no_source_of_needed_class', false);
});

test('answer: a methods question goes to Learn without any search', async () => {
  let searched = false;
  const deps = { index: null, papers: {}, getPassages: async () => [], vectorSearch: async () => { searched = true; return []; }, llm: async () => { throw new Error('no model call'); } };
  const out = await answer('How should a kappa statistic be interpreted?', deps);
  assert.equal(searched, false);
  assert.equal(out.noEvidence, true);
  assert.equal(out.refusal.kind, 'methods');
});
