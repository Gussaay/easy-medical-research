// The faults of the phone test of 25 Dec 2026, on made-up text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReferenceList, setVerifierWait, similarReferences, verifyReference } from './verifier.js';
import { citedIn, outOfTurn, removeReference, renumberDoc } from './renumber.js';
import { carryChecks, referencesOf } from './refsync.js';
import { joinLines, needOf, sentencesNeedingSource } from './claimneeds.js';
import { bestPassage, findSources, matchLevel, rankSources } from './sourcefinder.js';
import { DATA_ACCEPT, dataKind } from './filetypes.js';
import { placeOf } from './cite.js';
import { namedParts, proposalFromText } from './proposalread.js';
import { studyRoles } from './studyroles.js';
import { applyFix, docText, newDoc } from './tracked.js';

setVerifierWait(async () => {});
const json = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => body });
const REF = '4. Lind A, Moss B. Hand washing and school absence in two towns. J Example Health. 2016;12:40-46.';

test('a reference no index answered for at first is asked again, not called missing', async () => {
  let looks = 0;
  globalThis.fetch = async (url) => {
    if (url.includes('api.crossref.org')) { looks += 1; if (looks === 1) return json({ message: { items: [] } }); return json({ message: { items: [{ title: ['Hand washing and school absence in two towns'], score: 90, issued: { 'date-parts': [[2016]] }, page: '40-46', volume: '12', author: [{ family: 'Lind', given: 'A' }, { family: 'Moss', given: 'B' }], 'container-title': ['J Example Health'] }] } }); }
    return json({ resultList: { result: [] }, results: [], items: [] });
  };
  const [entry] = parseReferenceList(REF);
  assert.equal((await verifyReference(entry)).state, 'verified');
});

test('while a deciding index stays silent the answer is "could not check"', async () => {
  globalThis.fetch = async (url) => { if (url.includes('europepmc')) throw new Error('offline'); return json({ message: { items: [] }, results: [], items: [] }); };
  const [entry] = parseReferenceList(REF);
  assert.equal((await verifyReference(entry)).state, 'could-not-check');
  globalThis.fetch = async () => json({ message: { items: [] }, resultList: { result: [] }, results: [], items: [] });
  assert.equal((await verifyReference(entry)).state, 'no-index-record');
});

test('papers with a like title are offered, and silence is an error', async () => {
  globalThis.fetch = async (url) => (url.includes('api.crossref.org') ? json({ message: { items: [{ title: ['Hand washing and school absence in three towns'], score: 60, DOI: '10.1/x', issued: { 'date-parts': [[2017]] } }, { title: ['Rainfall of the coast'], score: 50 }] } }) : json({ resultList: { result: [] }, results: [] }));
  const [entry] = parseReferenceList(REF);
  const list = await similarReferences(entry);
  assert.equal(list.length, 1);
  assert.match(list[0].title, /three towns/);
  globalThis.fetch = async () => { throw new Error('offline'); };
  await assert.rejects(() => similarReferences(entry));
});

const PAPER = 'Introduction\nSoap helps [3]. Water matters [1, 2]. Towels too [3].\nReferences\n1. Alpha A. Water in schools and homes. J One. 2001;1:1-9.\n2. Beta B. Water in schools and homes again. J Two. 2002;2:1-9.\n3. Gamma G. Soap in every classroom of a town. J Three. 2003;3:1-9.';
test('a reference is taken out, or joined to the one it repeats, and the numbers close up', () => {
  const doc = newDoc(PAPER, { lines: true });
  const gone = removeReference(doc, 1);
  assert.ok(gone.ok);
  assert.match(docText(gone.doc), /Soap helps \[2\]\. Water matters \[1\]\. Towels too \[2\]\./);
  assert.doesNotMatch(docText(gone.doc), /Alpha/);
  const joined = removeReference(doc, 2, { into: 1 });
  assert.match(docText(joined.doc), /Water matters \[1\]/);
  assert.match(docText(joined.doc), /2\. Gamma/);
});

test('numbers out of turn are named, and one step puts them right', () => {
  const body = PAPER.split('\nReferences')[0];
  assert.deepEqual(outOfTurn(body), [{ n: 1, after: 3 }, { n: 2, after: 3 }]);
  assert.equal(citedIn(body, 3), 1);
  const out = renumberDoc(newDoc(PAPER, { lines: true }));
  assert.deepEqual(outOfTurn(docText(out.doc).split('\nReferences')[0]), []);
});

test('each check stays with its own reference when the list changes', () => {
  const doc = newDoc(PAPER, { lines: true });
  const old = referencesOf(doc);
  const checks = [{ state: 'verified', n: 'a' }, { state: 'mismatch', n: 'b' }, { state: 'verified', n: 'g' }];
  const now = referencesOf(renumberDoc(doc).doc);
  assert.match(now[0].raw, /Gamma/);
  assert.deepEqual(carryChecks(old, checks, now).map((x) => x.n), ['g', 'a', 'b']);
  assert.deepEqual(carryChecks(old, checks, [...now, { number: 4, raw: 'Delta D. Something new.' }])[3], null);
});

