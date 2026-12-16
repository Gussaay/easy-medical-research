import test from 'node:test';
import assert from 'node:assert/strict';
import { checkReply, fillFromReply, fillPrompt, paperFacts, unitPrompt } from './fullreview.js';
import { stepWithText } from './manudoc.js';

const paper = [
  'Failure to thrive among infants in Mygoma orphanage',
  '3.2.3 Study area:',
  'The study was done in the Mygoma orphanage centre in Khartoum.',
  '| Room | Number of bed | Number of infant |',
  '| Room zero A | 24 beds | 20 infants |',
  'Result:',
  'A total of 120 infants were studied, of whom 34 had failure to thrive.',
  'Data were collected using a structured questionnaire and anthropometric measurements.',
  'The weather was warm.',
].join('\n');

test('the paper facts carry the sample, the place and the tools, numbers first', () => {
  const known = paperFacts(paper, { sample: { count: 120, who: 'infants' }, places: ['Khartoum'] });
  assert.match(known, /Sample: 120 infants/);
  assert.match(known, /A total of 120 infants were studied/);
  assert.match(known, /Room zero A \| 24 beds/);
  assert.match(known, /structured questionnaire/);
  assert.doesNotMatch(known, /weather/);
  assert.ok(paperFacts(paper, {}, 200).length <= 220);
});

test('the review prompt asks for full sentences from those facts', () => {
  const p = unitPrompt({ text: 'The study was done in the centre.', unit: { title: 'Methods', kind: 'methods', part: 1, parts: 1 }, known: '- A total of 120 infants were studied' });
  assert.match(p, /written in full/);
  assert.match(p, /A total of 120 infants were studied/);
});

test('a new sentence may use a number stated elsewhere in the paper, not an invented one', () => {
  const passage = 'The study was done in the Mygoma orphanage centre in Khartoum.';
  const reply = { summary: 'ok', fixes: [], add: [
    { after: passage, text: 'A total of 120 infants were enrolled using a structured questionnaire.', why: 'sample size' },
    { after: passage, text: 'A total of 150 infants were enrolled in the study period.', why: 'sample size' },
  ] };
  const out = checkReply(reply, passage, 'u1', paperFacts(paper, {}));
  assert.equal(out.items.length, 1);
  assert.match(out.items[0].text, /120/);
  // Kept, but checked one by one: a new sentence with a figure is never put in with the rest (review 1.0.55).
  assert.equal(out.items[0].flag, 'numbers');
});

test('brackets are filled only with numbers the paper states', () => {
  const known = paperFacts(paper, {});
  const text = 'A total of [N] infants meeting the inclusion criteria were enrolled.';
  assert.match(fillPrompt(text, known), /keep the placeholder/);
  assert.equal(fillFromReply({ text: 'A total of 120 infants meeting the inclusion criteria were enrolled.' }, text, known), 'A total of 120 infants meeting the inclusion criteria were enrolled.');
  assert.equal(fillFromReply({ text: 'A total of 99 infants meeting the inclusion criteria were enrolled.' }, text, known), '');
});

test('each added change is found by its own words for undo', () => {
  const entry = { history: [
    { id: 'a', next: [{ id: 'p1', o: '', t: 'First added sentence about the sample size.' }] },
    { id: 'b', next: [{ id: 'p2', o: '', t: 'Second added sentence about the questionnaire used.' }] },
  ] };
  assert.equal(stepWithText(entry, 'First added sentence about the sample size.').id, 'a');
  assert.equal(stepWithText(entry, 'Second added sentence about the questionnaire used.').id, 'b');
  assert.equal(stepWithText(entry, 'Not there at all, this sentence.'), null);
});
