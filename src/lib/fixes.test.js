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
  assert.equal(checklistFor('COREQ / SRQR'), 'COREQ / SRQR');
  assert.equal(checklistFor('STROBE'), 'STROBE');
  const r = runChecklist('STROBE', 'This was a descriptive cross-sectional study. Data were analysed using SPSS. Limitations: single centre.');
  assert.equal(r.length, 23);
  assert.ok(r.find((i) => i.n === '12').found);
  assert.ok(!r.find((i) => i.n === '9').found);
});
