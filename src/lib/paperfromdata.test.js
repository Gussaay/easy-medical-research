// The way from a proposal to its results (report of 25 Dec 2026, P1 to P7): made-up data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { geeRegression, jointP } from './gee.js';
import { matchColumns, studyRoles } from './studyroles.js';
import { outcomePlan, runAll, runAnalysis } from './analysisplus.js';
import { suggestPlan } from './quality.js';
import { inferField } from './datacollection.js';
import { choicesOf, datasetFromRows, fillForm, filesFor, openFirst } from './projectdata.js';
import { significanceCorrections } from './resultscheck.js';
import { rCodeFor } from './rcode.js';

const rnd = (i) => { const x = Math.sin(i * 12.9898) * 43758.5453; return x - Math.floor(x); };
const near = (a, b, e = 1e-5) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);

test('P3: the model for grouped records gives the numbers of statsmodels (GEE, exchangeable, bias reduced)', () => {
  const rows = []; let i = 0;
  for (let g = 0; g < 12; g += 1) {
    const u = (rnd(1000 + g) - 0.5) * 2.4;
    for (let j = 0; j < 4 + (g % 6); j += 1) {
      i += 1; const age = Math.round(2 + rnd(i) * 57); const e = g % 2; const e2 = Math.floor(rnd(i + 500) * 3);
      rows.push([g, e, age, e2, Number(rnd(i + 2000) < 1 / (1 + Math.exp(0.3 - 0.5 * e - u - 0.01 * age))), Math.round((50 + 4 * e + 6 * u + 0.1 * age + 8 * (rnd(i + 3000) - 0.5)) * 10) / 10]);
    }
  }
  const c = (k) => rows.map((r) => r[k]);
  const X = [c(1), c(2), c(3).map((v) => Number(v === 1)), c(3).map((v) => Number(v === 2))];
  const logit = geeRegression(c(4), X, ['e', 'age', 'b1', 'b2'], c(0), { logistic: true });
  [-0.524313, 0.915001, 0.020882, -0.708156, -0.691403].forEach((v, k) => near(logit.terms[k].coef, v));
  [0.572722, 0.7387, 0.011902, 0.397527, 0.454734].forEach((v, k) => near(logit.terms[k].se, v));
  [0.390389, 0.255392, 0.122787, 0.118052, 0.172201].forEach((v, k) => near(logit.terms[k].p, v));
  near(logit.icc, 0.18497); near(jointP(logit, 3, 4), 0.178598);
  const line = geeRegression(c(5), X, ['e', 'age', 'b1', 'b2'], c(0));
  [47.728118, 6.184217, 0.11524, 0.365838, -1.387933].forEach((v, k) => near(line.terms[k].coef, v));
  [2.04696, 2.673674, 0.016888, 0.582384, 0.804386].forEach((v, k) => near(line.terms[k].se, v));
  near(line.icc, 0.666732); near(jointP(line, 3, 4), 0.005794);
});

test('P3: too few groups, or none that repeat, is said and not computed', () => {
  assert.throws(() => geeRegression([1, 0, 1, 0], [[1, 2, 3, 4]], ['x'], [1, 1, 2, 2], { logistic: true }), /too few/);
  assert.throws(() => geeRegression([1, 0, 1, 0, 1], [[1, 2, 3, 4, 5]], ['x'], [1, 2, 3, 4, 5]), /group of its own/);
});

// 30 schools, some with a programme; whether a pupil washes hands well has two parts.
const ROWS = (() => {
  const out = [];
  for (let c = 0; c < 30; c += 1) {
    const u = (rnd(900 + c) - 0.5) * 3; const m = c % 2;
    for (let k = 0; k < 9; k += 1) {
      const i = out.length + 1; const ok = rnd(i) < 1 / (1 + Math.exp(-(0.2 + 0.7 * m + u)));
      out.push({ school_id: `S${c + 1}`, region: ['North', 'South', 'East'][c % 3], hygiene_programme: m ? 'yes' : 'no', hygiene_sessions: m ? 1 + Math.floor(rnd(c + 33) * 5) : 0, pupil_age: 6 + Math.floor(rnd(i + 80) * 7), pupil_sex: rnd(i + 77) < 0.5 ? 'Boy' : 'Girl', correct_soap_use: ok || rnd(i + 4000) < 0.4 ? 'yes' : 'no', correct_drying: ok || rnd(i + 5000) < 0.45 ? 'yes' : 'no', correct_handwashing: ok ? 'yes' : 'no' });
    }
  }
  return out;
})();
const DATA = datasetFromRows('pupils', ROWS);
const PROPOSAL = { chain: { f: { design: 'cross', P: 'school pupils', I: 'hygiene programme', O: 'correct soap use, drying and handwashing', vars: [
  { name: 'School ID', role: 'id', type: 'text' }, { name: 'Correct soap use, drying and handwashing', role: 'outcome', type: 'yesno' }, { name: 'Hygiene programme', role: 'exposure', type: 'yesno' },
  { name: 'Sessions of the hygiene programme', role: 'confounder', type: 'number' }, { name: 'Age of the pupil', role: 'confounder', type: 'number' }, { name: 'Region', role: 'confounder', type: 'choice', options: 'North, South, East' }] } } };
