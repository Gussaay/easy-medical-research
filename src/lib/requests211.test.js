// The 17 requests of the v1.0.211 report (24 Dec 2026), on made-up text.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { correctText, guardItem, hasBlank, holdsTableCells, honestSummary, overclaims, putsBlankIn, renumbering, unsupportedClaims } from './suggestguard.js';
import { checkReply } from './fullreview.js';
import { tidySpacing } from './papertext.js';
import { countsIn } from './fixes.js';
import { prepareForJournal, shapeAbstract, submissionCopy, copySummaryLine } from './journalProfiles.js';
import { SEEDED_PROFILES } from './journalProfiles.data.js';
import { paperCounts } from './wordcount.js';
import { asksBeforeStart } from './aiconsent.js';
import { filesOf, withFile } from './projectfiles.js';
import { fillKnown, placeOf, readSection, withoutHoles } from './proposalfill.js';
import { claimFlags, mergeKept, ofThePapers, saysNoneAnywhere } from './proposalclaims.js';
import { strangerIn, withSynonyms } from './synonyms.js';
import { isIdName, isNested, measuresExposure } from './proposalpeople.js';
import { sampleSentence } from './samplesentence.js';
import { adjustsForExposure, applySuggestion, calcFor, confirmStep, coverLabels, draftOf, fullProposal, mainOutcome, newProposal, openStep, readSuggestion, setFields, settle, shorterSteps, staleWords, stepPrompt, timelineFrom, withChain } from './proposalchain.js';

mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 24, 12) });

const CORRECTION = { vars: ['feed'], written: ['0.012'], words: ['feeding'], sentence: 'This result was not statistically significant after Holm correction for 12 tests (p = 0.144).', why: 'Corrected for 12 tests.' };
const corrections = [CORRECTION];
const CLAIM = 'A significant association was found between growth and feeding (p = 0.012).';

test('E1: the abstract and the summary never call a result significant that the data do not hold up', () => {
  const hits = overclaims(`Sixty infants were weighed. ${CLAIM}`, corrections);
  assert.equal(hits.length, 1);
  const put = correctText(`Sixty infants were weighed. ${CLAIM} Screening is advised.`, corrections);
  assert.match(put.text, /No significant association remained after correction between growth and feeding \(p=0\.012, uncorrected\)\./); assert.equal(overclaims(put.text, corrections).length, 0);
  assert.match(put.text, /^Sixty infants were weighed\./); assert.match(put.text, /Screening is advised\.$/);
  // The AI left the sentence alone: the correction is made by the app.
  const out = checkReply(JSON.stringify({ summary: 'The abstract is clear. The edits add the Holm correction.', edits: [] }), CLAIM, 'k', '', { paper: CLAIM, corrections });
  assert.equal(out.items.length, 1); assert.equal(out.items[0].fromData, true); assert.match(out.items[0].replace, /after Holm/);
  assert.equal(out.summary, 'The abstract is clear.');
  assert.equal(honestSummary('I corrected the p value. Well written.'), 'Well written.');
});

test('E2: words with a blank in them are never put in, and never hung on another sentence', () => {
  assert.equal(hasBlank('It was [Add if true: random].'), true); assert.equal(hasBlank('As shown [3], [2-4, 7].'), false);
  assert.equal(putsBlankIn('from [place]', 'from [place] to'), false);
  const own = 'The infants were weighed weekly. Response rate and exclusions are not given.'.slice(0, 32);
  for (const s of ['The response rate was 100%.', 'There were no missing data (100% complete data).', 'All eligible infants approached were included.']) {
    const it = guardItem({ kind: 'add', text: s }, { own });
    assert.ok(hasBlank(it.text), s); assert.ok(it.ifTrue.length, s);
  }
  const r = guardItem({ kind: 'replace', find: 'The infants were weighed weekly.', replace: 'The infants were weighed weekly, with a 100% response rate.' }, { own });
  assert.equal(r.kind, 'add'); assert.equal(r.find, '');
  assert.deepEqual(unsupportedClaims('The response rate was 91%.', 'The response rate was 91%.'), []);
});

