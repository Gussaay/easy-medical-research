import test from 'node:test';
import assert from 'node:assert/strict';
import { projectSubmitInput, submitReport, submitReportText } from './submitCheck.js';
import { trustReport } from './trustReport.js';

// Made-up paper: two references, one of them never cited.
const TEXT = [
  'Introduction', 'A made-up claim [1].', '',
  'References', '1. Alpha A. A made-up title. Example J. 2019;1:1-5.', '2. Beta B. Another made-up title. Example J. 2020;2:6-9.',
].join('\n');

test('one reference never cited reads in the singular', () => {
  const input = projectSubmitInput({ id: 'p1', manuscript: { at: 1 } }, { text: TEXT });
  const report = submitReport({ body: input.body, referencesText: input.referencesText });
  assert.match(report.items.find((i) => i.id === 'match').value, /1 reference never cited/);
  assert.match(report.items.find((i) => i.id === 'flaws').value, /^2 references:/);
});

test('data completeness reads the project\'s own data file, not every dataset', () => {
  const datasets = [
    { id: 'd1', fields: [{ name: 'age' }], records: [{ values: { age: 3 } }, { values: { age: '' } }] },
    { id: 'd2', fields: [{ name: 'x' }], records: [{ values: { x: 1 } }] },
  ];
  const withData = projectSubmitInput({ id: 'p1', dataId: 'd1', manuscript: { at: 1 } }, { text: TEXT, datasets });
  assert.deepEqual(withData.datasets.map((d) => d.id), ['d1']);
  const t = trustReport({ datasets: withData.datasets });
  assert.match(t.items.find((i) => i.id === 'data').value, /50% of cells filled across 2 records/);

  const none = projectSubmitInput({ id: 'p2', manuscript: { at: 1 } }, { text: TEXT, datasets });
  assert.equal(none.datasets.length, 0);
  const t2 = trustReport({ datasets: none.datasets });
  const report = submitReport({ body: none.body, referencesText: none.referencesText, trustItems: t2.items, inProject: true });
  const data = report.items.find((i) => i.id === 'trust-data');
  assert.equal(data.state, 'unchecked');
  assert.equal(data.value, 'No data file added to this project');
});

test('outside a project, no data says no data file yet, and the fix says where to add it', () => {
  const t = trustReport({ datasets: [] });
  const data = t.items.find((i) => i.id === 'data');
  assert.equal(data.value, 'No data file added yet');
  assert.match(data.fix, /Add your data file/);
});

test('reference checks count one per reference of the paper', () => {
  const project = { id: 'p1', manuscript: { at: 1, analysis: { references: [{}, {}] },
    checks: [{ state: 'verified' }, { state: 'mismatch' }, { state: 'verified' }, { state: 'verified' }] } };
  const input = projectSubmitInput(project, { text: TEXT });
  assert.deepEqual(input.verifyRun.counts, { verified: 1, mismatch: 1 });
});

test('references added by suggested changes not yet accepted are named', () => {
  const now = TEXT.replace('A made-up claim [1].', 'A made-up claim [1]. More [3].') + '\n3. Gamma C. A suggested made-up title. Example J. 2021;3:1-4.';
  const input = projectSubmitInput({ id: 'p1', manuscript: { at: 1 } }, { text: now, original: TEXT });
  assert.equal(input.refsBefore, 2);
  const report = submitReport({ body: input.body, referencesText: input.referencesText, refsBefore: input.refsBefore });
  const flaws = report.items.find((i) => i.id === 'flaws');
  assert.match(flaws.value, /^3 references:/);
  assert.equal(flaws.note, '2 references before the suggested changes not yet accepted');
  assert.match(submitReportText(report), /\(2 references before the suggested changes not yet accepted\)/);
  // With no pending change there is no note.
  const same = projectSubmitInput({ id: 'p1', manuscript: { at: 1 } }, { text: TEXT, original: TEXT });
  assert.equal(same.refsBefore, null);
});

