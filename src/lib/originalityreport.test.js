import test from 'node:test';
import assert from 'node:assert/strict';
import { similarityReport } from './similarityReport.js';

test('the similarity index splits by kind of source and the parts add up', () => {
  const a = 'the prevalence of failure to thrive among infants admitted to the orphanage was high in this sample';
  const b = 'weight for age z scores below minus two were used to define underweight in all children studied';
  const draft = `${a}. Some words of our own that nobody else wrote at all here. ${b}.`;
  const r = similarityReport(draft, [
    { title: 'Ref', text: a, from: 'ref' },
    { title: 'Similar', text: b, from: 'similar' },
  ], { minMatchWords: 8 });
  assert.ok(r.byFrom.ref > 0 && r.byFrom.similar > 0);
  assert.ok(Math.abs(r.byFrom.ref + r.byFrom.similar - r.index) <= 0.2);
});