test('E6: one spacing rule, and no edit inside a table run into the text', () => {
  assert.equal(tidySpacing('Cities ;found that'), 'Cities; found that');
  assert.equal(tidySpacing('had stunting, .In the study'), 'had stunting. In the study');
  assert.equal(tidySpacing('greater than10 % of'), 'greater than 10% of');
  assert.equal(tidySpacing('p < .05, see www.site.Org and J.K. Smith, 1,500 (n = 3 )'), 'p < .05, see www.site.Org and J.K. Smith, 1,500 (n = 3)');
  assert.equal(holdsTableCells('Mean SD Mean SD 14.2 3.1 15.6 2.9 0.41 weight 7.1 2.0 the infants'), true);
  assert.equal(holdsTableCells('Of 60 infants, 23 (38%) were stunted and 12 (20%) were wasted at 6 months of age.'), false);
  assert.equal(guardItem({ kind: 'replace', find: 'Mean SD 14.2 3.1 15.6 2.9 0.41 7.1 2.0 weight', replace: 'x' }, { own: '' }), null);
});

test('E14: a new number for a table is said to be one, and a confidence interval names its figure', () => {
  assert.equal(renumbering('as Table 12 shows', 'as Table 13 shows'), 'Table 12 to Table 13');
  assert.equal(renumbering('as Table 12 shows', 'as shown in Table 12'), '');
  const it = guardItem({ kind: 'replace', find: 'Table 4 shows weights', replace: 'Table 5 shows the weights' }, { own: '' });
  assert.equal(it.renumbers, 'Table 4 to Table 5'); assert.equal(it.flag, 'numbers');
  const c = countsIn('Stunting was seen in 31 of 60 (51.7%) infants. Of these, 12/31 (38.7%) were girls.');
  assert.deepEqual(countsIn('Stunting was found in 31 infants (51.7%).').map((x) => [x.x, x.n]), [[31, 60]]);
  assert.deepEqual(countsIn('Wasting was found in 5 (50%).'), []);
  assert.deepEqual(c.map((x) => [x.x, x.n]), [[31, 60], [12, 31]]); assert.match(c[0].said, /Stunting/);
});

const PAPER = ['Growth of infants in a ward', 'Abstract', `Background: growth is slow. Results: ${CLAIM} Conclusion: feeding matters.`, 'Introduction', 'Infants grow slowly in wards. '.repeat(12), 'Methods', 'Sixty infants were weighed. '.repeat(10), 'Results', CLAIM, 'Discussion', 'Feeding should be measured. '.repeat(10), 'References', '1. A. J. 2019.'].join('\n');
const profile = SEEDED_PROFILES[0];

test('E1, E7, E15: the abstract for a journal is corrected, counts agree, and an unread limit is said', () => {
  const p = prepareForJournal(PAPER, profile, { corrections });
  assert.match(p.abstract.shaped, /significant association remained after correction/); assert.equal(p.abstract.corrected.length, 1);
  assert.equal(prepareForJournal(PAPER, profile).abstract.corrected.length, 0);
  const n = paperCounts(PAPER);
  const copy = submissionCopy(PAPER, profile, { corrections });
  assert.ok(copySummaryLine(copy).includes(n.withoutReferences.toLocaleString()));
  const page = copy.changes.map((c) => c.note).join(' ');
  assert.ok(page.includes(`${n.mainText.toLocaleString()} words of main text`), page.slice(0, 300));
  assert.match(copy.copy, /remained after correction/);
  const unread = { ...profile, articleTypes: (profile.articleTypes || []).map((t) => ({ ...t, abstractWords: null })) };
  const a = shapeAbstract('One two three four. Five six seven.', unread);
  assert.equal(a.unread, true); assert.equal(a.limit, null);
  assert.equal(shapeAbstract('One two three four. Five six seven.', unread, 'research', { ownLimit: 250 }).limit, 250);
});

const F = { P: 'Health workers at primary health centres', I: 'clinical mentorship', C: 'no mentorship', O: 'Correct care of sick children', design: 'cross', setting: 'Gezira, White Nile and Kassala states, April to June 2027' };

test('E3: a draft leaves no hole: what is known fills it, and the rest is named', () => {
  assert.equal(placeOf(F.setting), 'Gezira, White Nile and Kassala states');
  assert.equal(fillKnown('Centres in [state] will be visited.', F), 'Centres in Gezira, White Nile and Kassala states will be visited.');
  assert.deepEqual(withoutHoles('We measure care. Data go to [name of the server]. It ends.', F), { text: 'We measure care. It ends.', missing: ['name of the server'] });
  assert.deepEqual(readSection('The study matters.\nMISSING: the start date; the tool.', F), { text: 'The study matters.', missing: ['the start date', 'the tool'] });
  const got = readSuggestion('question', { P: '[healthcare providers]', O: '[outcome]', question: 'Does [intervention] change [outcome]?', title: 'A title' }, [], {});
  assert.deepEqual(Object.keys(got).sort(), ['missing', 'title']); assert.ok(got.missing.includes('outcome'));
  const p = setFields(withChain(newProposal({ id: 'a' })), F);
  assert.match(stepPrompt('design', p), /setting: Gezira/); assert.match(stepPrompt('design', p), /Never write a blank/);
});

