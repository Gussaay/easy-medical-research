// A proposal whose intervention goes to health centres and their staff, from the idea to the document
// (test of the proposal writer, 24 Dec 2026). The words are made up.
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applySuggestion, calcFor, chainState, clusterWords, confirmStep, consentForm, dataForm, datesIn, fieldWork, fileName, forgetsClusters, fullProposal, gapText, guessesIn, measureFor, mismatches, needs, newProposal,
  openPoints, openStep, readSuggestion, searchFrom, setFields, settle, stepPrompt, stepsOf, suggestDesign, widerSearches, withChain, staleWords,
} from './proposalchain.js';
import { sampleSentence, sampleHeadline } from './samplesentence.js';
import { endMonth } from './proposal.js';

// A timeline never starts before today, so these studies of 2027 are read in December 2026.
mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 24, 12) });

const papers = [
  { id: 'a', projectId: 'p', title: 'Referral advice in one state', authors: [{ family: 'Al Fadil' }, { family: 'B' }], year: 2003, abstract: 'Only 56% of children who needed urgent referral reached hospital in the state, and 44.5% came back for follow-up as they had been told to do.' },
  { id: 'b', projectId: 'p', title: 'Mentoring in rural health centres', authors: [{ family: 'Magge' }, { family: 'C' }], year: 2015, abstract: 'Twelve months of mentoring raised correct classification from 56.0% to 91.5% in 21 health centres, with a strong effect of the individual nurse.' },
  { id: 'c', projectId: 'p', title: 'Factors that affect implementation', authors: [{ family: 'Pandya' }], year: 2018, abstract: 'Managers described weak supervision, staff shortages and poor supply of medicines as the main health system factors that affect implementation.' },
];
const parts = { P: 'IMCI-trained health workers in primary health care centres', I: 'structured on-site IMCI clinical mentorship', C: 'routine supportive supervision only', O: 'correct case management of sick children aged 2-59 months' };
function walk(own = {}) {
  let x = openStep(withChain(newProposal({ id: 'q', projectId: 'p', now: Date.UTC(2026, 11, 24) }), { name: 'Effect of mentorship (proposal test)' }), 'idea');
  const give = { question: parts, known: { known: 'Mentoring raised correct classification [1]. Weak supervision was described [2].' }, gap: { gap: 'It is not known whether it works here.' },
    design: { setting: 'Health centres of one state, July 2027 to January 2028', given: 'One visit a month for 6 months.', collect: 'Trained observers will watch each visit.' }, ...own };
  for (const step of stepsOf(x)) {
    if (step.id === 'document') break;
    x = openStep(x, step.id, papers);
    if (give[step.id]) x = setFields(x, give[step.id], papers);
    if (step.id === 'sample') x = settle({ ...x, sampleSizeText: sampleSentence({ kind: calcFor(x.chain.f), measure: measureFor(x.chain.f), p1: 30, p2: 50, clusterSize: 10, icc: 0.1, dropout: 10 }, clusterWords(x.chain.f)).text }, papers);
    assert.deepEqual(needs(step.id, x, papers), [], step.id);
    x = confirmStep(x, step.id, papers);
  }
  return { ...x, litRefs: ['1. Magge M. Mentoring in rural health centres. 2015.', '2. Pandya H. Factors that affect implementation. 2018.'] };
}

test('an intervention given to staff or places makes a cluster trial, and everything follows it', () => {
  const x = walk(); const f = x.chain.f;
  assert.equal(f.idea, 'Effect of mentorship');
  assert.equal(f.design, 'crct');
  assert.match(f.unit, /health centres/);
  assert.match(f.sampling, /centres will be randomised/);
  assert.equal(calcFor(f), 'cluster2');
  assert.match(x.sampleSizeText, /20 health centres per arm/);
  assert.deepEqual(f.vars.slice(0, 2).map((v) => v.role), ['id', 'id']);
  assert.match(f.analysis, /mixed-effects logistic regression that has a random effect for the health centre/);
  assert.doesNotMatch(f.analysis, /chi-square|t test/i);
  const doc = fullProposal(x, [], { papers });
  assert.doesNotMatch(doc, /participants[^.]{0,40}allocated at random|side effects/i);
  assert.match(doc, /SPIRIT/); assert.match(doc, /CONSORT extension for cluster trials/);
  assert.match(doc, /\| Sample size \| 20 health centres per arm \(40 health centres\)[^|]*400 participants/);
  assert.equal(chainState(x, papers).all, true);
  assert.deepEqual(mismatches(x), []);
});