test('an originality check not run on this device says so inside a project', () => {
  const t = trustReport({});
  const report = submitReport({ trustItems: t.items, inProject: true });
  assert.equal(report.items.find((i) => i.id === 'trust-originality').value, 'Not run on this device yet');
  const outside = submitReport({ trustItems: t.items });
  assert.equal(outside.items.find((i) => i.id === 'trust-originality').value, 'Not marked as run');
});

// ---------- review 1.0.55 (P0) ----------
import { addedNames, checkReply, needsOwnCheck } from './fullreview.js';
import { acceptExcept, changeCount } from './tracked.js';
import { paperWords } from './manuscript.js';
import { analysisCounts } from './enhance.js';

test('swapping numbers, or bringing in a place name, is checked one by one', () => {
  assert.equal(needsOwnCheck('45 of 70 mothers', '70 of 45 mothers'), true);
  assert.equal(needsOwnCheck('the study was done in the hospital', 'the study was done in Omdurman hospital'), true);
  assert.deepEqual(addedNames('in the hospital', 'in Omdurman hospital'), ['Omdurman']);
  assert.equal(needsOwnCheck('45 of 70 mothers was breastfed', '45 of 70 mothers were breastfed'), false);
  const passage = 'Of the infants, 45 of 70 were exclusively breastfed in the hospital.';
  const out = checkReply({ summary: '', fixes: [
    { find: '45 of 70 were', replace: '70 of 45 were', why: 'x' },
    { find: 'in the hospital', replace: 'in Omdurman hospital', why: 'x' },
    { find: 'were exclusively breastfed', replace: 'were breastfed exclusively', why: 'x' },
  ] }, passage, 'u');
  assert.deepEqual(out.items.map((i) => i.flag), ['numbers', 'name', '']);
});

test('Accept all leaves changes to numbers and added names for one by one', () => {
  const doc = { paras: [
    { id: 'a', o: '45 of 70 mothers', t: '70 of 45 mothers' },
    { id: 'b', o: 'in the hospital', t: 'in Omdurman hospital' },
    { id: 'c', o: 'the mothers was happy', t: 'the mothers were happy' },
    { id: 'd', o: 'no change' },
  ] };
  const out = acceptExcept(doc, (p) => needsOwnCheck(p.o, p.t));
  assert.equal(out.held, 2);
  assert.equal(changeCount(out.doc), 2);
  assert.equal(out.doc.paras.find((p) => p.id === 'c').o, 'the mothers were happy');
});

test('one word count: the words before the reference list', () => {
  assert.equal(paperWords('One two three.\nReferences\n1. Alpha A. A title. J. 2019.'), 3);
});

test('a stopped originality check lets the analysis reach 100% and is named', () => {
  const c = analysisCounts({ refsTotal: 2, refsDone: 2, units: [], hasKey: false, originality: 'stopped' });
  assert.equal(c.finished, true);
  assert.equal(c.parts.find((p) => p.id === 'originality').stopped, true);
});

test('the originality reading stops at its time budget and says which references were not read', async () => {
  const { referenceTexts } = await import('./sources.js');
  const real = globalThis.fetch;
  globalThis.fetch = () => Promise.reject(new Error('offline'));
  try {
    const out = await referenceTexts([{ number: 1, doi: '10.1/x', title: 'A made-up title long enough to search' }], { budgetMs: -1 });
    assert.equal(out.ranOut, true);
    assert.deepEqual(out.status[0], { number: 1, state: 'not-read', why: 'time' });
  } finally { globalThis.fetch = real; }
});

test('a request that never answers is stopped by its time limit', async () => {
  const { timedFetch } = await import('./sources.js');
  const real = globalThis.fetch;
  globalThis.fetch = (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('timed out'))));
  // AbortSignal.timeout does not keep the test process awake on its own.
  const awake = setTimeout(() => {}, 1000);
  try {
    await assert.rejects(timedFetch('https://example.invalid', 30), /timed out/);
  } finally { globalThis.fetch = real; clearTimeout(awake); }
});