const PAPERS = [1, 2, 3, 4].map((i) => ({ id: `p${i}`, title: `Training study ${i}`, year: 2019, authors: [{ family: `Name${'abcd'[i - 1]}` }], abstract: 'Refresher training improved correct care of sick children in primary health centres over twelve months of follow up in the region.' }));
const SRC = { listed: PAPERS, papers: PAPERS };

test('E4: one claim on many papers, another subject, and "nobody has studied it"', () => {
  const kinds = (t) => claimFlags(t, SRC).map((x) => x.kind);
  assert.deepEqual(kinds('Refresher training improved correct care of sick children in health centres [1-4].'), ['many']);
  assert.deepEqual(kinds('Mentorship improved correct care of sick children in the health centres [1].'), ['subject']);
  assert.deepEqual(kinds('Refresher training improved correct care of sick children in health centres [1].'), []);
  assert.deepEqual(kinds('No published study has examined mentorship in this country.'), ['nostudy']);
  assert.equal(saysNoneAnywhere(ofThePapers('No published study has examined mentorship here.')), false);
  assert.equal(strangerIn('Mentoring helps', ['supportive supervision of nurses']), '');
});

test('E9: a mark holds on an unchanged sentence, however the text around it changes', () => {
  const s = 'Mentorship improved correct care of sick children in the health centres [1].';
  const kept = { rows: [], ok: [s] };
  for (const t of [s, `A new line. ${s}`, s.replace('[1]', '(Namea, 2019)'), `${s.replace(' [1].', '  [1] .')} More.`]) assert.deepEqual(claimFlags(t, SRC, kept).map((x) => x.kind), [], t);
  assert.equal(claimFlags('Mentorship reduced deaths of newborn infants everywhere [1].', SRC, kept).length, 1);
  assert.deepEqual(mergeKept({ ok: ['a'] }, { rows: [], ok: ['b'] }).ok, ['a', 'b']);
});

test('E5, E11: records inside centres get a multilevel model, and the exposure is never adjusted for', () => {
  assert.equal(isNested(F), true); assert.equal(isNested({ ...F, design: 'crct' }), false);
  assert.equal(isNested({ design: 'cross', P: 'Children under five with fever', setting: 'Kassala Hospital' }), false);
  assert.equal(measuresExposure('Number of mentorship visits', F), true); assert.equal(measuresExposure('Years of work', F), false);
  const x = openStep(setFields(withChain(newProposal({ id: 'n' })), F), 'measures');
  assert.match(x.chain.f.analysis, /multilevel logistic regression that has a random effect for the health centre/); assert.doesNotMatch(x.chain.f.analysis, /t test|chi-square/);
  assert.ok(x.chain.f.vars.some((v) => v.role === 'id' && /centre/i.test(v.name)));
  const got = readSuggestion('measures', { vars: [{ name: 'facility_id', role: 'background', type: 'text' }, { name: 'worker_id', role: 'background', type: 'number' }, { name: 'Correct care', role: 'outcome', type: 'yesno' }, { name: 'Number of mentorship visits', role: 'confounder', type: 'number' }, { name: 'Years of work', role: 'confounder', type: 'number' }], analysis: 'A multilevel logistic model will adjust for number of mentorship visits and years of work.' }, [], F);
  assert.deepEqual(got.vars.map((v) => v.role), ['id', 'id', 'outcome', 'exposure', 'confounder']); assert.equal(got.analysis, undefined);
  assert.deepEqual(adjustsForExposure('The odds ratio for clinical mentorship will be adjusted for years of work.', { ...F, vars: x.chain.f.vars }), []);
  assert.equal(calcFor(F), 'cluster2');
  const calc = { kind: 'cluster2', p1: 55, p2: 75, clusterSize: 4, icc: 0.15, dropout: 10 };
  assert.match(sampleSentence(calc, 'health centres', { trial: false }).text, /health centres per group/); assert.doesNotMatch(sampleSentence(calc, 'health centres', { trial: false }).text, /\barm\b|allocated/);
  assert.match(sampleSentence(calc, 'health centres').text, /per arm/);
});

