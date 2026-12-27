// The points of the report on 1.0.228 (27 Dec 2026). Made-up words, no real study.
import test from 'node:test';
import assert from 'node:assert/strict';
import { aboutChildren, groupUnit, isNested, participantsOf } from './proposalpeople.js';
import { consentForm, draftOf, searchFrom } from './proposalchain.js';
import { aboutChild, makeQuestions } from './questionnaire.js';
import { bareComparison, edgeOfChance, guardItem, honestDraft, neverSuggest, widens } from './suggestguard.js';
import { SEEDED_PROFILES, localProfile, paperFacts, prepareForJournal, rankProfiles, shapeAbstract, submissionCopy, tablesToKeep } from './journalProfiles.js';
import { definedBy, auditData, saidOnce, suggestPlan } from './quality.js';
import { outcomePlan, unlabelledCodes } from './analysisplus.js';
import { needsOwnCheck } from './fullreview.js';
import { whatChanges } from './passagefit.js';
import { homeKpis } from './homefacts.js';
import { presentAsDone } from './asdone.js';
import { suggestKeywords, checklistDraft } from './fixes.js';
import { compareResults } from './resultscheck.js';
import { LOCAL_JOURNALS } from './localJournals.js';

const F = { P: "health workers in a children's haemodialysis unit", O: 'adherence to hand hygiene', question: "How far do health workers adhere to hand hygiene in a children's haemodialysis unit?", design: 'cross', collect: 'A trained observer records each opportunity on a checklist.' };
const doc = (f) => ({ title: 'Hand hygiene', chain: { f } });

test('a study of health workers in a children’s unit asks nothing about a child', () => {
  assert.equal(aboutChildren(F), false);
  assert.deepEqual(participantsOf(F), ['worker']);
  assert.deepEqual(participantsOf({ ...F, P: 'nurses caring for sick children on dialysis' }), ['worker']);
  const { vars } = draftOf('measures', doc(F));
  assert.ok(!vars.some((x) => /child|^sex|^age/i.test(x.name)), vars.map((x) => x.name).join());
  assert.ok(vars.some((x) => x.name === 'Health worker number') && vars.some((x) => x.name === 'Observation number'));
  const form = consentForm(doc({ ...F, vars }));
  assert.doesNotMatch(form, /parent|guardian|child may|records of the place/i);
  assert.match(form, /work at this unit/); assert.match(form, /watch some of your work/);
  assert.equal(aboutChild(`Hand hygiene ${F.question}`, F.P), false);
  assert.ok(!makeQuestions({ vars, way: 'observe' }).some((q) => /child|parent|Have you had/i.test(q.ask)));
});
test('children who are really studied keep their forms', () => {
  assert.deepEqual(participantsOf({ P: 'health workers', O: 'correct assessment of sick children under five', question: '' }), ['worker', 'caregiver']);
  assert.deepEqual(participantsOf({ P: 'children under five in a paediatric ward', O: 'anaemia' }), ['caregiver']);
  assert.equal(aboutChild('Anaemia in school children'), true);
});
test('workers watched again and again in one unit are the clusters, not the unit', () => {
  assert.ok(isNested(F)); assert.equal(groupUnit(F).many, 'health workers');
  assert.equal(groupUnit({ ...F, P: 'health workers in health centres', question: '' }).many, 'health centres');
  assert.match(draftOf('measures', doc({ ...F, vars: draftOf('measures', doc(F)).vars })).analysis, /random effect for the health worker, because/);
});
test('objectives do not say the general one again, nor compare by age and sex of staff', () => {
  const a = draftOf('aims', doc(F));
  assert.notEqual(a.general, a.aims[0]); assert.match(a.aims[1], /job and years of work/);
  assert.match(draftOf('aims', doc({ P: 'children under five', O: 'prevalence of anaemia', design: 'cross' })).aims[1], /age and sex of the child/);
});
test('the search asks for the subject, not for adherence and caring', () => {
  assert.equal(searchFrom({ P: 'health workers caring for children', O: 'adherence to hand hygiene' }), 'hand hygiene AND health workers');
});
test('polish never tells a plan as done', () => {
  assert.equal(neverSuggest('Trained observers will watch each nurse and will fill in a form.', 'Trained observers watched each nurse and filled in a form.'), 'planned');
  assert.equal(neverSuggest('We will compare the shifts.', 'The shifts were compared.'), 'planned');
  assert.equal(neverSuggest('We will compare the shifts, and we will report it.', 'We will compare the shifts and report it.'), '');
});
test('what the found papers lack is never said of all research', () => {
  const was = 'None of the papers found for this proposal measured hand hygiene in dialysis units.';
  assert.equal(neverSuggest(was, 'Previous research has not measured hand hygiene in dialysis units, particularly in Sudan.'), 'scope');
  assert.equal(neverSuggest(was, 'None of the papers found measured hand hygiene in dialysis units.'), '');
  assert.ok(!widens('Two of the papers studied nurses.', 'Two papers studied nurses.'));
});

