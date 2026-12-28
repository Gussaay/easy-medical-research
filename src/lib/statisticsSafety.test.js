import test from 'node:test';
import assert from 'node:assert/strict';
import { hartungKnapp } from './meta2.js';
import { metaAnalyse } from './meta.js';
import { sampleSizePrevalence, sampleSizeTwoProportions } from './proposal.js';
import { sampleSizeProportion } from './fixes.js';
import { teachingCalculation } from './interactiveBook.js';
import { sampleSentence } from './samplesentence.js';
import { suggestPlan } from './quality.js';
import { runAnalysis } from './analysisplus.js';
import { pValueFlags, runPlanned } from './resultscheck.js';
import { rCodeFor } from './rcode.js';

test('neonatal sample planning uses one formula across proposal, audit and book', () => {
  const input = { p: 0.15, margin: 0.04 };
  assert.equal(sampleSizePrevalence(input).n, 307);
  assert.equal(sampleSizePrevalence({ ...input, dropout: 0.1 }).withDropout, 342);
  assert.equal(sampleSizePrevalence({ ...input, population: 420 }).n, 178);
  assert.equal(sampleSizeProportion(15, 4, 420), 178);
  assert.equal(teachingCalculation('prevalence', [15, 4]).n, 307);
  assert.match(sampleSentence({ kind: 'prevalence', p: 15, margin: 4, population: 420 }).text, /178 participants/);
  assert.equal(sampleSizeTwoProportions({ p1: 0.20, p2: 0.10 }).perGroup, 199);
  assert.equal(sampleSizePrevalence({ ...input, population: -1 }), null);
  assert.equal(sampleSentence({ kind: 'prevalence', p: 50, margin: 1, population: 2, dropout: 50 }).text, '');
  assert.equal(sampleSizePrevalence({ p: 0.10, margin: 0.10 }).flag, true);
});

test('modified Hartung–Knapp uses exact t critical beyond ten degrees of freedom', () => {
  const studies = Array.from({ length: 12 }, (_, i) => ({ yi: 0.2 + i/100, vi: 0.05 }));
  const result = metaAnalyse(studies);
  const hk = hartungKnapp(studies, result);
  assert.ok(Math.abs((hk.upper - hk.estimate)/hk.se - 2.200985) < 1e-6);
  const two = studies.slice(0,2);
  const hkTwo = hartungKnapp(two, metaAnalyse(two));
  assert.ok(Math.abs((hkTwo.upper - hkTwo.estimate)/hkTwo.se - 12.706205) < 1e-6);
});

test('planned comparison uses the same within-group decision as actual analysis', () => {
  const fields = [{ name:'weight',label:'Weight',type:'number' }, { name:'group',label:'Group',type:'choice' }];
  const records = [-1, -.5, 0, .5, 1].flatMap(x => [{values:{weight:x,group:'A'}},{values:{weight:x+100,group:'B'}}]);
  const plan = suggestPlan(fields, records).find(s=>s.run?.test==='compare');
  const actual = runAnalysis({fields,records}, { test:'compare',varA:'weight',varB:'group' });
  assert.match(actual.test, /Welch/);
  assert.match(plan.detail, /Welch/);
  assert.ok(!Number.isFinite(runPlanned(fields,records,{test:'categorical',a:'group',b:'weight'},null,{cluster:'site'}).p));
  assert.deepEqual(pValueFlags('Group and weight p = 0.01.',fields,records,[plan],{cluster:'site'}), []);
});

test('R export names the same OR estimator and clearly distinguishes Monte Carlo', () => {
  const code = rCodeFor({test:'categorical',varA:'exposure',varB:'outcome',rowLevels:['no','yes'],colLevels:['alive','died']});
  assert.match(code,/levels = c\("alive", "died"\)/);
  assert.match(code,/if \(any\(cells == 0\)\) cells <- cells \+ 0.5/);
  assert.match(code,/conditional OR is a different estimator/);
  assert.match(code,/simulate.p.value=TRUE, B=10000/);
  assert.match(code,/R RNG\/estimator differ/);
});
