import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anonymize, fieldJournals, matchScore, statCheck, topTerms } from './publishing2.js';

test('abstract terms and journal match score', () => {
  const abstract = 'Zinc supplementation reduced diarrhoea duration in children with diarrhoea. Zinc was safe.';
  assert.ok(topTerms(abstract).includes('zinc'));
  const good = matchScore(abstract, { title: 'Journal of Paediatric Nutrition', subjects: ['diarrhoea', 'zinc'] });
  const bad = matchScore(abstract, { title: 'Astrophysics Letters', subjects: ['galaxies'] });
  assert.ok(good > bad);
});

test('field journals from library', () => {
  const out = fieldJournals([{ journal: 'Lancet' }, { journal: 'Lancet' }, { journal: 'BMJ' }, {}]);
  assert.deepEqual(out[0], { journal: 'Lancet', count: 2 });
});

test('anonymizer strips identifiers', () => {
  const out = anonymize(
    'Qusay Eltayeb\nDepartment of Paediatrics, Cairo University\nqusay@example.com\nORCID 0000-0002-1825-0097\nOur previous study showed benefit.',
    ['Qusay Eltayeb'],
  );
  assert.ok(!out.includes('qusay@example.com'));
  assert.ok(!out.includes('Qusay Eltayeb'));
  assert.ok(!out.includes('Cairo University'));
  assert.ok(out.includes('a previous study'));
});

test('statcheck flags contradictions', () => {
  const flags = statCheck(
    'The difference was significant (p = 0.21). Mortality fell significantly (p = 0.000). '
    + 'No significant change was seen (p = 0.01). Weight improved (p = 0.03).',
  );
  assert.equal(flags.length, 3);
});

test('journal match knows related words and keywords', async () => {
  const { wordsMatch } = await import('./publishing2.js');
  const peds = { title: 'Maternal & Child Nutrition', subjects: ['Pediatrics'], keywords: ['breastfeeding', 'stunting'] };
  const nursing = { title: 'Journal of Nursing Science', subjects: ['Nursing'], keywords: ['nurse education'] };
  assert.ok(wordsMatch(['pediatrics', 'nutrition'], peds) >= 85);
  assert.ok(wordsMatch(['infants', 'feeding', 'growth'], peds) > wordsMatch(['infants', 'feeding', 'growth'], { title: 'Artuklu Health', subjects: ['Nursing'], keywords: ['nursing', 'nutrition', 'pediatrics'] }));
  assert.equal(wordsMatch(['pediatrics', 'nutrition'], nursing), 0);
});