const ROLES = studyRoles(DATA, PROPOSAL);

test('P2: outcome, exposure and groups come from the proposal; a measure of the exposure is not adjusted for', () => {
  assert.equal(ROLES.outcome, 'correct_handwashing');
  assert.equal(ROLES.exposure, 'hygiene_programme');
  assert.equal(ROLES.cluster, 'school_id');
  assert.deepEqual([...ROLES.adjust].sort(), ['pupil_age', 'region']);
  assert.ok(ROLES.sameAsExposure.includes('hygiene_sessions'));
  assert.equal(studyRoles(DATA, PROPOSAL, { outcome: 'correct_drying' }).outcome, 'correct_drying', 'what the person picks wins');
  assert.equal(studyRoles(DATA, PROPOSAL, { cluster: '' }).cluster, '', 'records said to be separate stay separate');
});

test('P2: a file with no proposal keeps its own guess, with no main exposure', () => {
  const r = studyRoles(DATA, null);
  assert.deepEqual([r.outcome, r.exposure, r.fromProposal], ['', '', false]);
});

test('P3, P4: the main test is first, from the model that knows the schools, and is not Holm-corrected', () => {
  const all = runAll(DATA, ROLES.outcome, ROLES);
  const [main, ...rest] = all.rows;
  assert.equal(main.field.name, 'hygiene_programme');
  assert.ok(main.primary && main.p === main.holmP);
  assert.match(main.test, /GEE/);
  assert.ok(main.p > main.simpleP, 'counting every pupil as separate makes the p value too small');
  assert.match(main.direction, /30 schools/);
  assert.ok(rest.every((r) => !r.primary && (!Number.isFinite(r.p) || r.holmP >= r.p)));
  assert.ok(all.model && all.model.spec.predictors[0] === 'hygiene_programme' && all.model.spec.cluster === 'school_id');
  assert.ok(!all.rows.some((r) => r.field.name === 'school_id'), 'the number of a school is not tested');
});

test('P4: with no main exposure every test is one of the family, as before', () => {
  const all = runAll(DATA, 'correct_handwashing', { cluster: '' });
  assert.ok(all.rows.every((r) => !r.primary && r.simpleP === undefined));
  assert.equal(all.model, undefined);
});

test('P5: the parts of the outcome are not tested against it, and the exposure is never taken for one', () => {
  const names = outcomePlan(DATA, ROLES.outcome, ROLES);
  assert.deepEqual(names.skipped.map((s) => s.field.name).filter((n) => /^correct/.test(n)).sort(), ['correct_drying', 'correct_soap_use']);
  assert.ok(names.plan.some((s) => s.field.name === 'hygiene_programme'));
  // Weak agreement (a part most people have) is still a part: nobody without it has the outcome.
  const rows = Array.from({ length: 200 }, (_, i) => ({ correct_assessment: i < 170 ? 'Yes' : 'No', correct_care: i < 60 ? 'Yes' : 'No', ward: i % 2 ? 'A' : 'B' }));
  assert.deepEqual(outcomePlan(datasetFromRows('x', rows), 'correct_care').plan.map((s) => s.field.name), ['ward']);
});

test('P3: the plan offers the model with the exposure in it, for grouped records; nothing is planned from an empty form', () => {
  const step = suggestPlan(DATA.fields, DATA.records, ROLES.outcome, ROLES).find((s) => s.run?.test === 'logistic');
  assert.equal(step.run.predictors[0], 'hygiene_programme');
  assert.equal(step.run.cluster, 'school_id');
  assert.match(step.detail, /30 schools.*multilevel/);
  assert.deepEqual(suggestPlan(DATA.fields, [], ROLES.outcome, ROLES), []);
  const out = runAnalysis(DATA, { test: 'logistic', varA: step.run.a, predictors: step.run.predictors, cluster: 'school_id' });
  assert.equal(out.clusters, 30);
  assert.match(rCodeFor({ test: 'logistic', varA: step.run.a, predictors: step.run.predictors, cluster: 'school_id', levels: ['No', 'Yes'] }), /geeglm[\s\S]*glmer[\s\S]*\(1 \| school_id\)/);
});