test('a sentence is judged whole, by four rules, and never for the study\'s own words', () => {
  assert.deepEqual(joinLines('Diarrhoea is a leading cause of death among\nyoung children in many low income settings.'), ['Diarrhoea is a leading cause of death among young children in many low income settings.']);
  assert.equal(needOf('Previous studies found that hand washing with soap lowers school absence.').id, 'others');
  assert.equal(needOf('About 40% of the schools in the region have no running water.').id, 'figure');
  assert.equal(needOf('Dirty water leads to repeated infections in children under five years.').id, 'cause');
  assert.equal(needOf('Anaemia is the most common blood disorder in school children worldwide.').id, 'common');
  for (const own of ['This study found that 40% of the schools had no running water.', 'We recommend that schools increase the number of hand washing places.', 'About 40% of the schools have no running water [4].', 'There is little research on hand washing and absence in this region of schools.', 'The aim was to measure the prevalence of anaemia among school children.']) assert.equal(needOf(own), null, own);
  assert.equal(needOf('This leads to repeated infections in children under five years.', 'Water is often dirty [2].'), null);
  assert.deepEqual(sentencesNeedingSource('Dirty water leads to repeated infections in young\nchildren who live in crowded homes. The room was blue.').map((x) => x.text), ['Dirty water leads to repeated infections in young children who live in crowded homes.']);
});

test('the best paper comes first, with the very words that fit', async () => {
  const claim = 'Dirty water leads to repeated infections in young children.';
  const good = { title: 'Water and infection', doi: '10.1/a', abstract: 'We followed homes for a year. Children who drank dirty water had repeated infections in their first years. Costs were recorded.' };
  const poor = { title: 'Roads', doi: '10.1/b', abstract: 'Roads were built. Children walked to school.' };
  assert.match(bestPassage(good.abstract, claim), /^Children who drank dirty water/);
  const ranked = rankSources(claim, { web: [poor, good, { ...good }] });
  assert.equal(ranked[0].doi, '10.1/a');
  assert.equal(ranked.filter((x) => x.doi === '10.1/a').length, 1);
  assert.equal(matchLevel(ranked[0].score), 'close');
  assert.equal((await findSources(claim, { ask: { library: async () => { throw new Error('x'); }, web: async () => [good] } })).length, 1);
  await assert.rejects(() => findSources(claim, { ask: { library: async () => [], web: async () => { throw new Error('offline'); } } }));
});

test('a sentence cut by a page is cited at its end', () => {
  assert.equal(placeOf(['Dirty water leads to repeated', 'infections in young children. More.'], 'Dirty water leads to repeated infections in young children.'), 'infections in young children.');
  assert.equal(placeOf(['Dirty water leads to infections.'], 'Dirty water leads to infections.'), 'Dirty water leads to infections.');
});

test('a data file is known by its first bytes, and the phone may offer an SPSS file', () => {
  const buf = (s) => new TextEncoder().encode(s).buffer;
  assert.equal(dataKind('study.sav', buf('$FL2@(#) SPSS')), 'sav');
  assert.equal(dataKind('download', buf('$FL2@(#) SPSS')), 'sav');
  assert.equal(dataKind('letter.docx', buf('PK\u0003\u0004')), '');
  assert.equal(dataKind('notes.pdf', buf('%PDF-1.7')), '');
  assert.match(DATA_ACCEPT, /application\/octet-stream/);
});

const PROPOSAL = `Hand washing lessons and school absence among children in two towns
Introduction
${'Schools lose many days each year to infections that clean hands could stop. '.repeat(6)}
Objectives
To compare absence between schools with and without weekly lessons.
Methodology
The study will be a cross-sectional study of forty schools.
Primary outcome: days absent
Main exposure: weekly lesson
Confounders:
- age of the child
- running water
Independent variables: sex, class size
Ethical considerations
The committee will be asked before any data are collected.`;
test('an uploaded proposal gives its parts and the roles of its variables', () => {
  const n = namedParts(PROPOSAL);
  assert.deepEqual([n.outcome, n.exposure, n.confounder, n.other], [['days absent'], ['weekly lesson'], ['age of the child', 'running water'], ['sex', 'class size']]);
  const p = proposalFromText(PROPOSAL, { id: 'p', projectId: 'j', name: 'plan.docx' });
  assert.match(p.sections.methods, /forty schools/);
  assert.match(p.sections.ethics, /committee/);
  const ds = { fields: [{ name: 'absent', label: 'Days absent', type: 'number' }, { name: 'lesson', label: 'Weekly lesson', type: 'categorical' }, { name: 'age', label: 'Age of the child', type: 'number' }], records: Array.from({ length: 12 }, (_, i) => ({ id: String(i), values: { absent: i % 7, lesson: i % 2 ? 'Yes' : 'No', age: 6 + (i % 5) } })) };
  const r = studyRoles(ds, p);
  assert.deepEqual([r.outcome, r.exposure, r.adjust], ['absent', 'lesson', ['age']]);
});

test('a citation put into a paragraph keeps the numbers that were put in order there', () => {
  const ordered = renumberDoc(newDoc(PAPER, { lines: true })).doc;
  const out = applyFix(ordered, { kind: 'replace', find: 'Towels too [1].', text: 'Towels too [1, 4].' });
  assert.match(docText(out.doc), /Soap helps \[1\]\. Water matters \[2, 3\]\. Towels too \[1, 4\]\./);
  const twice = applyFix(out.doc, { kind: 'replace', find: 'Soap helps [1].', text: 'Soap helps a lot [1].' });
  assert.match(docText(twice.doc), /Soap helps a lot \[1\]\. Water matters \[2, 3\]\. Towels too \[1, 4\]\./);
});
