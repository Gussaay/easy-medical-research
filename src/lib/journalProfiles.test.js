import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SEEDED_PROFILES, allProfiles, articleTypeOf, collectProfiles, copySummaryLine, fitProfile, paperFacts,
  prepareForJournal, profileFromGuidelines, rankProfiles, scopeFit, shapeAbstract, submissionCopy, valueOf,
} from './journalProfiles.js';
import { paperWords } from './manuscript.js';

const PAPER = [
  'Growth faltering among institutionalised infants in Khartoum: a cross-sectional study',
  'Abstract',
  'Background: Severe acute malnutrition is common in orphanages in Sudan. We measured weight-for-age z-score in 210 infants. Methods: A cross-sectional study in three orphanages in Khartoum, from March to September 2025. Results: The prevalence of severe acute malnutrition was 18.5%. Stunting was 31.2%. Conclusions: Malnutrition is frequent in this group.',
  'Keywords',
  'malnutrition; orphanages; infants; Sudan; growth',
  'Introduction',
  'Malnutrition among institutionalised children is a public health problem.',
  'Methods',
  'This was a cross-sectional study in three orphanages.',
  'Results',
  'Of 210 infants, 39 had severe acute malnutrition.',
  'Discussion',
  'The findings agree with earlier work.',
  'Conclusion',
  'Screening at admission is needed.',
  'Ethics approval',
  'The ethics committee of the Ministry of Health approved the study (number 12/2025). Written informed consent was obtained from the guardians.',
  'Funding',
  'This research received no specific grant.',
  'Conflicts of interest',
  'The authors declare that they have no competing interests.',
  'Data availability',
  'The data are available from the corresponding author on reasonable request.',
  'Author contributions',
  'QE designed the study and wrote the draft.',
  'References',
  '1. Smith J. Growth in orphanages. Arch Dis Child. 2019;104(3):210-5. doi:10.1136/adc.2018.1',
].join('\n');

