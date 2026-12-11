import { test } from 'node:test';
import assert from 'node:assert/strict';
import { medianIqrToMeanSd, ciToSd, combineGroups, orToSmd, inverseNormal } from './converters.js';
import { poolPrevalence, subgroupAnalysis, metaRegression, hartungKnapp, trimAndFill } from './meta2.js';
import { consistencyCheck } from './consistency.js';
import { translateSearch } from './searchTranslate.js';
import { sampleCorrelation, sampleDiagnostic, clusterInflate, sampleNonInferiority } from './samplesize2.js';

test('converters: known values', () => {
  assert.ok(Math.abs(inverseNormal(0.975) - 1.96) < 0.001);
  const { mean, sd } = medianIqrToMeanSd({ q1: 10, median: 15, q3: 20, n: 100 });
  assert.equal(mean, 15);
  assert.ok(sd > 7 && sd < 8); // IQR 10 / 1.35 ≈ 7.4
  const ci = ciToSd({ lower: 8, upper: 12, n: 100 });
  assert.ok(Math.abs(ci.sd - 10.2) < 0.2);
  const combined = combineGroups({ n: 10, mean: 5, sd: 2 }, { n: 10, mean: 5, sd: 2 });
  assert.equal(combined.mean, 5);
  assert.ok(Math.abs(combined.sd - 2) < 0.11);
  assert.ok(Math.abs(orToSmd(Math.E) - 0.5513) < 0.001);
});

test('prevalence pooling recovers proportion', () => {
  const result = poolPrevalence([
    { label: 'A', events: 20, n: 100 },
    { label: 'B', events: 30, n: 100 },
    { label: 'C', events: 25, n: 100 },
  ]);
  assert.ok(result.pooled > 0.22 && result.pooled < 0.28);
  const ft = poolPrevalence([{ label: 'A', events: 0, n: 50 }, { label: 'B', events: 5, n: 50 }], 'ft');
  assert.ok(ft.pooled > 0 && ft.pooled < 0.1);
});

test('subgroups, meta-regression, HK, trim-fill run', () => {
  const studies = [
    { label: 'A', yi: 0.2, vi: 0.04, group: 'X', year: 2018 },
    { label: 'B', yi: 0.3, vi: 0.04, group: 'X', year: 2019 },
    { label: 'C', yi: 0.8, vi: 0.04, group: 'Y', year: 2022 },
    { label: 'D', yi: 0.9, vi: 0.04, group: 'Y', year: 2023 },
  ];
  const sub = subgroupAnalysis(studies);
  assert.equal(sub.subgroups.length, 2);
  assert.ok(sub.qBetween > 5);
  const reg = metaRegression(studies, 'year');
  assert.ok(reg.slope > 0);
  const hk = hartungKnapp(studies, sub.overall);
  assert.ok(hk.upper > hk.lower);
  const tf = trimAndFill(studies);
  assert.ok(tf.filled >= 0);
});

test('consistency checker finds mixed usage', () => {
  const issues = consistencyCheck(
    'Children were randomized and randomised. The WHO and WHO guidance. p < 0.05 and P = 0.03. Figure 1 and Fig. 2.',
  );
  const types = issues.map((i) => i.type);
  assert.ok(types.includes('spelling'));
  assert.ok(types.includes('abbreviation'));
  assert.ok(types.includes('pvalue'));
  assert.ok(types.includes('figure'));
});

test('search translation maps field tags', () => {
  const out = translateSearch('diarrhea[MeSH Terms] AND zinc[Title/Abstract]');
  assert.ok(out.embase.includes('/exp'));
  assert.ok(out.embase.includes(':ti,ab'));
  assert.ok(out.scopus.includes('TITLE-ABS-KEY'));
});

test('sample sizes: known values', () => {
  assert.equal(sampleCorrelation(0.3), 85); // standard table value
  assert.ok(sampleDiagnostic({ sensitivity: 0.9, prevalence: 0.1, precision: 0.1 }) > 300);
  const cluster = clusterInflate(100, 20, 0.05);
  assert.ok(Math.abs(cluster.deff - 1.95) < 0.001);
  assert.ok(sampleNonInferiority({ pControl: 0.1, margin: 0.05 }) > 400);
});

import { similarityReport, reportToText } from './similarityReport.js';

test('similarity report: index, sources, filters', () => {
  const source = 'zinc supplementation reduces the duration of childhood diarrhoea episodes significantly';
  const draft = `Introduction text here. ${source} and more original words follow after that.`;
  const report = similarityReport(draft, [{ name: 'Paper A', text: source }]);
  assert.ok(report.index > 30);
  assert.equal(report.perSource[0].name, 'Paper A');
  assert.ok(report.segments.some((s) => s.source === 0));
  const quoted = similarityReport(`He said "${source}" today ok.`, [{ name: 'A', text: source }], { excludeQuotes: true });
  assert.ok(quoted.index < report.index);
  assert.ok(reportToText(report).includes('not a plagiarism verdict'));
});

import { riskDifferenceEffect, remlTau2, dtaMeta, trialSequential, networkMeta } from './meta3.js';

