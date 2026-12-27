// The paper that starts from the proposal and the data, the tables and bold of the document, and the
// checks that used to misread a sentence. Everything here is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newProposal, openStep, setFields, withChain } from './proposalchain.js';
import { changeLayout, chaptersFor, fillEmpty, renumberChapters, resultsDraft, seedPaper } from './paperseed.js';
import { normalizeDataset } from './datacollection.js';
import { runAll } from './analysisplus.js';
import { studyRoles } from './studyroles.js';
import { boldPieces, isTableRule, withoutBold } from './tables.js';
import { toParagraphs } from './tracked.js';
import { claimStrength } from './claimStrength.js';
import { uncitedClaims } from './citationHealth.js';
import { dropNeedlessCitationNeeded, dropSaidBlanks, guardItem } from './suggestguard.js';
import { compareResults, dataFacts, roundsTo, splitTables } from './resultscheck.js';

const papers = [
  { id: 'a', title: 'Reminders and clinic visits', authors: [{ family: 'Bello', given: 'A' }, { family: 'Osei', given: 'K' }], year: 2019, journal: 'Clinic J', projectId: 'x' },
  { id: 'b', title: 'Missed visits', authors: [{ family: 'Lund', given: 'P' }], year: 2021, journal: 'Health J', projectId: 'x' },
];
const proposal = () => {
  let p = withChain(newProposal({ id: 'p', projectId: 'x', title: 'Reminders and clinic visits' }));
  p = setFields(p, {
    P: 'adults with asthma', I: 'text reminders', C: 'no reminders', O: 'kept visits', design: 'cross-sectional', question: 'Are text reminders associated with kept visits?',
    why: 'Missed visits are common (Lund, 2021).', known: 'Reminders helped in one town (Bello and Osei, 2019).', gap: 'No study was done in rural clinics.',
    general: 'To assess whether reminders are associated with kept visits', ethics: 'Approval will be sought from [committee].',
  }, papers);
  for (const s of ['design', 'sample', 'measures', 'plan']) p = openStep(p, s, papers);
  return p;
};
const dataset = (name = 'Visits') => normalizeDataset({
  id: 'd', name, fields: [
    { name: 'reminder', label: 'Text reminders', type: 'yesno' }, { name: 'kept', label: 'Kept visits', type: 'yesno' }, { name: 'age', label: 'Age in years', type: 'number' },
  ],
  records: Array.from({ length: 120 }, (_, i) => ({ values: { reminder: i % 2 ? 'Yes' : 'No', kept: (i % 2 ? i % 5 !== 0 : i % 3 === 0) ? 'Yes' : 'No', age: 20 + ((i * 7) % 41) } })),
});

