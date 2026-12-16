import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evidenceMap, mapState } from './evidenceMap.js';
import { speechSentences, speechLang } from './abstractAudio.js';

const read = [
  { id: 'a', kind: 'cohort', title: 'Cohort', abstract: 'We followed 300 children. Zinc reduced the duration of diarrhoea in children under five. Costs were low.' },
  { id: 'b', kind: 'meta', title: 'Meta', abstract: 'Pooled 12 trials. Zinc shortened diarrhoea by 0.7 days in children under five.' },
  { id: 'c', kind: 'rct', title: 'Trial', abstract: 'Randomised 200 infants. Zinc did not change stool output.' },
  { id: 'd', kind: 'other', title: 'Note', abstract: '' },
];

test('Evidence map: columns from the per-paper verdicts, strongest design first, quotes from the abstract', () => {
  const findings = {
    0: { verdict: 'yes', finding: 'Zinc reduced diarrhoea duration' },
    1: { verdict: 'yes', finding: 'Zinc shortened diarrhoea by 0.7 days' },
    2: { verdict: 'no', finding: 'No change in stool output' },
    3: { verdict: 'unclear', finding: 'Does not address it' },
  };
  const m = evidenceMap({ question: 'Does zinc shorten diarrhoea in children under five?', findings, read });
  assert.deepEqual(m.columns.supported.map((x) => x.paper.id), ['b', 'a']);
  assert.deepEqual(m.columns.contested.map((x) => x.paper.id), ['c']);
  assert.deepEqual(m.columns.open.map((x) => x.paper.id), ['d']);
  assert.equal(m.state, 'contested');
  assert.equal(m.total, 4);
  assert.equal(m.columns.supported[0].quote, 'Zinc shortened diarrhoea by 0.7 days in children under five.');
  assert.ok(read[0].abstract.includes(m.columns.supported[1].quote));
  assert.equal(m.columns.open[0].quote, '');
});

test('Overall state of the question', () => {
  const col = (s, c, o) => ({ supported: Array(s).fill(0), contested: Array(c).fill(0), open: Array(o).fill(0) });
  assert.equal(mapState(col(3, 0, 1)), 'supported');
  assert.equal(mapState(col(2, 1, 0)), 'contested');
  assert.equal(mapState(col(0, 2, 1)), 'against');
  assert.equal(mapState(col(1, 0, 3)), 'open');
});

test('Audio abstract: title then sentences, numbers and labels kept whole', () => {
  const s = speechSentences('Zinc trial', 'BACKGROUND: Diarrhoea kills children. METHODS: We gave 1.5 mg/kg (p < 0.05). RESULTS: It worked.');
  assert.deepEqual(s, ['Zinc trial', 'BACKGROUND.', 'Diarrhoea kills children.', 'METHODS.', 'We gave 1.5 mg/kg (p < 0.05).', 'RESULTS.', 'It worked.']);
  assert.equal(speechLang('الإسهال عند الأطفال'), 'ar-SA');
  assert.equal(speechLang('Diarrhoea'), 'en-US');
  assert.deepEqual(speechSentences('', ''), []);
});

test('Sentence split keeps decimals, p-values and et al. whole', async () => {
  const { splitSentences, closestSentence } = await import('./sentenceSplit.js');
  assert.deepEqual(splitSentences('Zinc cut it by 0.7 days (p < 0.05). Ahmed et al. found more. Done!'), ['Zinc cut it by 0.7 days (p < 0.05).', 'Ahmed et al. found more.', 'Done!']);
  assert.equal(closestSentence('nothing shared here', 'Zinc cut diarrhoea.'), '');
});