test('each kind of person has a form of their own', () => {
  const x = walk(); const all = consentForm(x);
  assert.equal(all.match(/### Agreement/g).length, 3);
  assert.match(all, /head of the health centre/i);
  assert.match(all, /because you work at this health centre/);
  assert.match(all, /Your job, your pay/);
  assert.match(all, /parent or guardian/);
  const recorded = consentForm({ ...x, chain: { ...x.chain, f: { ...x.chain.f, collect: '' } } }).match(/record: [^\n]*/g);
  assert.match(recorded[0], /years of work/); assert.doesNotMatch(recorded[0], /\barm\b/);
  assert.match(recorded[1], /sex of the child/); assert.doesNotMatch(recorded[1], /\barm\b|years of work|job of/);
  assert.match(all, /nothing new is being tested on your child/);
  assert.match(fullProposal(x, [], { papers }), /Appendix D\. Data collection form/);
  assert.match(x.chain.f.ethics, /head of each health centre/);
  assert.match(x.chain.f.ethics, /will not be used to judge/);
});

test('the design is suggested from what is given, and to whom', () => {
  const s = (I, P, q = 'does it improve care') => suggestDesign({ I, P, question: q, O: 'x' }).id;
  assert.equal(s('school hand washing programme', 'pupils in primary schools'), 'crct');
  assert.equal(s('training of midwives', 'midwives'), 'crct');
  assert.equal(s('zinc', 'children in a ward', 'does zinc reduce diarrhoea'), 'rct');
  assert.equal(s('amoxicillin 500 mg', 'patients at a health centre', 'does it reduce fever'), 'rct');
  assert.equal(suggestDesign({ I: 'training', P: 'nurses', question: 'factors associated with training' }).id, 'cross');
});

test('the check before download finds what does not agree', () => {
  let x = walk();
  x = setFields(x, { sampling: 'Participants will be allocated at random to one of two groups.', analysis: 'The outcome will be compared with the chi-square test.' }, papers);
  x = settle({ ...x, timeline: x.timeline.map((t, i) => (i > 1 ? { ...t, start: new Date(Date.UTC(2027, 7 + i, 1)).toISOString() } : t)), budget: [{ name: 'Visits', qty: 2, cost: 5 }] }, papers);
  x = { ...x, sections: { ...x.sections, background: 'Care is weak (Al Fadil et al., 2003). [DECIDE: which localities, how they are chosen, and who gives the permission to enter each of them before the work starts]', methods: `${x.sections.methods}\n\nWe will report it with CONSORT.` } };
  const said = openPoints(x, papers).map((o) => o.en).join('\n');
  for (const want of [/\[DECIDE: which localities/, /people are allocated one by one/, /does not take the health centres into account/, /place and time say Jul 2027 to Jan 2028/, /currency/]) assert.match(said, want);
  assert.ok(forgetsClusters('chi-square test') && !forgetsClusters('GEE with exchangeable correlation'));
  assert.match(mismatches(setFields(x, { design: 'cross' }, papers)).map((o) => o.en).join(), /random allocation, but the design is a cross-sectional/);
});

test('the timeline starts from the months given for the place, and a month is one month', () => {
  const x = walk();
  assert.deepEqual(datesIn('X, July 2027 to January 2028'), { from: 2027 * 12 + 6, to: 2028 * 12 });
  assert.deepEqual(datesIn('March to August 2027'), { from: 2027 * 12 + 2, to: 2027 * 12 + 7 });
  assert.equal(datesIn('We may start in one ward'), null);
  assert.deepEqual(fieldWork(x.timeline), { from: 2027 * 12 + 6, to: 2028 * 12 });
  const doc = fullProposal(x, [], { papers });
  assert.match(doc, /\| Recruitment & data collection \| 7 \| Jul 2027 \| Jan 2028 \|/);
  assert.match(doc, /\| Ethics approval \| 1 \| Jun 2027 \| Jun 2027 \|/);
  assert.equal(endMonth({ start: '2027-04-01T12:00:00Z', months: 1 }).getUTCMonth(), 3);
  // Moved by hand, it stays.
  const mine = settle({ ...x, timeline: x.timeline.map((t, i) => (i ? t : { ...t, months: 3 })) }, papers);
  assert.equal(setFields(mine, { setting: 'Elsewhere, May to June 2029' }, papers).timeline[0].months, 3);
});

test('one numbering through the document, by first use, and nothing cited under Also read', () => {
  let x = walk();
  x = { ...x, sections: { ...x.sections, background: 'Only 56% reached hospital (Al Fadil et al., 2003).' } };
  const doc = fullProposal(x, [], { papers });
  assert.match(doc, /Only 56% reached hospital \[1\]\./);
  assert.match(doc, /classification \[2\]\. Weak supervision was described \[3\]/);
  assert.match(doc, /\n1\. Al Fadil/); assert.doesNotMatch(doc, /Also read/);
});

test('the gap keeps its evidence, and the claim check stands before the download', () => {
  const got = readSuggestion('gap', { options: [{ text: 'No trial has compared mentorship with supervision (Pandya, 2018).', why: 'Mentoring raised classification but without a random comparison.', papers: [2, 3] }] }, papers);
  const gap = gapText(got.options[0], papers);
  assert.match(gap, /^No trial has compared mentorship with supervision\.\n\nMentoring raised .*\(Magge et al\., 2015; Pandya, 2018\)\.$/);
  const x = walk({ known: { known: 'No study has been done in this state [1]. Mentoring raised correct classification to 95% [1].' } });
  const said = openPoints(x, papers).filter((o) => o.claim).map((o) => o.en);
  assert.equal(said.length, 2); assert.match(said[0], /cited for what is missing/); assert.match(said[1], /^95 is not in/);
});

test('guesses in brackets stop at the question, and an accepted question stays put', () => {
  let x = openStep(withChain(newProposal({ id: 'q', projectId: 'p' })), 'question');
  x = applySuggestion(x, { P: 'health workers in [one state]', I: 'mentorship', C: '', O: 'correct care', question: 'Does mentorship improve correct care?', title: 'Mentorship and care' }, papers);
  assert.deepEqual(guessesIn(x.chain.f), ['[one state]']);
  assert.match(needs('question', x, papers)[0].en, /\[one state\]/);
  assert.equal(x.chain.f.question, 'Does mentorship improve correct care?');
  x = setFields(x, { P: 'nurses' }, papers);
  assert.equal(x.chain.f.question, 'Does mentorship improve correct care?');
  assert.match(staleWords(x).question, /^Among nurses, does mentorship change correct care/);
  x = setFields(x, { question: staleWords(x).question, title: staleWords(x).title }, papers);
  assert.deepEqual(staleWords(x), {});
  x = setFields(x, { question: 'My own question?' }, papers);
  assert.equal(setFields(x, { P: 'midwives' }, papers).chain.f.question, 'My own question?');
});

test('the AI drafts the timeline and the lines of the budget, with no invented cost', () => {
  const x = walk();
  assert.match(stepPrompt('plan', x, papers), /"timeline"[^]*"budget"/);
  const got = readSuggestion('plan', { ethics: 'E.', timeline: [{ name: 'Ethics approval', months: 2 }, { name: 'Mentorship visits', months: 7 }, { name: 'Analysis', months: 2 }], budget: [{ name: 'Mentor visits', qty: 120, cost: 999 }] }, papers, x.chain.f);
  const y = applySuggestion(x, got, papers);
  assert.deepEqual(fieldWork(y.timeline), { from: 2027 * 12 + 6, to: 2028 * 12 });
  assert.deepEqual(y.budget, [{ name: 'Mentor visits', qty: 120, cost: 0 }]);
  assert.match(openPoints(y, papers).map((o) => o.en).join(), /1 budget item has no cost yet/);
  const kept = readSuggestion('measures', { vars: [{ name: 'Correct care', role: 'outcome', type: 'yesno' }], analysis: 'Chi-square test.' }, papers, x.chain.f);
  assert.equal(kept.analysis, undefined); assert.equal(kept.vars.length, 3);
});

test('search words are short concepts, and a wider search is ready', () => {
  assert.equal(searchFrom(parts), 'IMCI AND mentorship');
  assert.equal(searchFrom({ P: 'pregnant women', O: 'prevalence of anaemia' }), 'anaemia AND pregnant women');
  // The same subjects by their other names first, then fewer words.
  const ment = '(mentorship OR mentoring OR mentors OR "supportive supervision")'; const imci = '(IMCI OR IMNCI OR "integrated management of childhood illness")';
  assert.deepEqual(widerSearches('IMCI AND mentorship AND quality'), [`${imci} AND ${ment} AND quality`, `${imci} AND ${ment}`, imci]);
  assert.match(widerSearches('IMNCI AND mentorship')[0], /^\(IMNCI OR IMCI OR .*AND \(mentorship OR mentoring/);
  assert.deepEqual(widerSearches('zinc AND weight gain'), ['zinc']);
});

test('small things: options, file names, money', () => {
  const x = walk();
  assert.match(dataForm(x), /☐ Medical assistant   ☐ Nurse   ☐ Doctor/);
  assert.match(dataForm(x), /☐ Male   ☐ Female/);
  assert.equal(fileName('Effectiveness of clinical mentorship on the quality of case management of children'), 'Effectiveness-of-clinical-mentorship-on-the-quality-of-case');
  const doc = fullProposal({ ...x, currency: 'USD', budget: [{ name: 'Visits', qty: 120, cost: 60 }] }, [], { papers });
  assert.match(doc, /\| Budget \| USD 7,200 \|/); assert.match(doc, /Unit cost \(USD\)/);
  assert.equal(sampleHeadline('The main outcome is a proportion. With 10 children in each, 20 centres per arm (40 centres, 400 observed children) will be enrolled.'), 'With 10 children in each, 20 centres per arm (40 centres, 400 observed children) will be enrolled');
});