test('P3: a paper that calls the simple p value significant is corrected with the grouped one', () => {
  const row = { field: { name: 'hygiene_programme', label: 'hygiene programme' }, spec: { cluster: 'school_id' }, primary: true, p: 0.15, holmP: 0.15, simpleP: 0.041, clusters: 30, adjusted: '' };
  const [c] = significanceCorrections([row], [], DATA, 'correct_handwashing');
  assert.match(c.sentence, /not statistically significant once the analysis takes into account that the records come from 30 schools \(p = 0\.150\)/);
  assert.ok(c.written.includes('0.041'));
  assert.deepEqual(significanceCorrections([{ ...row, p: 0.03, holmP: 0.03 }], [], DATA, 'correct_handwashing'), []);
});

test('P1: the file with records opens, not the empty form beside it; other projects stay apart', () => {
  const list = [{ id: 'form', projectId: 'a', records: [] }, { id: 'full', projectId: 'a', records: [1] }, { id: 'other', projectId: 'b', records: [1] }, { id: 'loose', records: [] }];
  const files = filesFor('a', list, [{ id: 'a', dataId: 'form' }, { id: 'b' }]);
  assert.deepEqual(files.mine.map((d) => d.id), ['form', 'full', 'loose']);
  assert.deepEqual(files.others.map((d) => d.id), ['other']);
  assert.equal(openFirst(files.mine).id, 'full');
  assert.equal(openFirst(list, 'form').id, 'full');
  assert.equal(openFirst([list[0], list[2]], 'form').id, 'form', 'never the file of another project');
  assert.equal(openFirst([]), null);
});

test('P6: an import fills the form of the proposal, with its names, types and choices', () => {
  const form = { id: 'f', name: 'Study', projectId: 'a', records: [], fields: [
    { name: 'school_id', label: 'School ID', type: 'text' }, { name: 'correct_handwashing_all', label: 'Correct handwashing', type: 'yesno' }, { name: 'hygiene_programme', label: 'Hygiene programme', type: 'yesno' },
    { name: 'region', label: 'Region', type: 'choice', options: ['North', 'South', 'East', 'West'] }, { name: 'mothers_schooling', label: 'Schooling of the mother', type: 'choice', options: ['None', 'Primary'] }] };
  const into = fillForm(form, datasetFromRows('file', ROWS.map((r) => ({ ...r, region: r.region.toLowerCase(), hygiene_programme: r.hygiene_programme === 'yes' ? 1 : 0 }))));
  assert.equal(into.dataset.id, 'f');
  assert.equal(into.dataset.records.length, ROWS.length);
  assert.equal(into.filled, 4);
  assert.deepEqual(into.empty, ['Schooling of the mother']);
  assert.deepEqual(into.dataset.fields.find((f) => f.name === 'region').options, ['North', 'South', 'East', 'West']);
  const first = into.dataset.records[0].values;
  assert.deepEqual([first.region, first.hygiene_programme], ['North', 'No']);
  assert.ok(into.dataset.fields.some((f) => f.name === 'correct_soap_use'), 'other columns are kept');
  assert.equal(fillForm(form, datasetFromRows('else', ROWS.map((_, i) => ({ price: i, colour: 'red' })))), null);
});

test('P6: yes/no and counts are read as what they are; the choices of a proposal are carried', () => {
  const many = (vals) => Array.from({ length: 24 }, (_, i) => vals[i % vals.length]);
  assert.equal(inferField('mentored', many(['yes', 'NO'])).type, 'yesno');
  assert.equal(inferField('Number of visits', many([0, 1, 2, 3])).type, 'number');
  assert.equal(inferField('age group', many([1, 2, 3])).type, 'choice');
  assert.equal(inferField('parity code', many([1, 2, 3])).type, 'choice');
  assert.deepEqual(choicesOf({ type: 'choice', options: 'Nurse, Doctor' }), ['Nurse', 'Doctor']);
  assert.deepEqual(choicesOf({ type: 'choice', how: 'One of: Khartoum, Gezira, Kassala' }), ['Khartoum', 'Gezira', 'Kassala']);
  assert.deepEqual(choicesOf({ type: 'choice', how: 'Asked at the interview, by the same nurse who weighed the child that day' }), []);
});

test('columns are matched by what they say, a shared word counting less', () => {
  const m = matchColumns([{ name: 'Age of the pupil', type: 'number' }, { name: 'Sex of the pupil', type: 'choice' }], DATA);
  assert.deepEqual([m.get('Age of the pupil').name, m.get('Sex of the pupil').name], ['pupil_age', 'pupil_sex']);
});