test('risk difference and REML', () => {
  const rd = riskDifferenceEffect({ a: 10, n1: 100, c: 20, n2: 100 });
  assert.ok(Math.abs(rd.yi - (-0.1)) < 1e-9);
  const studies = [
    { label: 'A', yi: 0, vi: 0.04 }, { label: 'B', yi: 0.5, vi: 0.04 },
    { label: 'C', yi: 0.1, vi: 0.04 }, { label: 'D', yi: 0.6, vi: 0.04 },
  ];
  const tau2 = remlTau2(studies);
  assert.ok(tau2 > 0.01 && tau2 < 0.2);
});

test('DTA pooling', () => {
  const result = dtaMeta([
    { label: 'A', tp: 80, fn: 20, fp: 10, tn: 90 },
    { label: 'B', tp: 45, fn: 5, fp: 8, tn: 42 },
  ]);
  assert.ok(result.sensitivity.pooled > 0.8);
  assert.ok(result.specificity.pooled > 0.8);
  assert.ok(result.dor.pooled > 10);
});

test('TSA cumulative and RIS', () => {
  const studies = [
    { label: 'A', yi: 0.5, vi: 0.04, n: 200 },
    { label: 'B', yi: 0.4, vi: 0.04, n: 200 },
    { label: 'C', yi: 0.45, vi: 0.04, n: 200 },
  ];
  const tsa = trialSequential(studies);
  assert.equal(tsa.cumulative.length, 3);
  assert.ok(tsa.ris > 0);
  assert.ok(tsa.cumulative[2].z > 2);
});

test('network meta recovers ordering', () => {
  const result = networkMeta([
    { treat1: 'A', treat2: 'B', effect: 0.5, se: 0.1 },
    { treat1: 'A', treat2: 'C', effect: 0.2, se: 0.1 },
    { treat1: 'B', treat2: 'C', effect: -0.3, se: 0.1 },
  ]);
  assert.ok(Math.abs(result.effects.B.estimate - 0.5) < 0.01);
  assert.ok(Math.abs(result.effects.C.estimate - 0.2) < 0.01);
  assert.equal(result.pScores[0].treatment, 'B');
});

import { coxRegression, poissonRates, friedmanTest, repeatedMeasuresAnova, cohenKappa, icc } from './stats2.js';
import { findIdentifiers, deidentify, kAnonymity, xlsformToFields, transliterateArabic, arabicReference } from './round2.js';

test('Cox recovers protective effect', () => {
  const times = []; const events = []; const treated = [];
  for (let i = 0; i < 100; i += 1) {
    times.push(5 + (i % 10)); events.push(1); treated.push(0);
    times.push(8 + (i % 10)); events.push(i % 2); treated.push(1);
  }
  const result = coxRegression(times, events, [treated]);
  assert.ok(result.coefficients[0].hazardRatio < 0.6);
});

test('Poisson, Friedman, RM-ANOVA, kappa, ICC', () => {
  assert.ok(Math.abs(poissonRates(20, 1000, 10, 1000).irr - 2) < 1e-9);
  const matrix = [[1, 2, 3], [2, 3, 4], [1, 3, 5], [2, 4, 6]];
  assert.ok(friedmanTest(matrix).p < 0.05);
  assert.ok(repeatedMeasuresAnova(matrix).p < 0.05);
  const kappa = cohenKappa(['a', 'a', 'b', 'b'], ['a', 'a', 'b', 'b']);
  assert.equal(kappa.kappa, 1);
  assert.ok(icc([[9, 9], [6, 6], [3, 3], [8, 8]]).icc > 0.99);
});

test('de-identification and k-anonymity', () => {
  const dataset = {
    fields: [
      { name: 'patient_name', type: 'text' }, { name: 'dob', type: 'date' },
      { name: 'sex', type: 'single' }, { name: 'weight', type: 'number' },
    ],
    records: [
      { patient_name: 'A', dob: '2020-01-01', sex: 'M', weight: 15 },
      { patient_name: 'B', dob: '2019-01-01', sex: 'M', weight: 16 },
    ],
  };
  assert.ok(findIdentifiers(dataset).some((f) => f.field === 'patient_name'));
  const clean = deidentify(dataset, { dropFields: ['patient_name'], dobField: 'dob', referenceYear: 2026 });
  assert.equal(clean.records[0].values.age_years, 6);
  assert.ok(clean.records[0].values.study_id);
  assert.ok(clean.records[0].id);
  assert.equal(kAnonymity(clean, ['sex']).k, 2);
});

test('XLSForm and Arabic references', () => {
  const fields = xlsformToFields([
    { type: 'text', name: 'name', label: 'Name', required: 'yes' },
    { type: 'select_one sex_list', name: 'sex', label: 'Sex' },
    { type: 'begin_group', name: 'g', label: 'G' },
  ]);
  assert.equal(fields.length, 2);
  assert.equal(fields[1].type, 'single');
  assert.equal(transliterateArabic('صحة الأطفال'), "Sha alatfal");
  assert.ok(arabicReference({ author: 'محمد', year: 2024, title: 'دراسة', translation: 'A study' })
    .includes('[A study]'));
});
