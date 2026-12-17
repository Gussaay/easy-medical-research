import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checklistFor, citationContext, groupAudit, runChecklist, sampleSizeProportion, statementDrafts, suggestKeywords, topicQuery, wilsonCI } from './fixes.js';

test('keywords come from the title and abstract', () => {
  const k = suggestKeywords({ title: 'Prevalence of Failure to Thrive among Infants less than 6 Months in Mygoma Orphanage Center, Khartoum, Sudan', abstract: 'Infants in institutional care. Breastfeeding was rare.', design: { id: 'cross-sectional' }, places: ['Khartoum', 'Sudan'] });
  for (const term of ['Failure to Thrive', 'Orphanages', 'Infant', 'Cross-Sectional Studies', 'Sudan']) assert.ok(k.includes(term), term);
  assert.ok(k.length <= 8);
});

test('statements, confidence interval and sample size', () => {
  assert.ok(statementDrafts('funding')[0][1].includes('no specific grant'));
  assert.equal(statementDrafts('unknown').length, 0);
  assert.deepEqual(wilsonCI(29, 70), { p: 41.4, low: 30.6, high: 53.1 });
  assert.equal(wilsonCI(5, 0), null);
  assert.equal(sampleSizeProportion(50, 5), 385);
  assert.ok(sampleSizeProportion(50, 5, 100) < 100);
});

test('citation problems are grouped, with where they appear', () => {
  const g = groupAudit([{ kind: 'listed-not-cited', n: 4 }, { kind: 'cited-not-listed', n: 9 }, { kind: 'listed-not-cited', n: 5 }]);
  assert.equal(g[0].kind, 'cited-not-listed');
  assert.equal(g[1].items.length, 2);
  assert.match(citationContext('Growth falters early in care [3, 9]. Other text.', 9), /Growth falters early/);
});

test('topic query and the STROBE check', () => {
  assert.equal(topicQuery('Prevalence of Failure to Thrive among Infants', 2021), 'failure thrive infants AND ("2021"[dp] : "3000"[dp])');
  assert.equal(topicQuery('Failure to thrive in infants less than six months in Mygoma orphanage', 0, ['Mygoma']), 'failure thrive infants orphanage');
  assert.equal(topicQuery('Failure to thrive in infants below 6 months at Mygoma orphanage, Khartoum'), 'failure thrive infants orphanage');
  assert.equal(checklistFor('COREQ / SRQR'), 'COREQ / SRQR');
  assert.equal(checklistFor('STROBE'), 'STROBE');
  const r = runChecklist('STROBE', 'This was a descriptive cross-sectional study. Data were analysed using SPSS. Limitations: single centre.');
  assert.equal(r.length, 23);
  assert.ok(!r.find((i) => i.n === '12').found, 'SPSS alone does not say how confounding or missing data were handled');
  const r2 = runChecklist('STROBE', 'Data were analysed using SPSS. Odds ratios were adjusted for age and sex in a logistic regression, and records with missing data were excluded.');
  assert.ok(r2.find((i) => i.n === '12').found);
  assert.ok(!r.find((i) => i.n === '9').found);
});

test('The checklist ignores the contents page, abbreviations and keywords', async () => {
  const { splitSections } = await import('./manuscript.js');
  const text = [
    'TABLE OF CONTENTS',
    'Chapter (3) MATERIALS AND METHODS 26 Chapter (4) Result 30 Chapter (5) Discussion and recommendation 58 5.1 DISCUSSION 59 5.2 Recommendations 63 5.3 Conclusions 65 5.4 Limitations 65',
    'SPSS: statistical package for social science; CI: confidence interval; g/dl: grams per deciliter; SD: standard deviation;',
    'Keywords: Failure to Thrive; Child, Institutionalized; Orphanages; Prevalence; Infant Funding This study was funded by the authors.',
    'Introduction',
    'Failure to thrive is common among infants in institutional care across the region, and little is known locally.',
    'Methods',
    'This was a descriptive cross-sectional study conducted at the orphanage from January to June 2023. All infants under six months were included and weighed monthly with calibrated scales by trained nurses. Data were analysed using SPSS version 26 and the chi-square test was used for comparisons between groups.',
    'Results',
    'Of 120 infants, 54 (45%) had failure to thrive. Most were male and most had been admitted in the first week of life, with low birth weight in a third.',
    'Discussion',
    'Rates in this setting were higher than in community samples from the region and from similar institutions elsewhere in Africa, which matches earlier reports.',
  ].join('\n');
  const items = runChecklist('STROBE', text, splitSections);
  const by = (n) => items.find((i) => i.n === n);
  assert.equal(by('16').found, false);
  assert.equal(by('18').found, false);
  assert.equal(by('19').found, false);
  assert.equal(by('20').found, false);
  assert.equal(by('22').found, true);
  assert.equal(by('4').found, true);
  assert.equal(by('19').section, 'discussion');
  const { checklistDraft, parseJsonReply } = await import('./fixes.js');
  assert.match(checklistDraft(by('19')).text, /limitations/);
  assert.equal(checklistDraft(by('22')).section, 'statement');
  assert.deepEqual(parseJsonReply('```json\n{"items":[{"n":"19","text":"x"}]}\n```'), { items: [{ n: '19', text: 'x' }] });
});