test('E8: an accepted question stays put, and is offered again from its parts', () => {
  let x = confirmStep(setFields(openStep(withChain(newProposal({ id: 'q' })), 'question'), F), 'question');
  const q = x.chain.f.question; const t = x.chain.f.title;
  x = setFields(x, { O: 'Referral of sick children' });
  assert.equal(x.chain.f.question, q); assert.equal(x.chain.f.title, t);
  assert.match(staleWords(x).question, /referral/i);
  x = setFields(x, staleWords(x)); assert.deepEqual(staleWords(x), {});
});

test('E10: no timeline starts before today, and shorter steps are offered', () => {
  const phases = [{ name: 'Protocol', months: 3 }, { name: 'Ethics approval', months: 3 }, { name: 'Data collection', months: 3 }, { name: 'Writing', months: 2 }];
  const t = timelineFrom(F, phases);
  assert.equal(t[0].start.slice(0, 7), '2027-01');
  const p = settle({ ...setFields(withChain(newProposal({ id: 't' })), F), timeline: t });
  const s = shorterSteps(p);
  assert.equal(s.months, 3); assert.deepEqual(s.phases.map((x) => x.months), [1, 2, 3, 2]); assert.equal(s.timeline[2].start.slice(0, 7), '2027-04');
  assert.equal(shorterSteps({ ...p, timeline: s.timeline }), null);
  const ai = applySuggestion(p, { timeline: phases }); assert.equal(ai.timeline[0].start.slice(0, 7), '2027-01');
});

test('E12: other names are tried before fewer words', () => {
  assert.match(withSynonyms('IMNCI'), /IMCI/); assert.match(withSynonyms('mentorship'), /"supportive supervision"/); assert.equal(withSynonyms('zinc'), 'zinc');
});

test('E13: the summary, the cover, the limitations and the money', () => {
  let x = openStep(setFields(withChain(newProposal({ id: 'd' })), F), 'measures');
  x = setFields(x, { vars: x.chain.f.vars.map((v) => (v.role === 'outcome' ? { ...v, name: 'Consultations managed correctly' } : v)) });
  assert.equal(mainOutcome(x), 'Consultations managed correctly');
  assert.match(draftOf('measures', x).weak, /Confounding[^]*Observer effect[^]*Selection/);
  const doc = fullProposal({ ...x, cover: { label: 'Application to the ethics committee' }, currency: 'USD', budget: [{ name: 'Visits', qty: 1200, cost: 2500 }] }, [], { papers: [] });
  assert.match(doc, /\nApplication to the ethics committee\n/); assert.doesNotMatch(doc, /Thesis proposal/);
  assert.match(doc, /\| Visits \| 1,200 \| 2,500 \| 3,000,000 \|/); assert.match(doc, /### Limitations/);
  assert.match(doc, /\| Main outcome \| Consultations managed correctly \|/);
  assert.equal(coverLabels(x)[0], 'Thesis proposal (MSc / PhD)');
  for (const n of ['facility_id', 'worker_id', 'Patient code', 'Participant number']) assert.equal(isIdName(n), true, n);
  for (const n of ['Number of children', 'Age in years', 'Paid']) assert.equal(isIdName(n), false, n);
});

test('E16: with no key of your own, the free AI is asked about before the first part', () => {
  const shared = { provider: 'shared' };
  assert.equal(asksBeforeStart(shared, { units: [] }), true);
  assert.equal(asksBeforeStart(shared, { units: [], freeOk: true }), false);
  assert.equal(asksBeforeStart(shared, { units: [{ run: { pinned: 'shared' } }] }), false);
  assert.equal(asksBeforeStart({ provider: 'gemini' }, { units: [] }), false);
});

test('E17: a file saved again is its new version, and each project has its own', () => {
  const a = { id: '1', projectId: 'p', name: 'x.docx', at: 1 }; const other = { id: '2', projectId: 'q', name: 'x.docx', at: 1 };
  const { list, gone } = withFile([a, other], { id: '3', projectId: 'p', name: 'x.docx', at: 2 });
  assert.deepEqual(filesOf(list, 'p').map((x) => x.id), ['3']); assert.deepEqual(gone, ['1']); assert.equal(filesOf(list, 'q').length, 1);
});
