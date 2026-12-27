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
  assert.match(doc, /\*\*PICO\/PECO \(as appropriate\)\*\*/);
  assert.match(doc, /Total: 200/);
  assert.match(doc, /References/);
});

test('assembled question framework distinguishes intervention, exposure and noncomparative questions', () => {
  const pico = { population:'admitted neonates', intervention:'incoming referral', comparator:'inborn', outcome:'death before discharge' };
  const trial = assembleDocument({ title:'Zinc study', templateId:'clinical', pico:{population:'under-fives', intervention:'zinc', comparator:'placebo', outcome:'duration'} });
  assert.match(trial, /\*\*PICO\*\* — Population: under-fives; Intervention: zinc; Comparator: placebo; Outcome: duration/);
  const cohort = assembleDocument({ templateId:'thesis', design:'cohort', pico });
  assert.match(cohort, /\*\*PECO\*\* — Population: admitted neonates; Exposure: incoming referral; Comparator: inborn; Outcome: death before discharge/);
  const explicit = assembleDocument({ templateId:'thesis', pico:{...pico, framework:'PECO'} });
  assert.match(explicit, /\*\*PECO\*\*/);
  const descriptive = assembleDocument({ templateId:'thesis', design:'cross', pico:{population:'children', outcome:'anaemia'} });
  assert.match(descriptive, /\*\*Question elements\*\* — Population: children; Outcome: anaemia/);
  assert.doesNotMatch(descriptive, /Comparator:|Intervention\/Exposure:/);
  assert.equal(detectSections('PECO — Population: neonates', TEMPLATES[0]).find(s=>s.id==='question').present,true);
});
