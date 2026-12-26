import test from 'node:test';
import assert from 'node:assert/strict';
import { makeQuestions, questionFor, readSuggestions, toPaper, toXlsform, varsFromText } from './questionnaire.js';
import { normalizeDataset } from './datacollection.js';

const VARS = [{ name: 'Anaemia', role: 'outcome', type: 'yesno' }, { name: 'Age in months', role: 'background', type: 'number' }, { name: 'Sex', role: 'background', type: 'choice' },
  { name: 'Water source', role: 'exposure', type: 'choice', options: 'Tap, Well, River' }];

test('each variable becomes one question, in the order background, exposure, outcome', () => {
  const q = makeQuestions({ vars: [...VARS, VARS[1]], way: 'interview', child: true });
  assert.deepEqual(q.map((f) => f.label), ['Form number', 'Date', 'Consent', 'Age in months', 'Sex', 'Water source', 'Anaemia']);
  assert.equal(q[3].ask, 'How old is the child, in completed months?');
  assert.deepEqual(q[4].options, ['Male', 'Female']);
  assert.deepEqual(q[5].options, ['Tap', 'Well', 'River']);
});

test('a form filled from records asks nobody, so it has no consent line', () => {
  const q = makeQuestions({ vars: VARS, way: 'records' });
  assert.ok(!q.some((f) => f.label === 'Consent'));
  assert.equal(q.find((f) => f.label === 'Anaemia').ask, 'Anaemia');
});

test('words that are only a first try are marked for the author to look at', () => {
  assert.equal(questionFor({ name: 'Water source', type: 'text' }).check, true);
  assert.equal(questionFor({ name: 'Sex' }).check, undefined);
  assert.equal(questionFor({ name: 'Age' }, { way: 'self' }).ask, 'How old are you?');
});

test('a list typed by hand is read as variables', () => {
  assert.deepEqual(varsFromText('1. age in years\n- history of fever; water source').map((v) => [v.name, v.type]), [['Age in years', 'number'], ['History of fever', 'yesno'], ['Water source', 'text']]);
});

test('questions in Arabic keep a column each', () => {
  const q = makeQuestions({ vars: [{ name: 'مصدر الماء', type: 'choice', options: 'بئر، نهر'.replace('،', ',') }, { name: 'المدرسة', type: 'text' }] });
  assert.equal(new Set(q.map((f) => f.name)).size, q.length);
  assert.deepEqual(toXlsform('x', q).choices.filter((c) => c.list_name.startsWith('question')).map((c) => c.name), ['choice_1', 'choice_2']);
});

test('the Kobo file names a list for every question with choices', () => {
  const { survey, choices } = toXlsform('Water and anaemia', makeQuestions({ vars: VARS, child: true }));
  const by = (n) => survey.find((r) => r.name === n);
  assert.equal(by('water_source').type, 'select_one water_source_list');
  assert.equal(choices.filter((c) => c.list_name === 'water_source_list').length, 3);
  assert.equal(by('anaemia').type, 'select_one yes_no');
  assert.equal(choices.filter((c) => c.list_name === 'yes_no').length, 2);
  assert.equal(by('age_in_months').constraint, '. >= 0');
  assert.equal(survey.filter((r) => r.type === 'begin_group').length, survey.filter((r) => r.type === 'end_group').length);
});

test('the paper form numbers its questions and gives room for the answers', () => {
  const md = toPaper('Water and anaemia', makeQuestions({ vars: VARS, child: true }));
  assert.match(md, /\*\*6\. Which of these describes the water source\?\*\*\n☐ Tap/);
  assert.match(md, /## The main outcome/);
});

test('a suggestion that is asked already, asks for a name or has no choices is dropped', () => {
  const fields = makeQuestions({ vars: VARS });
  const got = readSuggestions({ questions: [{ variable: 'Sex', question: 'Sex?', type: 'choice', options: ['a', 'b'] }, { variable: 'Phone number', question: 'Phone?', type: 'text' },
    { variable: 'Soap', question: 'What do you wash with?', type: 'choice', options: ['Soap'] }, { variable: 'Taps', question: 'How many taps are at home?', type: 'number', why: 'objective 2' }] }, fields);
  assert.deepEqual(got.map((f) => f.label), ['Taps']);
});

test('the wording and the part of a question stay with the form', () => {
  const d = normalizeDataset({ id: 'a', name: 'x', fields: makeQuestions({ vars: VARS }), records: [] });
  assert.ok(d.fields[3].ask && d.fields[3].part);
});
