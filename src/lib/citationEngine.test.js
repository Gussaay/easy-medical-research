import test from 'node:test';
import assert from 'node:assert/strict';
import { scanCitations, matchCitations, authorYearKeys, hasCitation } from './citationEngine.js';
import { citationAudit, parseReferenceList } from './verifier.js';
import { citationMatch } from './submitCheck.js';
import { refsPerPart } from './thesisWriting.js';
import { citationAlerts } from './editorTools.js';
import { citePapers } from './citedoc.js';
import { insertCitation } from './citeInsert.js';
import { newDoc, docText } from './tracked.js';
import { renumberDoc } from './renumber.js';
import { uncitedClaims } from './citationHealth.js';
import { sentencesNeedingSource } from './claimneeds.js';
import { findCitations, restyleText } from './restyle.js';
import { verifyNewBatch, startVerify, recheck, jobOf } from './verifyrunner.js';
import { getStore, setStore } from './store.js';
import { usedIn } from './limits.js';

const list = '1. Smith J. Alpha. 2020.\n2. Omer K. Beta. 2021.\n3. Ali A. Gamma. 2022.';
const authorList = 'Smith, J. (2020a). A neonatal study.\nSmith, J. (2020b). A second neonatal study.\nOmer, K. (2021). A separate study.\nعلي، س. (2022). بحث في وفيات حديثي الولادة.';

test('whole-document citation mode agrees across Verify, Submit, chapter report and editor', () => {
  const chapters = [
    { id: 'intro', title: 'Introduction', body: 'Previous studies found a mortality difference between these infants (3).' },
    { id: 'methods', title: 'Methods', body: 'The study uses an approach that was previously published (1).' },
    { id: 'discussion', title: 'Discussion', body: 'Earlier work produced a comparable estimate (2). This result needs a source (9).' },
  ];
  const text = chapters.map((c) => c.body).join('\n');
  const refs = parseReferenceList(list);
  assert.deepEqual(scanCitations(text, { maxListed: 3 }).order, [3, 1, 2, 9]);
  const audit = citationAudit(text, list);
  const submit = citationMatch(text, list);
  const parts = refsPerPart(chapters, list);
  assert.equal(audit.citationGroups, submit.cited);
  assert.deepEqual(submit.missing, ['9']);
  assert.deepEqual(parts.parts.map((p) => p.cited), [1, 1, 2]);
  assert.deepEqual(parts.parts[2].missing, ['9']);
  assert.equal(parts.uncited.length, 0);
  assert.match(citationAlerts(chapters[2].body, refs, text)[0].en, /Citation 9/);
});

test('uncertain numeric parentheses are not automatically rewritten or counted as confirmed sources', () => {
  const text = 'The group had a median of 6 and total count (12). Earlier work noted a finding (1).';
  const match = citationMatch(text, list);
  assert.equal(match.cited, 0);
  assert.deepEqual(match.ambiguous, ['(1)']);
  assert.equal(hasCitation('The result was measured (1).'), false);
  const doc = newDoc('Introduction\nEvidence [3]. Uncertain result (1).\nReferences\n' + list, { lines: true });
  const renumbered = renumberDoc(doc);
  assert.equal(renumbered.reason, 'ambiguous-citations');
  assert.equal(docText(renumbered.doc), docText(doc));
  assert.deepEqual(scanCitations('Table (2). n = (8). Estimate (8) mg. Claim [٢].').order, [2]);
});

test('author-year grouped, narrative, Arabic, institution and suffix identities are checked exactly', () => {
  const entries = parseReferenceList(authorList);
  assert.equal(entries.length, 4);
  const body = 'Smith (2020b) reported this. Other research (Omer, 2021; علي، 2022).';
  assert.deepEqual(authorYearKeys(body), ['Smith 2020b', 'Omer 2021', 'علي 2022']);
  const match = matchCitations(body, entries);
  assert.deepEqual(match.missingAuthors, []);
  assert.equal(match.uncited.length, 1);
  assert.match(match.uncited[0].raw, /2020a/);
  const unknown = citationMatch('Other work (Smith, 2020a; Reed, 2021).', authorList);
  assert.deepEqual(unknown.missing, ['Reed 2021']);
  assert.deepEqual(authorYearKeys('See (WHO, 2020). Year (2020). Table (2021).'), ['WHO 2020']);
  assert.deepEqual(authorYearKeys('Previously (علي، ٢٠٢٢).'), ['علي 2022']);
  assert.deepEqual(parseReferenceList('المراجع\n١. علي أ. دراسة حديثي الولادة. 2020.\n٢. عمر ب. دراسة أخرى. 2021.').map((r) => r.number), [1, 2]);
});

test('mixed citation styles do not hide author-year sources or count numerical values', () => {
  const body = 'First [1]. Earlier research (Omer, 2021). In the data table (3).';
  const match = citationMatch(body, list);
  assert.equal(match.cited, 2);
  assert.deepEqual(match.uncited, [3]);
  assert.equal(citationAudit(body, list).findings.filter((f) => f.kind === 'listed-not-cited').length, 1);
  const twins = 'Smith, J. (2020). A.\nSmith, K. (2020). B.';
  assert.deepEqual(citationMatch('Evidence (Smith, 2020).', twins).ambiguous, ['Smith 2020']);
});

