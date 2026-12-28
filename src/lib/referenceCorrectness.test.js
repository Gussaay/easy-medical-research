import test from 'node:test';
import assert from 'node:assert/strict';
import { citePapers } from './citedoc.js';
import { insertCitation as citeChapter } from './citeInsert.js';
import { newDoc, docText } from './tracked.js';
import { splitSections, analyseManuscript } from './manuscript.js';
import { parseReferenceList } from './verifier.js';
import { referencesOf, carryChecks } from './refsync.js';
import { dedupePapers } from './voice2.js';
import { libraryMatch, uncitedClaims } from './citationHealth.js';
import { citedNumbers } from './chapters.js';
import { citationMatch } from './submitCheck.js';
import { refsPerPart } from './thesisWriting.js';
import { citationAlerts, insertCitation } from './editorTools.js';
import { renumberDoc } from './renumber.js';

const firstTitle = 'عوامل خطر وفيات حديثي الولادة في المستشفيات';
const secondTitle = 'تقييم التغذية المبكرة لدى الأطفال في المجتمع';
const paper = (title, doi = '') => ({ title, doi, year: 2023, authors: [{ family: 'Ali', given: 'A' }] });
const refs = `1. Ali A. ${firstTitle}. 2023.\n2. Short.`;
const body = 'Introduction\nThe neonatal admission records were assessed.\nReferences\n' + refs;

test('Arabic title-only citations add the intended new reference and repeat citations reuse it', () => {
  const doc = newDoc(body, { lines: true });
  const out = citePapers(doc, paper(secondTitle), 'The neonatal admission records were assessed.', { order: false });
  assert.equal(out.numbers[0], 3);
  const after = docText(out.doc);
  const entries = parseReferenceList(splitSections(after).references);
  assert.equal(entries.length, 3);
  assert.match(entries[2].raw, new RegExp(secondTitle));
  const ret = citePapers(out.doc, paper(secondTitle), 'The neonatal admission records were assessed [3].', { order: false });
  assert.equal(referencesOf(ret.doc).length, 3);
  const local = citeChapter({ body: 'Claim.', start: 0, end: 6, paper: paper(secondTitle), references: refs });
  assert.equal(local.added, true);
  assert.equal(local.number, 3);
  assert.equal(libraryMatch({ raw: refs }, [paper(secondTitle)]), null);
  assert.equal(libraryMatch({ raw: refs }, [paper(firstTitle)])?.title, firstTitle);
});

test('DOIs normalize resolver URLs and do not conflate distinct DOI suffix punctuation', () => {
  const a = paper(firstTitle, 'https://doi.org/10.1234/A-B');
  const duplicate = paper('Different wording', 'doi:10.1234/a-b');
  const other = paper(firstTitle, '10.1234/ab');
  const without = paper(secondTitle);
  const papers = dedupePapers([a, duplicate, other, without, paper(secondTitle), paper(firstTitle), {}, {}]);
  assert.equal(papers.length, 6);
  assert.equal(libraryMatch({ doi: '10.1234/a-b', raw: '' }, [other, a]), a);
  assert.equal(libraryMatch({ doi: '10.1234/ab', raw: firstTitle }, [a]), null);
  assert.equal(libraryMatch({ raw: 'No title here' }, [{ title: '!!!' }]), null);
});

test('short entries survive all counts and verdicts carry only with actual matching evidence', () => {
  const doc = newDoc(body, { lines: true });
  const analysis = analyseManuscript(body);
  assert.equal(analysis.references.length, 2);
  const saved = referencesOf(doc);
  assert.equal(saved.length, 2);
  assert.deepEqual(carryChecks(saved, [{ state: 'verified' }, { state: 'mismatch' }], [...saved].reverse()).map((r) => r.state), ['mismatch', 'verified']);
  assert.deepEqual(carryChecks([{ raw: '...' }], [{ state: 'verified' }], [{ raw: '!!!' }]), [null]);
});

test('chapter and submit checks agree on bracket ranges and explicit list membership', () => {
  const refText = '1. Ali A. Example. 2020.\n3. Bakri B. Other. 2021.';
  const text = 'First claim [3]. More evidence [1-3].';
  assert.deepEqual(citedNumbers(text, 3), [1, 2, 3]);
  assert.deepEqual(citationMatch(text, refText).missing, ['2']);
  assert.deepEqual(refsPerPart([{ id: 'a', body: text }], refText).parts[0].missing, ['2']);
  assert.match(citationAlerts(text, [{ number: 1 }, { number: 3 }])[0].en, /Citation 2 is not/);
  assert.equal(insertCitation('Claim [1-3]', 11, 2).text, 'Claim [1-3]');
});

test('renumbering leaves appendix text untouched and own study findings are not citation claims', () => {
  const doc = newDoc('Introduction\nEvidence [2] then [1].\nReferences\n1. Ali A. Example. 2020.\n2. Bakri B. Other. 2021.\nAppendix A\nQuestionnaire [2].', { lines: true });
  const out = renumberDoc(doc);
  assert.equal(out.ok, true);
  assert.match(docText(out.doc), /Appendix A\nQuestionnaire \[2\]\./);
  assert.deepEqual(uncitedClaims({ title: 'Data analysis', body: 'The mortality rate was 23% among our study participants.' }), []);
});