test('P8: the paper starts with the proposal and the results in their places', () => {
  const p = proposal(); const d = dataset();
  const s = seedPaper({ proposal: p, dataset: d, roles: studyRoles(d, p), papers, layout: 'article' });
  assert.deepEqual(s.chapters.map((c) => c.title), ['Introduction', 'Methods', 'Results', 'Discussion', 'Conclusion']);
  const [intro, methods, results, discussion] = s.chapters.map((c) => c.body);
  assert.match(intro, /Missed visits are common \[1\]/);
  assert.match(intro, /Reminders helped in one town \[2\]/);
  assert.match(s.references, /^1\. .*Missed visits/);
  assert.match(methods, /## Ethics\n\n\[Say what was done: [^\]]*Your plan said: Approval will be sought from \(committee\)\.\]/, 'a plan is never told as done');
  assert.match(methods, /one planned test, so its p value was not corrected/);
  assert.doesNotMatch(methods, /## Limitations/);
  assert.match(results, /The analysis included 120 records\./);
  assert.match(results, /Table 1\. .*\n\n\| Characteristic/);
  assert.match(discussion, /## Limitations\n\n\S/);
  assert.doesNotMatch(s.abstract, /\[1\]/);
  assert.doesNotMatch(results, /undefined|NaN|\n0\n|false|null/);
});

test('P8: simulated data are called that, and with no data there are no results', () => {
  const p = proposal(); const d = dataset('SIMULATED visits');
  const s = seedPaper({ proposal: p, dataset: d, roles: studyRoles(d, p), papers });
  assert.match(s.chapters[1].body, /^These data are simulated\./);
  assert.match(s.abstract, /These data are simulated/);
  const none = seedPaper({ proposal: p, papers });
  assert.equal(none.chapters[2].body, '');
  assert.doesNotMatch(none.abstract, /records/);
  assert.equal(resultsDraft(d, { outcome: '' }), null);
});

test('P8: only empty parts are filled, and a change of layout keeps every text', () => {
  const p = proposal();
  const seed = seedPaper({ proposal: p, papers });
  const now = { abstract: 'Mine', references: '', title: '', chapters: chaptersFor('article').map((c, i) => (i ? c : { ...c, body: 'My own words.' })) };
  const next = fillEmpty(now, seed);
  assert.equal(next.abstract, 'Mine');
  assert.equal(next.chapters[0].body, 'My own words.');
  assert.ok(next.filled.includes('Methods') && !next.filled.includes('Introduction'));
  const thesis = chaptersFor('thesis').map((c, i) => ({ ...c, body: `text ${i}` }));
  const art = changeLayout('article', thesis);
  assert.deepEqual(thesis.map((c) => c.body).sort(), art.map((c) => c.body).filter(Boolean).sort());
  assert.equal(art[1].body, 'text 2');
});

test('P9: numbers of chapters follow, table dashes are no row, bold is bold', () => {
  const names = (x) => renumberChapters(x.map((title) => ({ title }))).map((c) => c.title);
  assert.deepEqual(names(['Chapter 1: Introduction', 'Chapter 3: Methods', 'Annex', 'Chapter 4']), ['Chapter 1: Introduction', 'Chapter 2: Methods', 'Annex', 'Chapter 3']);
  assert.deepEqual(names(['1. Introduction', '3. Methods']), ['1. Introduction', '2. Methods']);
  assert.deepEqual(names(['Introduction', '2 sites']), ['Introduction', '2 sites']);
  assert.ok(isTableRule('|---|:---:|') && isTableRule('| --- | --- |') && !isTableRule('| -- a | b |') && !isTableRule('---'));
  assert.deepEqual(boldPieces('a **b c** d'), [{ text: 'a ', bold: false }, { text: 'b c', bold: true }, { text: ' d', bold: false }]);
  assert.equal(withoutBold('2 ** 3 and **x**'), '2 ** 3 and x');
  assert.ok(!toParagraphs('| A | B |\n|---|---|\n| 1 | 2 |').some((p) => /---/.test(typeof p === 'string' ? p : p.text || '')));
});

const fixOf = (s) => claimStrength([s])[0]?.fix.text ?? null;
test('P11: a softened sentence still reads, and nouns are left alone', () => {
  for (const s of ['Pneumonia and diarrhoea are the leading causes of death [3].', 'The common causes include malaria [2].', 'Similar results in Kenya were reported [4].', 'There were 40 laboratory-confirmed cases [2].', 'Malaria was confirmed by microscopy [2].']) assert.equal(fixOf(s), null, s);
  assert.equal(fixOf('Smoking causes cancer [3].'), 'Smoking is associated with cancer [3].');
  assert.equal(fixOf('Delay may lead to death [3].'), 'Delay may be associated with death [3].');
  assert.equal(fixOf('Training has led to better care [3].'), 'Training has been associated with better care [3].');
  assert.equal(fixOf('Most deaths are caused by infection [3].'), 'Most deaths are associated with infection [3].');
  assert.equal(fixOf('Training results in better care [3].'), 'Training is associated with better care [3].');
  assert.equal(fixOf('The trial proved to be useful [3].'), 'The trial appeared to be useful [3].');
});

test('P11: no "[citation needed]" on a sentence that cites a source', () => {
  assert.equal(dropNeedlessCitationNeeded('Visits are missed often [3] [citation needed].'), 'Visits are missed often [3].');
  assert.equal(dropNeedlessCitationNeeded('Visits are missed often (Lund, 2021). [citation needed]'), 'Visits are missed often (Lund, 2021). [citation needed]'.replace(' [citation needed]', ''));
  assert.equal(dropNeedlessCitationNeeded('Visits are missed often [citation needed].'), 'Visits are missed often [citation needed].');
  assert.equal(guardItem({ kind: 'replace', find: 'Visits are missed often [3].', replace: 'Visits are missed often [3] [citation needed].' }, { own: 'x', passage: 'Visits are missed often [3].' }), null);
  assert.equal(guardItem({ kind: 'add', after: 'Visits are missed often [3].', text: '[citation needed]' }, { own: 'x', passage: 'Visits are missed often [3].' }), null);
  assert.deepEqual(uncitedClaims({ title: 'Introduction', body: 'About 40% of all planned clinic visits are missed. [3] Clinics are few.' }), []);
  assert.equal(uncitedClaims({ title: 'Introduction', body: 'About 40% of all planned clinic visits are missed. Clinics are few.' }).length, 1);
});

test('P11: no blank for a guideline the methods name', () => {
  const own = 'It was reported with the STROBE checklist.';
  assert.equal(dropSaidBlanks('[Add if true: reported following STROBE]', own), '');
  assert.equal(dropSaidBlanks('[State the reporting guideline followed]', own), '');
  assert.equal(guardItem({ kind: 'add', text: '[Add if true: the study followed the STROBE statement]' }, { own }), null);
  assert.ok(guardItem({ kind: 'add', text: '[Add if true: reported following STROBE]' }, { own: 'This was a survey.' }));
});

test('P11: a figure is held against the right table, and 11.4 is not 11.5', () => {
  const fields = [{ name: 'years', label: 'Years of work', type: 'number' }, { name: 'age', label: 'Age in months', type: 'number' }];
  const records = Array.from({ length: 40 }, (_, i) => ({ values: { years: 2 + (i % 20), age: 10 + (i % 31) } }));
  const facts = dataFacts(fields, records);
  const mean = facts[0].mean; // 11.5
  assert.equal(mean, 11.5);
  assert.ok(roundsTo('11.5', 11.46) && !roundsTo('11.4', 11.5) && roundsTo('12', 11.6));
  const t = (y) => `Table 1. Characteristics\n\n| Characteristic | Value |\n|---|---|\n| Years of work, mean (SD) | ${y} (5.8) |\n\nTable 3. Exploratory tests\n\n| Variable | p |\n|---|---|\n| Years of work | 0.179 |`;
  const of = (text, name = 'years') => compareResults(text, facts).rows.find((r) => r.fact.name === name);
  assert.equal(of(t('11.5')).status, 'matches');
  assert.equal(of(t('11.4')).status, 'differs');
  assert.match(of(t('11.4')).sentence, /11\.4/, 'the row of Table 1, not of Table 3');
  assert.equal(of('The mean years of work was 11.4 (SD 5.8).').status, 'differs');
  assert.equal(of('The mean years of work was 11.5 (SD 5.8).').status, 'matches');
  assert.equal(splitTables(t('1')).rows.length, 2);
});

test('A variable the others determine is left out of the model by name, and the model is still made', () => {
  const d = dataset();
  d.fields.push({ name: 'region', label: 'Region', type: 'choice' });
  d.records.forEach((r, i) => { r.values.region = r.values.reminder === 'Yes' ? (i % 4 < 2 ? 'North' : 'East') : (i % 4 < 2 ? 'South' : 'West'); });
  const all = runAll(d, 'kept', { exposure: 'reminder', adjust: ['region', 'age'] });
  assert.deepEqual(all.model.tied, ['Region']);
  assert.match(all.model.direction, /Adjusted for age/);
  const r = resultsDraft(d, { outcome: 'kept', exposure: 'reminder', adjust: ['region', 'age'] });
  assert.match(r.results, /could not hold region, which the other variables already determine/);
});