const PAPER = `Growth of infants in two towns

Abstract

Growth is slow in some infants. We aimed to measure growth in two towns. We weighed 60 infants. Zscores were worked out. Growth was slow in 20% of them. Feeding was linked to growth (OR 2.1, 95% CI 1.2 to 3.9). Infants need more visits.

Keywords: growth; infants

Introduction

Growth matters.

Methods

We weighed infants. Ethics approval was obtained.

Results

Table 1. Characteristics of the infants

Table 2. Colour of the houses

Table 3. Growth of infants by feeding

Discussion

It fits.

References

1. Lund A. Growth. J. 2020;1:1-2.`;

test('EMHJ is ranked, with its own headings, limits and the writing rules on the abstract', () => {
  const emhj = SEEDED_PROFILES.find((p) => p.id === 'emhj');
  assert.ok(rankProfiles(SEEDED_PROFILES, paperFacts(PAPER)).some((r) => r.profile.id === 'emhj' && r.score > 0));
  const { abstract } = prepareForJournal(PAPER, emhj);
  assert.match(abstract.shaped, /^Background: Growth is slow in some infants\.\nAims: We aimed to measure growth/);
  assert.match(abstract.shaped, /\nConclusion: /); assert.doesNotMatch(abstract.shaped, /Zscores/);
  const long = shapeAbstract(`Background: ${'One thing is known here. '.repeat(30)}Methods: ${'We did a thing there. '.repeat(30)}Results: Growth was slow in 20% of them. ${'Another was seen. '.repeat(20)}Conclusion: Infants need visits.`, emhj);
  assert.ok(long.words <= 250); for (const h of ['Background', 'Methods', 'Results', 'Conclusion']) assert.match(long.shaped, new RegExp(`(^|\\n)${h}: `));
  assert.match(long.shaped, /20% of them/);
});
test('the copy lists the keywords once and says which tables to keep', () => {
  const emhj = SEEDED_PROFILES.find((p) => p.id === 'emhj');
  const { copy } = submissionCopy(PAPER, emhj);
  assert.equal((copy.match(/^Keywords?\b/gim) || []).length, 1, copy);
  const { keep, total } = tablesToKeep(PAPER, 'Growth of infants in two towns', 2);
  assert.equal(total, 3); assert.deepEqual(keep.map((x) => x.slice(0, 7)), ['Table 1', 'Table 3']);
});
test('every regional journal can be prepared for, and what was not read is said', () => {
  for (const j of LOCAL_JOURNALS) { const p = localProfile(j); assert.ok(submissionCopy(PAPER, p).copy.length > 100); if (p.local) assert.match(p.notes[0], /not been read/); }
});
test('the same paper in two projects is no extra copy, a second record in one is', () => {
  const projects = [{ id: 'a' }, { id: 'b' }]; const r = (id, projectId, doi) => ({ id, projectId, doi, title: `Paper ${doi}` });
  const two = [r('1', 'a', '10/x'), r('2', 'b', '10/x'), r('3', 'b', '10/y')];
  assert.doesNotMatch(homeKpis({ projects, library: two }).papers.subEn, /extra/);
  assert.match(homeKpis({ projects, library: [...two, r('4', 'a', '10/x')] }).papers.subEn, /1 extra copy/);
  assert.match(homeKpis({ projects: [{ id: 'a' }], library: two }).papers.subEn, /1 extra copy/);
  assert.doesNotMatch(homeKpis({ projects, library: [r('5', null, '10/z')] }).papers.subEn, /extra/);
});
test('no uncited comparison and no borderline result told as a finding', () => {
  assert.ok(bareComparison('This is lower than that reported in other hospitals.'));
  assert.ok(!bareComparison('This is lower than that reported in Kenya [4].'));
  assert.equal(guardItem({ kind: 'add', text: 'This agrees with previous studies in the region.', type: 'content' }, { own: 'We studied nurses.' }), null);
  assert.match(edgeOfChance('Night shift was associated with lower odds (OR 0.45, p = 0.050).'), /edge of chance \(p = 0\.050\)/);
  assert.equal(edgeOfChance('Night shift was associated with lower odds (p = 0.004).'), 'Night shift was associated with lower odds (p = 0.004).');
  assert.equal(honestDraft('We found 40%. This is similar to other studies.'), 'We found 40%.');
});
test('checker words follow the paper: no chi-square beside GEE, item 12 found, no finished study when simulated', () => {
  const own = 'Statistical analysis\nGeneralised estimating equations (GEE) were used. These data are simulated.';
  assert.doesNotMatch(checklistDraft({ n: '12', section: 'methods' }, own).text, /chi-square/);
  assert.equal(guardItem({ kind: 'replace', find: 'Nurses are watched daily here.', replace: 'Nurses were watched daily here.', why: 'Use the past tense for a finished study' }, { own }), null);
  assert.deepEqual(suggestKeywords({ title: "Hand hygiene of health workers in a children's haemodialysis unit", abstract: 'Diarrhoea is common.' }).filter((x) => /Child|Diarr|Infant/.test(x)), []);
});
const cat = (name, label, extra = {}) => ({ name, label, type: 'choice', ...extra });
test('what defines the outcome is in no model, and what exists only after it is not tested', () => {
  assert.ok(definedBy({ label: 'Failure to thrive' }, { label: 'Weight at 29 January' })); assert.ok(!definedBy({ label: 'Failure to thrive' }, { label: 'Birth weight' }));
  const fields = [cat('done', 'Hand hygiene done'), cat('tech', 'Correct technique'), cat('consent', 'Consent'), cat('shift', 'Shift')];
  const records = Array.from({ length: 60 }, (_, i) => ({ values: { done: i % 2 ? 'Yes' : 'No', tech: i % 2 ? (i % 3 ? 'Yes' : 'No') : '', consent: 'Yes', shift: i % 5 < 2 ? 'Day' : 'Night' } }));
  const { plan } = outcomePlan({ fields, records }, 'done');
  assert.deepEqual(plan.map((s) => s.field.name), ['shift']);
  assert.ok(!suggestPlan(fields, records, 'done').some((s) => /Hand hygiene done × Correct|Consent/.test(s.step)));
});
test('one faulty code is one line', () => {
  const f = { ...cat('age', 'Age group', { options: ['1', '2'] }), valueLabels: [{ value: '1', label: 'Young' }, { value: '2', label: 'Old' }] };
  const records = ['1', '2', '1', '5'].map((age) => ({ values: { age } }));
  const codes = unlabelledCodes({ fields: [f], records });
  assert.equal(codes.length, 1); assert.equal(saidOnce(auditData([f], records).issues, codes).filter((x) => x.field).length, 0);
});
test('a number written another way is the same number', () => {
  assert.ok(!needsOwnCheck('There were 1,663 births and seven deaths.', 'There were 1663 births and 7 deaths.'));
  assert.deepEqual(whatChanges('There were 1,663 births in seven towns.', 'In 7 towns there were 1663 births.'), []);
  assert.ok(needsOwnCheck('There were 63 births.', 'There were 36 births.'));
});
test('who took part and how data came are told as done', () => {
  assert.equal(presentAsDone('Health workers who work in the unit are invited. An observer watches each one and records it on a checklist.'), 'Health workers who worked in the unit were invited. An observer watched each one and recorded it on a checklist.');
});
test('a share of one group is not set against the share of everyone', () => {
  const facts = [{ name: 's', label: 'Hygiene', kind: 'categorical', words: ['hygiene'], levelWords: [], levels: [{ value: 'Yes', count: 40, pct: 40 }, { value: 'No', count: 60, pct: 60 }] }];
  assert.notEqual(compareResults('Hygiene was done in 52% of those on the morning shift.', facts).rows[0].status, 'differs');
  assert.equal(compareResults('Hygiene was done in 52% of the observations.', facts).rows[0].status, 'differs');
});
