// The third phone list (26 Dec 2026). Made-up text throughout.
import test from 'node:test';
import assert from 'node:assert/strict';
import { currentFinds, findSources, matchLevel, paperYear, queriesFor, rankSources } from './sourcefinder.js';
import { sentencesNeedingSource } from './claimneeds.js';
import { citePapers, groupMarker } from './citedoc.js';
import { keepCitations, notWriting } from './citekeep.js';
import { onlyItsOwn, whatChanges } from './passagefit.js';
import { plainer } from './plainwords.js';
import { inSentence, slipOf, termOf } from './termof.js';
import { sectionName } from './sectionname.js';
import { newDoc, docText } from './tracked.js';
import { oneCheck, wordsKey } from './onecheck.js';
import { addAll, lookFirst, readyToAdd } from './addfinding.js';
import { needsOwnCheck } from './fullreview.js';
import { outOfTurn } from './renumber.js';
import { waitsForPerson } from './reviewcoverage.js';
import { guardContext } from './suggestguard.js';

const CLAIM = 'Crowded dormitories raise concerns about the care each pupil gets from overworked wardens and the potential for bullying.';
const paper = (o) => ({ year: 2018, authors: [{ family: 'Osman', given: 'A' }], journal: 'J', ...o });

test('a paper on something else, or newer than the paper, is never offered', () => {
  const far = paper({ title: 'Deep learning for chest radiographs in primary care', doi: '10.1/far', abstract: 'Concerns were raised about the potential of the system and the care each pupil gets. Crowded clinics had few readers.' });
  const near = paper({ title: 'Wardens and bullying in boarding schools', doi: '10.1/near', abstract: 'In crowded dormitories overworked wardens saw less bullying than pupils reported. Costs were not studied.' });
  assert.deepEqual(rankSources(CLAIM, { web: [far] }), []);
  const [best] = rankSources(CLAIM, { web: [far, near] });
  assert.equal(best.doi, '10.1/near');
  assert.equal(matchLevel(best.score), 'close');
  assert.deepEqual(rankSources(CLAIM, { web: [near] }, 5, 2017), []);
  assert.equal(rankSources(CLAIM, { web: [near] }, 5, 2018).length, 1);
  assert.deepEqual(rankSources(CLAIM, { web: [{ ...near, year: null }] }, 5, 2018), []);
});

test('the year of the paper comes from its title page, or its newest reference', () => {
  const now = new Date('2026-12-26');
  assert.equal(paperYear('Bullying in boarding schools\nA thesis\nKhartoum 2021\nAbstract\nIn 2024 we', [], now), 2021);
  assert.equal(paperYear('Bullying in boarding schools\n2021\nAbstract\nText', [{ year: '2022' }], now), 2022);
  assert.equal(paperYear('Bullying in boarding schools\nAbstract\nIt was 1999.', [{ year: '2012' }], now), 2026);
});

test('a search that finds nothing is tried once more with fewer words, and old finds are void', async () => {
  const asked = [];
  const near = paper({ title: 'Wardens and bullying', doi: '10.1/n', abstract: 'Overworked wardens in crowded dormitories miss bullying among the pupils they watch over.' });
  const out = await findSources(CLAIM, { until: 2020, ask: { library: async () => [], web: async (q, until) => { asked.push([q, until]); return asked.length > 1 ? [near] : []; } } });
  assert.equal(out.length, 1);
  assert.ok(asked.length >= 2); // fewer than three found: it goes on, so there is a choice
  assert.equal(asked[0][1], 2020);
  assert.ok(asked[1][0].split(' ').length < asked[0][0].split(' ').length);
  assert.ok(!queriesFor(CLAIM)[0].includes('concerns'));
  assert.deepEqual(Object.keys(currentFinds({ a: { at: 1, papers: [] }, b: { v: 4, until: 2020, papers: [] }, c: { v: 3, until: 2021, papers: [] } }, 2020)), ['b']);
});

test('one citation covers the sentences and the paragraph on its point', () => {
  const claim = 'Dirty water leads to repeated infections in young children who live in crowded homes.';
  assert.equal(sentencesNeedingSource(claim).length, 1);
  assert.equal(sentencesNeedingSource(`${claim} Boiling the water halves the number of these infections in most homes [4].`).length, 0);
  assert.equal(sentencesNeedingSource(`${claim} Many families know this. Boiling the water halves the infections in most homes [4].`).length, 0);
  assert.equal(sentencesNeedingSource(`${claim}\nInfections from dirty water were seen in most homes near the river last winter [4].`).length, 0);
  assert.equal(sentencesNeedingSource(`${claim}\nTeachers in the northern towns earn less than drivers do in the capital [4].`).length, 1);
  assert.equal(sentencesNeedingSource(`${claim} The room was painted blue. Teachers of music earn less than drivers do in the capital [4]. The end was near.`).length, 1);
});

const PAPER = `Water at home
Introduction
Dirty water makes children ill [1]. Schools lose days to illness [2].
Clean hands lower absence from school.
Discussion
Boiling helped in most homes [2, 3].
References
1. Ali A. Water and illness. J One. 2010;1(1):1-5.
2. Bakri B. School days lost. J Two. 2011;2(1):6-9.
3. Omer C. Boiling water at home. J Three. 2012;3(1):10-15.`;