test('local chapter citation and tracked paper citation allocate the same entry and do not duplicate it', () => {
  const paper = { title: 'Gamma', year: 2022, authors: [{ family: 'Ali', given: 'A' }], doi: '10.1234/gamma' };
  const refs = list + '\n4. Ali A. Gamma. 2022. doi:10.1234/gamma';
  const text = 'Neonatal outcome was measured.';
  const local = insertCitation({ body: text, references: refs, start: 0, end: text.length, paper });
  const doc = newDoc('Introduction\n' + text + '\nReferences\n' + refs, { lines: true });
  const tracked = citePapers(doc, paper, text, { order: false });
  assert.equal(local.number, tracked.numbers[0]);
  assert.equal(local.added, false);
  assert.match(docText(tracked.doc), /measured \[4\]\./);
});

test('claim warnings use one detector, not an unrelated final citation or the study’s own results', () => {
  const body = 'The mortality rate in a published study was 46% among neonates. Access elsewhere was measured [1].';
  assert.deepEqual(uncitedClaims({ title: 'Literature review', body }), sentencesNeedingSource(body).map((x) => x.text));
  assert.match(uncitedClaims({ title: 'Literature review', body })[0], /46%/);
  assert.deepEqual(uncitedClaims({ title: 'Data analysis', body }), []);
  assert.equal(sentencesNeedingSource('In our study the mortality rate was 46% among neonates.').length, 0);
});

test('restyling leaves uncertain and narrative grammar unchanged instead of guessing', () => {
  const refs = [{title:'A',year:2020,authors:[{family:'Smith'}]}, {title:'B',year:2021,authors:[{family:'Ali'}]}];
  const text = 'Smith (2020) reported results. Earlier work (1).';
  assert.equal(findCitations(text, refs).every((g) => g.targets === null), true);
  assert.equal(restyleText(text, refs, 'vancouver').text, text);
});

test('all manual reference entry paths honor allowance before lookup, and refused recheck preserves verdicts', async () => {
  // Isolated test store and synthetic records; no production or external calls.
  const disk = new Map();
  globalThis.localStorage = {getItem:k=>disk.get(k)??null,setItem:(k,v)=>disk.set(k,String(v)),removeItem:k=>disk.delete(k)};
  setStore('limitsConfig', { mode: 'on', free: { refChecks: 0 } });
  setStore('meters', {});
  const oldFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error('unexpected lookup'); };
  try {
    await assert.rejects(() => verifyNewBatch(parseReferenceList(list)), { name: 'LimitError' });
    assert.equal(startVerify('project:limited', list).state, 'limit');
    setStore('verifyJobs', { 'project:done': { references:list, paperAt:7, scope:'project:done', state:'done', results:[{number:1,raw:'Smith J. Alpha. 2020.',state:'verified'}], total:1,done:1 } });
    const denied = recheck('project:done');
    assert.equal(denied.blockedRecheck, true);
    assert.equal(jobOf('project:done').results[0].state, 'verified');
    assert.equal(calls, 0);
    assert.equal(usedIn(getStore('meters', {}), 'refChecks'), 0);
  } finally { globalThis.fetch = oldFetch; }
});

test('background and cached verdicts follow exact bibliography wording, never the old number or DOI alone', async () => {
  const { checksFromJob } = await import('./enhance.js');
  const { carryChecks } = await import('./refsync.js');
  const [a,b] = parseReferenceList('1. Smith J. Alpha. 2020. doi:10.1234/abc\n2. Omer K. Beta. 2021.');
  const aa = {...a, raw: a.raw.replace('2020', '2019'), year:2019};
  const results = [{...a,state:'verified'}, {...b,state:'mismatch'}];
  assert.equal(checksFromJob([aa], results), null);
  assert.deepEqual(checksFromJob([{...b,number:1},{...a,number:2}], results).map((r) => r.state), ['mismatch','verified']);
  assert.deepEqual(carryChecks([a,b], results, [aa]), [null]);
});

test('manual cursor citation uses the selected bibliography entry and document style', async () => {
  const { insertCitation: insert } = await import('./editorTools.js');
  const { documentCiteStyle, existingReferenceMarker } = await import('./cite.js');
  const refs = parseReferenceList(authorList);
  assert.equal(documentCiteStyle('An uncited paragraph.', refs.map((r) => ({...r,numbered:false}))), 'author-year');
  assert.equal(existingReferenceMarker(refs[1], 'author-year'), '(Smith, 2020b)');
  assert.equal(insert('Previous study.', 14, 2, { style: 'author-year', ref: refs[1] }).text, 'Previous study (Smith, 2020b).');
  assert.equal(insert('Prior work (2)', 14, 3, { style: 'paren', ref: {number:3} }).text, 'Prior work (2,3)');
  assert.equal(existingReferenceMarker({ number: 1, raw: '' }, 'author-year'), '');
});
