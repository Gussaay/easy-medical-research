import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TEMPLATES, detectSections, sampleSizePrevalence, sampleSizeTwoProportions,
  sampleSizeTwoMeans, buildTimeline, assembleDocument,
} from './proposal.js';

test('prevalence sample size matches Cochran textbook value', () => {
  // p=0.5, d=0.05, 95% -> 385 (384.16 rounded up)
  assert.equal(sampleSizePrevalence({ p: 0.5, margin: 0.05 }).n, 385); // 384.16 rounded up
  assert.equal(sampleSizePrevalence({ p: 0.5, margin: 0.05, dropout: 0.1 }).withDropout, 428);
});

test('two proportions and two means give sane sizes', () => {
  const props = sampleSizeTwoProportions({ p1: 0.3, p2: 0.2 });
  assert.ok(props.perGroup > 280 && props.perGroup < 310, `got ${props.perGroup}`);
  const means = sampleSizeTwoMeans({ delta: 5, sd: 10 });
  assert.equal(means.perGroup, 63);
});

test('section detection finds present and missing parts', () => {
  const thesis = TEMPLATES[0];
  const found = detectSections(
    'Background: malnutrition is common. Methodology: cross-sectional, sampling... Ethical considerations: consent obtained.',
    thesis,
  );
  const byId = Object.fromEntries(found.map((s) => [s.id, s.present]));
  assert.equal(byId.background, true);
  assert.equal(byId.methods, true);
  assert.equal(byId.ethics, true);
  assert.equal(byId.gap, false);
});

test('timeline is sequential and document assembles', () => {
  const timeline = buildTimeline([{ name: 'A', months: 2 }, { name: 'B', months: 1 }], new Date('2027-01-01'));
  assert.equal(timeline[1].start.getTime(), timeline[0].end.getTime());
  const doc = assembleDocument({
    templateId: 'thesis',
    title: 'Zinc trial',
    sections: { background: 'Diarrhoea kills.' },
    pico: { population: 'under-fives', intervention: 'zinc', comparator: 'placebo', outcome: 'duration' },
    timeline,
    budget: [{ name: 'Zinc tablets', qty: 100, cost: 2 }],
  }, ['Smith J. Zinc. Lancet. 2020.']);
  assert.match(doc, /# Zinc trial/);
  assert.match(doc, /PICO/);
  assert.match(doc, /Total: 200/);
  assert.match(doc, /References/);
});
