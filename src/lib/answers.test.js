import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isYesNo, mergePapers, parseConsensus, pyramid, rankPapers, sampleSize, studyKind } from './answers.js';

test('study kind from labels and words', () => {
  assert.equal(studyKind({ types: ['Meta-Analysis'], title: 'Zinc' }), 'meta');
  assert.equal(studyKind({ title: 'Zinc for diarrhoea: a systematic review' }), 'sr');
  assert.equal(studyKind({ abstract: 'Children were randomly assigned to zinc or placebo.' }), 'rct');
  assert.equal(studyKind({ title: 'WHO guidelines on the management of diarrhoea' }), 'guideline');
  assert.equal(studyKind({ abstract: 'A cross-sectional survey of 400 mothers.' }), 'cross-sectional');
  assert.equal(studyKind({ abstract: 'We report a case of a 3-year-old girl.' }), 'case');
  assert.equal(studyKind({ title: 'Something' }), 'other');
});

test('sample size reads people and studies, not years', () => {
  assert.deepEqual(sampleSize('In 2019, 1,250 children were enrolled (n = 1250).'), { people: 1250, studies: null });
  assert.deepEqual(sampleSize('We included 33 randomised trials with 10,841 participants.'), { people: 10841, studies: 33 });
  assert.deepEqual(sampleSize('No numbers here.'), { people: null, studies: null });
});

test('merge keeps one copy and the richer fields', () => {
  const a = { title: 'Zinc and diarrhoea', doi: '10.1/X', abstract: '', citations: 3, types: ['Journal Article'] };
  const b = { title: 'Zinc and Diarrhoea.', doi: '10.1/x', abstract: 'Text', citations: 40, types: ['Review'] };
  const c = { title: 'Another paper', pmid: '1' };
  const merged = mergePapers([[a], [b, c]]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].abstract, 'Text');
  assert.equal(merged[0].citations, 40);
});

test('ranking puts reviews with abstracts first', () => {
  const ranked = rankPapers([
    { title: 'A case', abstract: 'We report a case of a 2-year-old boy.', year: 2024 },
    { title: 'Zinc: a meta-analysis', abstract: 'Pooled 12 trials.', year: 2018, citations: 200 },
    { title: 'Trial', abstract: 'Children were randomised.', year: 2022 },
    { title: 'No abstract meta-analysis', abstract: '', year: 2023 },
  ], { now: 2026 });
  assert.equal(ranked[0].kind, 'meta');
  assert.equal(ranked[1].kind, 'rct');
  assert.ok(ranked.findIndex((p) => !p.abstract) > ranked.findIndex((p) => p.kind === 'rct'));
  assert.deepEqual(pyramid(ranked).map((p) => [p.id, p.count]), [['meta', 2], ['rct', 1], ['case', 1]]);
});

test('consensus reply becomes a meter and findings', () => {
  const reply = 'TYPE: YESNO\nP1: YES | Shorter illness by 1 day\nP2: **POSSIBLY** — benefit only over 6 months\nP3: NO | No effect\nP4: UNCLEAR | Different outcome\nP9: YES | out of range\n\nSUMMARY:\n**Answer** Mostly yes.';
  const out = parseConsensus(reply, 4);
  assert.equal(out.counted, 3);
  assert.deepEqual(out.meter, { yes: 33, possibly: 33, mixed: 0, no: 33 });
  assert.equal(out.findings[1].finding, 'benefit only over 6 months');
  assert.equal(out.findings[3].verdict, 'unclear');
  assert.equal(out.findings[8], undefined);
  assert.match(out.summary, /Mostly yes/);
  const open = parseConsensus('TYPE: OPEN\nP1: N/A | dose 20 mg\nSUMMARY: Use 20 mg.', 1);
  assert.equal(open.meter, null);
  assert.equal(open.summary, 'Use 20 mg.');
});

test('yes or no questions', () => {
  assert.ok(isYesNo('Does zinc shorten diarrhoea?'));
  assert.ok(isYesNo('هل يقلل الزنك مدة الإسهال؟'));
  assert.ok(!isYesNo('What is the dose of zinc?'));
});

