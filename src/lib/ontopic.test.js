// Relevance filter (QA 2026-12-15): off-question results are removed, the
// order of the rest is never changed, and an empty list says so plainly.
import test from 'node:test';
import assert from 'node:assert/strict';
import { onTopic, questionConditions, quotedSentence } from '../../agent-functions/core/ontopic.js';

const text = (p) => `${p.title} ${p.abstract || ''}`;
const QA_LIST = [
  { id: 'a', title: 'Surviving Sepsis Campaign international guidelines for children', abstract: 'Antibiotics within one hour for septic shock.' },
  { id: 'b', title: 'Amoxicillin for severe pneumonia in children under five: a randomised trial', abstract: 'Oral amoxicillin was as effective as injectable penicillin.' },
  { id: 'c', title: 'Acute pancreatitis in children', abstract: 'Management of pancreatitis.' },
  { id: 'd', title: 'Tuberculous meningitis in children', abstract: 'Outcomes of TB meningitis.' },
  { id: 'e', title: 'Rib fractures in infants', abstract: 'Rib fractures and abuse.' },
  { id: 'f', title: 'Community case management of childhood lower respiratory tract infection', abstract: 'Antibiotic choice in community settings.' },
];

test('the QA pneumonia question keeps only pneumonia papers, in their order', () => {
  const r = onTopic('First-line antibiotic for severe pneumonia in children under five', QA_LIST, text);
  assert.deepEqual(r.list.map((p) => p.id), ['b', 'f']);
  assert.equal(r.reason, null);
});

test('the same question in Arabic is filtered the same way', () => {
  const r = onTopic('المضاد الحيوي الأول للالتهاب الرئوي الشديد تحت الخامسة', QA_LIST, text);
  assert.deepEqual(r.list.map((p) => p.id), ['b', 'f']);
});

test('a question with no health subject gets no results', () => {
  const r = onTopic('What is the capital of Australia?', QA_LIST, text);
  assert.deepEqual(r.list, []);
  assert.equal(r.reason, 'outOfScope');
});

test('nothing on the question gives "no suitable results", not the nearest papers', () => {
  const r = onTopic('Antivenom dose for scorpion sting in children', QA_LIST, text);
  assert.deepEqual(r.list, []);
  assert.equal(r.reason, 'noSuitable');
});

test('built-in example questions still find their papers', () => {
  const papers = [
    { id: 'z', title: 'Zinc supplementation for acute diarrhea in children', abstract: '' },
    { id: 'k', title: 'Kangaroo mother care and neonatal mortality: a meta-analysis', abstract: '' },
    { id: 'v', title: 'Vitamin D supplementation to prevent acute respiratory infection', abstract: 'Pneumonia episodes were fewer.' },
    { id: 'j', title: 'Phototherapy thresholds for neonatal jaundice', abstract: '' },
  ];
  assert.deepEqual(onTopic('Does oral zinc shorten acute diarrhoea in children?', papers, text).list.map((p) => p.id), ['z']);
  assert.deepEqual(onTopic('Is kangaroo mother care linked to lower neonatal mortality?', papers, text).list.map((p) => p.id), ['k']);
  assert.ok(onTopic('Does vitamin D supplementation prevent pneumonia in children?', papers, text).list.some((p) => p.id === 'v'));
  assert.deepEqual(onTopic('When to start phototherapy in a term newborn with jaundice', papers, text).list.map((p) => p.id), ['j']);
  assert.deepEqual(onTopic('هل يقصّر الزنك الفموي مدة الإسهال الحاد عند الأطفال؟', papers, text).list.map((p) => p.id), ['z']);
});

test('conditions are found in the question', () => {
  assert.deepEqual(questionConditions('rabies post-exposure prophylaxis').map(([n]) => n), ['rabies']);
});

test('the quoted sentence is copied word for word from the abstract', () => {
  const abs = 'Background text here. Oral amoxicillin was as effective as injectable penicillin for severe pneumonia. Funding: none.';
  const q = quotedSentence('antibiotic for severe pneumonia', abs);
  assert.equal(q, 'Oral amoxicillin was as effective as injectable penicillin for severe pneumonia.');
  assert.ok(abs.includes(q));
});
