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
  // Each number says what it counts, so it reads against the list (review of 1.0.56).
  assert.match(report.items.find((i) => i.id === 'match').value, /^1 number cited in the text, 2 references in the list: 0 cited with no reference/);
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

test('results numbers are held against the row of the table they describe', async () => {
  const { paperTables, resultsAgainstTables, methodChecks } = await import('./methodcheck.js');
  const text = [
    'Results',
    'Table 1: Characteristics of the infants (n = 70)',
    '| Variable | n (%) |',
    '| Male | 38 (54.3) |',
    '| Female | 32 (45.7) |',
    '| Exclusive breastfeeding | 45 (64.3) |',
    'Of the infants, 54.3% were male (Table 1). Exclusive breastfeeding was reported for 60.0% of infants.',
    'A made-up figure of 12.5% has no row here.',
  ].join('\n');
  const tabs = paperTables(text);
  assert.equal(tabs.length, 1);
  assert.equal(tabs[0].name, 'Table 1');
  assert.deepEqual(tabs[0].rows.map((r) => r.label), ['Male', 'Female', 'Exclusive breastfeeding']);
  const cmp = resultsAgainstTables(text, tabs);
  assert.equal(cmp.differ.length, 1);
  assert.equal(cmp.differ[0].stated, 60);
  assert.equal(cmp.differ[0].row, 'Exclusive breastfeeding');
  const gaps = methodChecks(text, { sections: { results: text }, kind: 'draft' });
  assert.match(gaps.find((g) => g.id === 'results-table').en, /gives 60%, but Table 1, row "Exclusive breastfeeding", gives 45, 64.3/);
});

test('the direction check quotes the paper and stays quiet when the paper already says it', async () => {
  const { methodChecks } = await import('./methodcheck.js');
  const disc = 'Stunting was associated with poor feeding practice in this group.';
  const one = methodChecks(disc, { sections: { discussion: disc }, design: 'cross-sectional', kind: 'draft' }).find((g) => g.id === 'method-direction');
  assert.match(one.en, /Stunting was associated with poor feeding practice/);
  const said = `${disc} The cross-sectional design of this study cannot establish the direction of this association.`;
  assert.equal(methodChecks(said, { sections: { discussion: said }, design: 'cross-sectional', kind: 'draft' }).some((g) => g.id === 'method-direction'), false);
});

test('tables vs text on a real thesis layout: finds the formula mismatch, no false alarm for column groups', async () => {
  const { paperTables, resultsAgainstTables } = await import('./methodcheck.js');
  const text = [
    'Chapter (4) Result',
    'At the beginning of the study, 97.1% of infants received adequate feeding (more than 180 ml/kg/day). However, by the end of the study, this percentage declined to 85.7%. See table (8) figure (7)',
    'Table 6 : amount of feeding formula /kg/day',
    '| Date | Infant Who Feed more than 180 ml/kg/day | Infant Who Feeding less than 180 ml kg |',
    '| 15 January 2023 | 68 (97.1%) | 2 (2.9%) |',
    '| 15 February 2024 | 60 (85.7%) | 10 (14.3%) |',
    'All infants were exclusively fed on milk formula of different types, 26 (37.1%) of infants received standard milk formula while 44 (62.9%) received high calories formula. See table (9) figure (8)',
    'Table 7 : type of Formula milk',
    '| | Frequency | Percent |',
    '| high calorie infant formula | 14 | 20 % |',
    '| regular infant formula | 56 | 80 % |',
    '| Total | 70 | 100 % |',
    'Out of 70 infants, 45 (64.3%) were considered as having failure to thrive.',
    'Table 9 : frequency of failure to thrive in study population',
    '| | Frequency | Percent |',
    '| failure to thrive | 45 | 64.3 % |',
    '| no failure to thrive | 25 | 35.7 % |',
    'Table 13 : association between mean feeding amount per /kg/day and FTT',
    '| mean amount of milk/kg/day | no failure to thrive | failure to thrive | Total | P value |',
    '| feeding less than 180 ml/kg/day | 5 (7.1%) | 1 (1.4%) | 6 (8.6%) | 0.011 |',
    '| feeding more than 180 ml/kg/day | 20 (28.6%) | 44 (62.9%) | 64 (91.4%) | |',
  ].join('\n');
  const tabs = paperTables(text);
  assert.equal(tabs.length, 4);
  const r = resultsAgainstTables(text, tabs);
  assert.equal(r.differ.length, 1);
  assert.equal(r.differ[0].stated, 37.1);
  assert.match(r.differ[0].row, /high calorie/);
});

test('when OpenAlex turns the app away, every reference still gets its look within the time (owner test 1.0.65: 7 of 69)', async () => {
  const { referenceTexts } = await import('./sources.js');
  const real = globalThis.fetch;
  const words = Array.from({ length: 40 }, (_, i) => `word${i}`).join(' ');
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('openalex')) return { ok: false, status: 403, json: async () => ({}) };
    if (u.includes('europepmc') && u.includes('fullTextXML')) return { ok: false, status: 404 };
    if (u.includes('europepmc')) {
      await new Promise((r) => setTimeout(r, 60));
      const title = (decodeURIComponent(u).match(/TITLE:"([^"]+)"/) || [])[1] || 'T';
      return { ok: true, status: 200, json: async () => ({ resultList: { result: [{ abstractText: words, title, doi: '' }] } }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  try {
    const refs = Array.from({ length: 69 }, (_, i) => ({ number: i + 1, title: `A long enough reference title number ${i + 1} here`, ...(i % 2 ? { doi: `10.1/${i}` } : {}) }));
    const out = await referenceTexts(refs, { budgetMs: 6000, fullTexts: 0 });
    assert.equal(out.sources.length, 69);
    assert.equal(out.ranOut, false);
  } finally { globalThis.fetch = real; }
});
