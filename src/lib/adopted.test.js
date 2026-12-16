import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dedupePapers, patchwriting, plainEnglish, styleMetrics } from './voice2.js';
import { growthZScores, interpretZ } from './growth.js';

test('style metrics and plain English', () => {
  const text = 'We studied zinc. It is important to note that the results were analysed by the team in order to check the effect of the treatment on diarrhoea duration in children under five years of age in the hospital.';
  const metrics = styleMetrics(text);
  assert.equal(metrics.sentences, 2);
  const plain = plainEnglish(text);
  assert.ok(plain.filler.includes('it is important to note that'));
  assert.ok(plain.longSentences.length >= 1);
  assert.ok(plain.passive.length >= 1);
  assert.ok(plain.flesch !== null);
});

test('patchwriting flags shared runs', () => {
  const flags = patchwriting(
    'Zinc supplementation significantly reduced the duration of diarrhoea in young children. Our clinic serves many families.',
    ['In trials, zinc supplementation significantly reduced the duration of diarrhoea in young children under five.'],
  );
  assert.equal(flags.length, 1);
  assert.ok(flags[0].sharedWords >= 8);
});

test('dedupe by DOI and title', () => {
  const out = dedupePapers([
    { title: 'Zinc trial', doi: '10.1/ABC' },
    { title: 'Zinc trial copy', doi: '10.1/abc' },
    { title: 'Zinc Trial!', doi: '' },
    { title: 'Zinc trial', doi: '' },
  ]);
  assert.equal(out.length, 2);
});

test('WHO z-scores near medians', () => {
  const boy = growthZScores({ sex: 'male', ageMonths: 12, weightKg: 9.6, lengthCm: 75.7 });
  assert.ok(Math.abs(boy.weightForAge) < 0.35, `wfa ${boy.weightForAge}`);
  assert.ok(Math.abs(boy.lengthForAge) < 0.35, `lhfa ${boy.lengthForAge}`);
  const newborn = growthZScores({ sex: 'female', ageMonths: 0, weightKg: 3.2 });
  assert.ok(Math.abs(newborn.weightForAge) < 0.35);
  const wasted = growthZScores({ sex: 'male', ageMonths: 18, weightKg: 7.5, lengthCm: 82 });
  assert.ok(wasted.weightForLength < -2);
  assert.match(interpretZ(wasted.weightForLength, 'weightForLength'), /wasting|malnutrition/i);
});

test('Arabic text: sentences split at Arabic punctuation and lines, no English score (review 1.0.55)', async () => {
  const { plainEnglish: pe, splitSentences } = await import('./voice2.js');
  const ar = 'هدفت هذه الدراسة إلى تحديد مدى انتشار فشل النمو بين الأطفال؟ شملت الدراسة سبعين طفلا؛ وتم جمع البيانات باستبيان.\nالنتائج\nكان معظم الأطفال من الذكور.';
  assert.ok(splitSentences(ar).length >= 4);
  const r = pe(ar);
  assert.equal(r.arabic, true);
  assert.equal(r.flesch, null);
  assert.deepEqual(r.longSentences, []);
});

test('the readability score stays between 0 and 100', async () => {
  const { plainEnglish: pe } = await import('./voice2.js');
  const r = pe('Immunohistochemical characterisation demonstrated heterogeneous neuroinflammatory microenvironmental abnormalities. Electroencephalographic investigations corroborated multidimensional pathophysiological interpretations.');
  assert.ok(r.flesch >= 0 && r.flesch <= 100, String(r.flesch));
});
