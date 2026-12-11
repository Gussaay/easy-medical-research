import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseReferenceList, samePages, setVerifierWait, titleGuess, verifyReference } from './verifier.js';

setVerifierWait(async () => {});
const json = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => body });
const route = (table) => async (url) => {
  for (const [part, answer] of table) if (url.includes(part)) return typeof answer === 'function' ? answer(url) : answer;
  return json({}, 404);
};

const BOOK = '5. Cogill B, Bruce. Anthropometric indicators measurement guide. Food and nutrition technical assistance project. Washington DC: Academy for educational development; 2003. Available: http://www.ergo-eg.com/uploads/books/anthro_1.pdf';
const AFP = '10. Cole SZ, Lanham JS. Failure to Thrive: An Update. AFP. 2011;83: 829–834.';

test('titles and pages are read the way a person would', () => {
  assert.equal(titleGuess(BOOK), 'Anthropometric indicators measurement guide');
  assert.equal(titleGuess(AFP), 'Failure to Thrive: An Update');
  assert.ok(samePages('829–834', '829-34'));
  assert.ok(!samePages('829-834', '929-34'));
});

test('a book that Crossref does not have is found in Google Books', async () => {
  globalThis.fetch = route([
    ['api.crossref.org', json({ message: { items: [{ title: ['Something else entirely'], score: 12 }] } })],
    ['europepmc', json({ resultList: { result: [] } })],
    ['openalex', json({ results: [] })],
    ['googleapis.com/books', json({ items: [{ volumeInfo: { title: 'Anthropometric Indicators Measurement Guide', authors: ['Bruce Cogill'], publishedDate: '2003', publisher: 'FANTA' } }] })],
  ]);
  const [entry] = parseReferenceList(BOOK);
  const r = await verifyReference(entry);
  assert.equal(r.state, 'verified');
  assert.equal(r.index, 'Google Books');
});

test('a paper with no DOI is found in PubMed, short page numbers included', async () => {
  globalThis.fetch = route([
    ['api.crossref.org', json({ message: { items: [] } })],
    ['europepmc', json({ resultList: { result: [{ title: 'Failure to thrive: an update.', pubYear: '2011', pageInfo: '829-34', journalInfo: { volume: '83', issue: '7', journal: { isoabbreviation: 'Am Fam Physician' } }, authorList: { author: [{ lastName: 'Cole', initials: 'SZ' }] } }] } })],
  ]);
  const [entry] = parseReferenceList(AFP);
  const r = await verifyReference(entry);
  assert.equal(r.state, 'verified');
  assert.equal(r.index, 'PubMed');
});

test('a busy service is asked again instead of giving up', async () => {
  let calls = 0;
  globalThis.fetch = route([
    ['api.crossref.org', () => { calls += 1; return calls < 3 ? json({}, 503) : json({ message: { items: [{ title: ['Failure to Thrive: An Update'], score: 90, issued: { 'date-parts': [[2011]] }, page: '829-834' }] } }); }],
  ]);
  const [entry] = parseReferenceList(AFP);
  const r = await verifyReference(entry);
  assert.equal(calls, 3);
  assert.equal(r.state, 'verified');
});

test('only when no service answers is it "could not check"', async () => {
  globalThis.fetch = async () => { throw new Error('offline'); };
  const [entry] = parseReferenceList(AFP);
  const r = await verifyReference(entry);
  assert.equal(r.state, 'could-not-check');
  assert.deepEqual(r.unanswered, ['Crossref', 'PubMed', 'OpenAlex', 'Google Books']);
});

test('a report found nowhere but whose own link is archived counts as found', async () => {
  globalThis.fetch = route([
    ['api.crossref.org', json({ message: { items: [] } })],
    ['europepmc', json({ resultList: { result: [] } })],
    ['openalex', json({ results: [] })],
    ['googleapis.com/books', json({}, 429)],
    ['archive.org/wayback', json({ archived_snapshots: { closest: { available: true, status: '200', timestamp: '20190301000000' } } })],
  ]);
  const [entry] = parseReferenceList(BOOK);
  const r = await verifyReference(entry);
  assert.equal(r.state, 'verified');
  assert.equal(r.source, 'archive');
  assert.equal(r.archivedYear, 2019);
});

test('details that differ are checked in a second index', async () => {
  const crossref = json({ message: { items: [{ title: ['Failure to Thrive: An Update'], score: 90, issued: { 'date-parts': [[2011]] }, page: '900-910' }] } });
  const pubmedSame = json({ resultList: { result: [{ title: 'Failure to thrive: an update', pubYear: '2011', pageInfo: '829-34' }] } });
  globalThis.fetch = route([['api.crossref.org', crossref], ['europepmc', pubmedSame]]);
  const [entry] = parseReferenceList(AFP);
  const ok = await verifyReference(entry);
  assert.equal(ok.state, 'verified');
  assert.match(ok.note, /PubMed matches yours/);

  globalThis.fetch = route([['api.crossref.org', crossref], ['europepmc', json({ resultList: { result: [{ title: 'Failure to thrive: an update', pubYear: '2011', pageInfo: '900-10' }] } })]]);
  const bad = await verifyReference(entry);
  assert.equal(bad.state, 'mismatch');
  assert.equal(bad.confirmedBy, 'PubMed');
});