test('a trial that mentions WHO recommendations in its abstract stays a trial', async () => {
  const { studyKind } = await import('./answers.js');
  const trial = { title: 'Amoxicillin for 3 or 5 days for chest-indrawing pneumonia in Malawian children', abstract: 'Children were treated according to WHO recommendations for the management of pneumonia. In this randomised trial, 3000 children were randomly assigned…', types: ['Journal Article'] };
  assert.equal(studyKind(trial), 'rct');
  assert.equal(studyKind({ title: 'A study', abstract: 'Following national guidelines for care…', types: ['Randomized Controlled Trial'] }), 'rct');
  assert.equal(studyKind({ title: 'Effect of zinc', abstract: '', types: ['ClinicalTrial', 'JournalArticle'] }), 'rct');
  assert.equal(studyKind({ title: 'WHO guidelines for the management of pneumonia in children', abstract: '', types: [] }), 'guideline');
  assert.equal(studyKind({ title: 'Anything', abstract: '', types: ['Practice Guideline'] }), 'guideline');
});

test('a trial protocol shows as a protocol, not a guideline or a trial', async () => {
  const { studyKind } = await import('./answers.js');
  assert.equal(studyKind({ title: 'Protocol for an Open-Label Randomized Controlled Trial of amoxicillin in children', abstract: 'This trial follows WHO recommendations for…', types: ['Journal Article'] }), 'protocol');
  assert.equal(studyKind({ title: 'Zinc for diarrhoea: a study protocol', abstract: '', types: [] }), 'protocol');
  assert.equal(studyKind({ title: 'Anything', abstract: '', types: ['Clinical Trial Protocol'] }), 'protocol');
  assert.equal(studyKind({ title: 'Adherence to the IMCI protocol in Sudanese health centres', abstract: 'A cross-sectional survey.', types: [] }), 'cross-sectional');
});

test('reviews are named by what they are, not by a word in the abstract or a stray label', async () => {
  const { studyKind } = await import('./answers.js');
  // a Cochrane review that a database also labelled a clinical trial
  assert.equal(studyKind({ title: 'Antibiotics for community-acquired pneumonia in children', journal: 'Cochrane Database of Systematic Reviews', abstract: 'We included randomised controlled trials…', types: ['ClinicalTrial', 'Review'] }), 'sr');
  // a literature review whose abstract talks about meta-analyses
  assert.equal(studyKind({ title: 'Zinc in childhood diarrhoea: a literature review', abstract: 'Several meta-analyses have shown that zinc shortens diarrhoea.', types: [] }), 'review');
  // a review about preterm infants that mentions meta-analyses
  assert.equal(studyKind({ title: 'Respiratory support in preterm infants', abstract: 'Recent meta-analyses suggest less invasive ventilation. This review summarises the evidence.', types: ['Review'] }), 'review');
  // real ones still read right
  assert.equal(studyKind({ title: 'Zinc for diarrhoea: a systematic review and meta-analysis', abstract: '', types: [] }), 'meta');
  assert.equal(studyKind({ title: 'Short-course amoxicillin in children', abstract: 'We conducted a meta-analysis of six trials.', types: [] }), 'meta');
});

test('a study drawn from a trial is not shown as the trial (live test, 2026-12-16)', () => {
  const ecuador = {
    title: 'Etiology of severe pneumonia in Ecuadorian children',
    types: ['JournalArticle', 'ClinicalTrial'],
    abstract: 'BACKGROUND: In Latin America, community-acquired pneumonia remains a major cause. METHODS: This observational study was part of a randomized, double blind, placebo-controlled clinical trial conducted among children aged 2-59 months with severe pneumonia in Quito, Ecuador.',
  };
  assert.notEqual(studyKind(ecuador), 'rct');
  assert.equal(studyKind({ title: 'Zinc for severe pneumonia: a randomized controlled trial', abstract: 'This secondary analysis…' }), 'rct');
  assert.equal(studyKind({ title: 'Amoxicillin dose in pneumonia', types: ['Randomized Controlled Trial'], abstract: 'Children were randomly assigned to two doses.' }), 'rct');
  assert.equal(studyKind({ title: 'Predictors of failure', abstract: 'A secondary analysis of data from a randomized trial of amoxicillin.' }) !== 'rct', true);
});

test('design grade: A for reviews and guidelines, B trials, C cohorts, D the rest, none for protocols', async () => {
  const { designGrade } = await import('./answers.js');
  assert.equal(designGrade({ kind: 'sr' }), 'A');
  assert.equal(designGrade({ kind: 'guideline' }), 'A');
  assert.equal(designGrade({ kind: 'rct' }), 'B');
  assert.equal(designGrade({ kind: 'case-control' }), 'C');
  assert.equal(designGrade({ kind: 'cross-sectional' }), 'D');
  assert.equal(designGrade({ kind: 'review' }), 'D');
  assert.equal(designGrade({ kind: 'protocol' }), '');
});