test('several papers go into one citation, and every number is put in order in the same step', () => {
  const a = paper({ title: 'Clean hands and school absence', doi: '10.1/h' });
  const b = paper({ title: 'Boiling water at home' });
  const out = citePapers(newDoc(PAPER, { lines: true }), [a, b], 'Clean hands lower absence from school.');
  const text = docText(out.doc);
  assert.match(text, /Clean hands lower absence from school \[3, 4\]\./);
  assert.match(text, /most homes \[2, 4\]|most homes \[2, 3\]/);
  assert.deepEqual(outOfTurn(text.split('\nReferences')[0]), []);
  assert.equal((text.match(/Boiling water at home/g) || []).length, 1); // it was in the list already
  assert.equal((text.match(/^\d+\. /gm) || []).length, 4);
  const one = citePapers(newDoc(PAPER, { lines: true }), a, 'Clean hands lower absence from school.');
  assert.equal(one.reordered, true);
  assert.deepEqual(one.numbers, [3]);
  assert.match(docText(one.doc), /absence from school \[3\]\.[\s\S]*most homes \[2, 4\][\s\S]*\n3\. Osman A[\s\S]*\n4\. Omer C/);
  assert.deepEqual([...out.numbers].sort(), [3, 4]);
  assert.equal(groupMarker('author-year', [{ paper: a }, { paper: { ...b, authors: [1, 2, 3].map((x) => ({ family: `N${x}` })) } }]), '(Osman, 2018; N1 et al., 2018)');
  assert.equal(groupMarker('paren', [{ n: 5, paper: a }, { n: 4, paper: b }]), '(4, 5)');
});

test('a suggestion never changes a citation', () => {
  assert.equal(keepCitations('Water is dirty [29].', 'Water is often dirty [26].'), 'Water is often dirty [29].');
  assert.equal(keepCitations('Water is dirty [2].', 'Water is dirty [citation needed].'), null);
  assert.equal(keepCitations('Water is dirty.', 'Water is dirty [citation needed].'), null);
  assert.equal(keepCitations('Water is dirty [2].', 'Water is dirty.'), null);
  assert.equal(wordsKey('Water is dirty [29].'), wordsKey('Water is dirty [3, 4].'));
  assert.equal(waitsForPerson({ kind: 'add', text: '[Add if true: reported following the STROBE guideline]', ifTrue: ['offered'] }), false);
  assert.equal(notWriting({ kind: 'replace', find: 'Water is dirty [2].', replace: 'Water is dirty [citation needed].', why: 'Add citation placeholder' }), true);
  assert.equal(notWriting({ kind: 'replace', find: 'Water are dirty.', replace: 'Water is dirty.', why: 'Grammar' }), false);
});

test('a suggestion is kept to the sentences it speaks of, and says what it changes', () => {
  const find = 'Cups are washed in hot water after each meal. Spoons are shared between tables. At the first visit, 52 pupils (74.3%) were below the expected height [5].';
  const replace = 'At the first visit, 52 pupils (75.7%) were below the expected height [4].';
  assert.equal(onlyItsOwn(find, replace, 'Corrects the percentage'), 'At the first visit, 52 pupils (74.3%) were below the expected height [5].');
  assert.equal(onlyItsOwn(find, replace, 'Removes what is repeated'), find);
  assert.deepEqual(whatChanges('It was (74.3%) of all.', 'It was (75.7%) of all.').map((x) => x[0]), ['74.3% becomes 75.7%']);
  assert.deepEqual(whatChanges('It were so.', 'It was so.'), []);
});

test('ready sentences in place of advice', () => {
  assert.equal(plainer('Early care matters because illness can lead to not only missed lessons but also lower marks.'), 'Early care matters because illness can lead to missed lessons and lower marks.');
  assert.equal(plainer('This underscores the importance of clean water in schools.'), 'This shows the need for clean water in schools.');
  assert.equal(plainer('Clean water plays a crucial role in school attendance.'), 'Clean water contributes to school attendance.');
  assert.equal(plainer('The water was tested twice in each school.'), '');
});

test('what an abbreviation stands for is read from the paper first', () => {
  const list = 'Abbreviations\nGH-IGF-1: Growth Hormone–Insulin-like Growth Factor 1\nOFC: Occipital-Frontal Circumference\nIntroduction\nFTT means failure to thrive (FTT).';
  assert.deepEqual(termOf(list, 'IGF'), { term: 'insulin-like growth factor', from: 'list' });
  assert.deepEqual(termOf(list, 'GH'), { term: 'growth hormone', from: 'list' });
  assert.equal(termOf(list, 'OFC').from, 'list');
  assert.equal(termOf('IGF was low. IGF was high.', 'IGF').from, 'usual');
  assert.equal(termOf('QQZ was low.', 'QQZ'), null);
  assert.equal(inSentence('World Health Organization'), 'World Health Organization');
  const text = `Failure to thrive (FTT) is common. ${'FTT was seen. '.repeat(8)}FFT was seen in boys.`;
  assert.equal(slipOf(text, 'FFT'), 'FTT');
  const ctx = guardContext('FTT: Failure to Thrive\nText');
  assert.equal(needsOwnCheck('Most had failure to thrive.', 'Most had FTT.', ctx.abbrs), false);
});

test('each finding says its section, and what is left can be added together too', () => {
  const doc = newDoc(`Water at home\nIntroduction\nThis underscores the importance of clean water in schools near the river.\nMethods\nThe LBW of pupils was asked. LBW was written down twice by the nurse.`, { lines: true });
  const c = oneCheck({ text: docText(doc), doc });
  const word = c.findings.find((f) => f.kind === 'empty');
  assert.equal(word.placeEn, 'Introduction');
  assert.equal(readyToAdd(word), true);
  const lbw = c.findings.find((f) => f.id === 'abbr:LBW');
  assert.equal(readyToAdd(lbw), false);
  assert.equal(lookFirst(lbw), true);
  assert.match(docText(addAll(doc, [lbw], lookFirst).doc), /low birth weight \(LBW\) of pupils/);
  assert.deepEqual(sectionName('CHAPTER TWO LITERATURE REVIEW')?.[0], 'Literature review');
  assert.equal(sectionName('Council of Water and Schools in the Region'), null);
});