test('the seeded journals each carry a source page and a date', () => {
  assert.ok(SEEDED_PROFILES.length >= 13, 'the seeded set is meant to grow');
  for (const p of SEEDED_PROFILES) {
    assert.match(p.guidelinesUrl, /^https:\/\//);
    assert.equal(p.checkedOn, '2026-12-17');
    assert.ok(p.scope && p.scope.src, `${p.id} states its scope with a source`);
    assert.ok(p.articleTypes.some((t) => t.id === 'research'), `${p.id} has a research article type`);
    assert.ok(Array.isArray(p.statements), `${p.id} says which statements it requires (an empty list when none were read)`);
    assert.ok(!p.referenceStyle || p.referenceStyle.src, `${p.id} states a reference style only with its source`);
    assert.ok(Array.isArray(p.indexing) && p.indexing.every((i) => i.src), `${p.id} lists indexing only with its source`);
    assert.ok(p.checklist.length, `${p.id} has a submission checklist`);
  }
  assert.ok(SEEDED_PROFILES.filter((p) => p.referenceStyle).length >= 10, 'most state a reference style');
  assert.ok(SEEDED_PROFILES.filter((p) => p.indexing.length).length >= 10, 'most carry a checked indexing entry');
});

test('the limits read from each journal are the ones on its page', () => {
  const pamj = SEEDED_PROFILES.find((p) => p.id === 'pamj');
  const type = articleTypeOf(pamj);
  assert.equal(valueOf(type.words), 4000);
  assert.equal(valueOf(type.abstractWords), 250);
  assert.equal(valueOf(type.abstractStyle), 'structured');
  assert.deepEqual(type.abstractSections, ['Background', 'Methods', 'Results', 'Conclusion']);
  assert.equal(valueOf(type.keywords).max, 10);
  assert.equal(valueOf(type.references), 50);
  assert.equal(pamj.apc.usd, 300);

  const ahs = SEEDED_PROFILES.find((p) => p.id === 'ahs');
  assert.equal(ahs.apc.usd, 0, 'African Health Sciences charges nothing');
  assert.equal(valueOf(articleTypeOf(ahs).words), 3000);

  const gph = SEEDED_PROFILES.find((p) => p.id === 'gph');
  assert.equal(valueOf(articleTypeOf(gph).abstractWords), 150);
  assert.equal(valueOf(articleTypeOf(gph).abstractStyle), 'unstructured');
  assert.equal(gph.referenceStyle.id, 'harvard');
  assert.equal(gph.apc.usd, 2500);

  const bmc = SEEDED_PROFILES.find((p) => p.id === 'bmcped');
  assert.equal(valueOf(articleTypeOf(bmc).abstractWords), 350);
  assert.match(bmc.review.v, /transparent/i);
});

test('the Sudanese Journal of Paediatrics is seeded with its own rules', () => {
  const sjp = SEEDED_PROFILES.find((p) => p.id === 'sjp');
  assert.ok(sjp, 'SJP is in the seeded set');
  assert.equal(valueOf(articleTypeOf(sjp).abstractWords), 250);
  assert.equal(valueOf(articleTypeOf(sjp).keywords).min, 3);
  assert.equal(sjp.referenceStyle.id, 'vancouver');
  assert.ok(sjp.statements.some((s) => s.key === 'ethics'));
  assert.ok(sjp.indexing.some((i) => /PubMed/.test(i.name)));
});

test('a journal field the page did not state is left empty, with the reason kept', () => {
  const jhpn = SEEDED_PROFILES.find((p) => p.id === 'jhpn');
  const type = articleTypeOf(jhpn);
  assert.equal(type.words, null, 'no main-text limit was stated');
  assert.equal(type.abstractWords, null, 'the abstract limit was not on the page that could be read');
  assert.ok(jhpn.notes.some((n) => /article-type page|confirm/i.test(n)), 'the profile says why it is empty');
  const bmcph = SEEDED_PROFILES.find((p) => p.id === 'bmcph');
  assert.equal(articleTypeOf(bmcph).abstractWords, null);
  assert.equal(articleTypeOf(bmcph).keywords, null);
});

test('the paper facts: words, abstract, statements present, design', () => {
  const facts = paperFacts(PAPER);
  assert.match(facts.title, /^Growth faltering/);
  assert.ok(facts.abstractWords > 40 && facts.abstractWords < 120);
  assert.equal(facts.keywords.length, 5);
  assert.equal(facts.statements.funding, true);
  assert.equal(facts.statements.conflicts, true);
  assert.equal(facts.statements.data, true);
  assert.equal(facts.statements.ethics, true);
  assert.equal(facts.statements.registration, false);
  assert.equal(facts.design, 'cross-sectional');
  assert.equal(facts.references, 1);
});

test('the word count is the count the editor shows, and the basis is named', () => {
  const facts = paperFacts(PAPER);
  assert.equal(facts.words, paperWords(PAPER), 'the same number as the editor and the project header');
  assert.equal(facts.sectionsComplete, true);
  assert.ok(facts.mainWords < facts.words, 'the main text is part of the paper, not all of it');
  assert.match(facts.mainBasis, /Introduction to Conclusion/);
  assert.ok(facts.abstractWords > 30 && facts.abstractWords < 120);
  assert.ok(facts.mainWords > 0 && facts.mainWords < facts.words);
});

test('a paper whose headings are not recognised is counted whole, not in parts', () => {
  const thesis = [
    'CHAPTER ONE: INTRODUCTION',
    'The problem statement and the background of the study are described here in some detail.',
    'CHAPTER TWO: LITERATURE REVIEW',
    'Earlier studies are reviewed at length in this chapter, with many words spent on them.',
    'CHAPTER THREE: METHODOLOGY',
    'The design, the setting and the sample are described.',
    'References',
    '1. Smith J. A reference. 2019.',
  ].join('\n');
  const facts = paperFacts(thesis);
  assert.equal(facts.sectionsComplete, false);
  assert.equal(facts.words, paperWords(thesis));
  assert.equal(facts.mainWords, facts.words - facts.abstractWords, 'nothing is dropped except the abstract');
  assert.match(facts.mainBasis, /all text except the abstract and the references/);
  assert.deepEqual(facts.sectionsMissing, ['introduction', 'methods', 'results', 'discussion', 'conclusion']);
  const pamj = SEEDED_PROFILES.find((p) => p.id === 'pamj');
  const fit = fitProfile(pamj, facts);
  assert.ok(fit.reasons.some((r) => /these headings were not found/.test(r.text)));
});

test('keywords are the one line under the abstract, not the body that follows it', () => {
  const paper = [
    'Title of the study',
    'Abstract',
    'Background: short.',
    'Keywords',
    'malnutrition; orphanages; infants; Sudan',
    'CHAPTER ONE: INTRODUCTION',
    'A long body that the section splitter cannot see the end of, because the headings are numbered chapters.',
  ].join('\n');
  const facts = paperFacts(paper);
  assert.deepEqual(facts.keywords, ['malnutrition', 'orphanages', 'infants', 'Sudan']);
});

test('the length reason says which text was counted and by how much it is over', () => {
  const ahs = SEEDED_PROFILES.find((p) => p.id === 'ahs');
  const padding = 'The sample was described again in more words to make the text longer. '.repeat(400);
  const long = PAPER.replace('The findings agree with earlier work.', `The findings agree with earlier work. ${padding}`);
  const facts = paperFacts(long);
  const fit = fitProfile(ahs, facts);
  const length = fit.reasons.find((r) => /^Length:/.test(r.text));
  assert.ok(length);
  assert.match(length.text, /over the 3,000-word limit/);
  assert.match(length.text, /main text, Introduction to Conclusion|all text except the abstract/);
  const over = facts.mainWords - 3000;
  assert.ok(length.text.includes(over.toLocaleString('en-US')), 'the overrun matches the count it names');
});

test('scope fit is a number with a reason, never a bare score', () => {
  const facts = paperFacts(PAPER);
  const fit = scopeFit(SEEDED_PROFILES.find((p) => p.id === 'bmcped'), facts);
  assert.ok(fit.score >= 0 && fit.score <= 100);
  assert.match(fit.reason, /The journal's scope: "/, 'the reason quotes the journal, so it can be checked');
  assert.ok(fit.matched.length > 0, 'and names the terms that matched');
  assert.ok(fit.reason.includes(fit.matched[0]));
  const none = scopeFit({ scope: { v: 'Law and economics of taxation', src: 'x' } }, facts);
  assert.match(none.reason, /None of the paper's .* main terms/);
});

test('a budget reorders the journals and the reason says why', () => {
  const facts = paperFacts(PAPER);
  const free = rankProfiles(SEEDED_PROFILES, facts, { budget: 0, freeOnly: true });
  assert.ok(free.length >= 1);
  assert.ok(free.every((x) => x.apc === 0), 'only the free journals are shown');
  assert.ok(free.some((x) => x.profile.id === 'ahs'));
  const anyBudget = rankProfiles(SEEDED_PROFILES, facts, { budget: 500 });
  const gph = anyBudget.find((x) => x.profile.id === 'gph');
  const ahs = anyBudget.find((x) => x.profile.id === 'ahs');
  assert.ok(gph.score < ahs.score, 'the $2500 journal ranks below the free one on a $500 budget');
  assert.ok(gph.reasons.some((r) => r.kind === 'price' && /above your/.test(r.text)));
  assert.equal(anyBudget[0].score >= anyBudget[anyBudget.length - 1].score, true);
});

test('an indexed-in filter names what it could not confirm', () => {
  const facts = paperFacts(PAPER);
  const fit = fitProfile(SEEDED_PROFILES.find((p) => p.id === 'pamj'), facts, { wantIndexing: ['Scopus'] });
  assert.ok(fit.reasons.some((r) => /Not indexed where you asked \(Scopus\)/.test(r.text)));
});

test('the abstract is put in the journal shape from the paper own sentences', () => {
  const pamj = SEEDED_PROFILES.find((p) => p.id === 'pamj');
  const out = shapeAbstract('Malnutrition is common. We studied 210 infants. The prevalence was 18.5%. Screening is needed.', pamj);
  assert.equal(out.style, 'structured');
  assert.match(out.shaped, /^Background: /);
  assert.match(out.shaped, /Methods: /);
  assert.match(out.shaped, /Results: /);
  assert.match(out.shaped, /Conclusions: /);
  assert.ok(out.changes.length, 'the change is stated');
});

test('an abstract over the limit comes with a shorter version and says so', () => {
  const gph = SEEDED_PROFILES.find((p) => p.id === 'gph');
  const long = Array.from({ length: 40 }, (_, i) => `Sentence number ${i} says something about the infants in the study.`).join(' ');
  const out = shapeAbstract(long, gph);
  assert.ok(out.over > 0);
  assert.ok(out.trimmed);
  assert.ok(out.trimmed.split(/\s+/).length <= 150);
  assert.ok(out.changes.some((c) => c.what === 'Abstract length' && /read it before using it/.test(c.note)));
});

test('preparing for a journal lists the limits, the missing statements and the changes', () => {
  const bmc = SEEDED_PROFILES.find((p) => p.id === 'bmcped');
  const out = prepareForJournal(PAPER, bmc);
  assert.match(out.titlePage, /^Title: Growth faltering/);
  assert.ok(out.limits.some((l) => l.what === 'Abstract'));
  const registration = out.statements.find((s) => s.key === 'registration');
  if (registration) assert.equal(registration.present, false);
  assert.ok(out.checklist.length > 3);
  assert.ok(out.changes.length > 0);
  assert.equal(out.articleType.id, 'research');
});

test('a guidelines page is read into a profile, and what it does not say stays empty', () => {
  const page = `Instructions for authors
Abstract: The abstract should not exceed 250 words and must be structured into Background, Methods, Results and Conclusions.
Full-length articles should not exceed 3000 words, with up to six tables or figures and no more than 40 references.
Up to six keywords should be provided.
References must follow the Vancouver style, numbered in square brackets in the order cited.
The journal charges an article processing charge of USD 500. A waiver may be requested by authors from low-income countries.
Peer review is double-blind.
The journal is indexed in PubMed, Scopus and DOAJ.
All authors must declare any conflict of interest, and a data availability statement is required.`;
  const p = profileFromGuidelines(page, { url: 'https://example.org/ifa', name: 'Example Journal' });
  const type = articleTypeOf(p);
  assert.equal(valueOf(type.abstractWords), 250);
  assert.equal(valueOf(type.words), 3000);
  assert.equal(valueOf(type.references), 40);
  assert.equal(valueOf(type.keywords).max, 6);
  assert.equal(valueOf(type.abstractStyle), 'structured');
  assert.equal(p.referenceStyle.id, 'vancouver');
  assert.equal(p.apc.usd, 500);
  assert.match(p.review.v, /double-blind/i);
  assert.ok(p.indexing.some((i) => i.name === 'Scopus'));
  assert.ok(p.statements.some((s) => s.key === 'conflicts'));
  assert.equal(p.guidelinesUrl, 'https://example.org/ifa');
  assert.equal(p.own, true);

  const bare = profileFromGuidelines('Welcome to our journal. We publish papers.', { url: 'https://example.org', name: 'Bare' });
  assert.equal(articleTypeOf(bare).words, null);
  assert.equal(articleTypeOf(bare).abstractWords, null);
  assert.equal(bare.apc, null);
  assert.equal(bare.referenceStyle, null);
  assert.deepEqual(bare.indexing, []);
});

test('the submission copy is made for the journal and the research document is left alone', () => {
  const sjp = SEEDED_PROFILES.find((p) => p.id === 'sjp');
  const before = PAPER;
  const out = submissionCopy(PAPER, sjp);
  assert.equal(PAPER, before, 'the canonical text is untouched');
  assert.equal(out.canonical, before);
  assert.match(out.copy, /TITLE PAGE/);
  assert.match(out.copy, /ABSTRACT/);
  assert.match(out.copy, /Background: /);
  assert.match(out.copy, /DECLARATIONS/);
  assert.ok(out.changes.length > 0);
  assert.match(copySummaryLine(out), /research document is untouched/);
});

test('the collector reads a list of journals and reports the ones that will not open', async () => {
  const fetchPage = async (url) => {
    if (/bad/.test(url)) throw new Error('the page would not open');
    return { text: 'The abstract should not exceed 300 words. References must follow the Vancouver style. The journal is indexed in PubMed.', via: 'the page' };
  };
  const out = await collectProfiles([
    { name: 'Good', url: 'https://good.example/ifa' },
    { name: 'Bad', url: 'https://bad.example/ifa' },
  ], { fetchPage });
  assert.equal(out.length, 2);
  assert.equal(valueOf(articleTypeOf(out[0].profile).abstractWords), 300);
  assert.equal(out[0].profile.guidelinesUrl, 'https://good.example/ifa');
  assert.match(out[1].error, /would not open/);
});

test('the author own journals come after the seeded ones, without duplicates', () => {
  const own = [{ ...SEEDED_PROFILES[0] }, profileFromGuidelines('x', { name: 'Mine' })];
  const list = allProfiles(own);
  assert.equal(list.length, SEEDED_PROFILES.length + 1);
  assert.equal(list[0].id, 'pamj');
});
