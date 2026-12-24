import test from 'node:test';
import assert from 'node:assert/strict';
import { earlierWork, labelledOf, missingRows, partNow, prismaOf, reviewCounts, reviewParts, studiesUrl, studyOf } from './studies.js';

const rec = (id, family = id) => ({ id, title: `Zinc trial ${id}`, year: 2020, authors: [{ family }], sources: ['pubmed'] });
const review = (screen = {}, extra = {}) => ({ id: 'r', state: 'harvested', records: ['a', 'b', 'c'].map((x) => rec(x)), identified: 5, duplicates: 2, bySource: { pubmed: 5 }, screen, oa: {}, ...extra });

test('What a project is made of comes from the person first, then from the uploaded paper', () => {
  assert.equal(studyOf({ study: 'review' }), 'review');
  assert.equal(studyOf({ manuscript: { analysis: { design: { id: 'sr' } } } }), 'review');
  assert.equal(studyOf({ manuscript: { analysis: { design: { id: 'case-report' } } } }), 'case');
  assert.equal(studyOf({ study: 'data', manuscript: { analysis: { design: { id: 'sr' } } } }), 'data');
  assert.equal(studyOf(null), 'data');
});

test('The counts always add up to the records gathered', () => {
  const r = review({ a: { decision: 'include' }, b: { decision: 'exclude' } });
  const c = reviewCounts(r);
  assert.deepEqual([c.found, c.duplicates, c.records, c.toScreen, c.included, c.excluded], [5, 2, 3, 1, 1, 1]);
  assert.equal(c.toScreen + c.included + c.excluded, c.records);
  const later = reviewCounts(review({ a: { decision: 'include', fullText: 'exclude', fullReason: 'No outcome' }, b: { decision: 'exclude' }, c: { decision: 'include' } }));
  assert.equal(later.toScreen + later.included + later.excluded, later.records);
  assert.equal(reviewCounts(null).records, 0);
});

test('The part to do now follows the work, and an AI suggestion is not a decision', () => {
  assert.equal(partNow(null), 'gather');
  assert.equal(partNow(review({ a: { ai: 'include' }, b: { ai: 'exclude' }, c: { ai: 'exclude' } })), 'screen');
  const done = { a: { decision: 'include' }, b: { decision: 'exclude' }, c: { decision: 'exclude' } };
  assert.equal(partNow(review(done)), 'extract');
  const judged = { robAssessments: [{ study: 'a 2020', domains: ['Low', 'High'] }] };
  assert.equal(partNow(review(done), judged), 'combine');
  assert.equal(partNow(review(done), { robAssessments: [{ study: 'a 2020', domains: ['Low', ''] }] }), 'extract');
  // A study's name with no numbers is not a pooled result.
  assert.equal(reviewParts(review(done), { ...judged, metaStudies: [{ label: 'a' }, { label: 'b' }] })[3].state, 'now');
});

test('Decisions are read in the order they were made', () => {
  const r = review({ a: { decision: 'exclude', at: 30, reason: 'Wrong design' }, b: { decision: 'include', at: 10 }, c: { decision: 'exclude', at: 20 } });
  assert.deepEqual(labelledOf(r, { a: 'text' }).map((x) => [x.paper.id, x.label]), [['b', 'include'], ['c', 'exclude'], ['a', 'exclude']]);
  assert.equal(labelledOf(r, { a: 'text' })[2].paper.abstract, 'text');
});

test('Included studies are added as rows once, also when the row was typed by hand', () => {
  const kept = [rec('a', 'Ali'), rec('b', 'Omer')];
  const rows = missingRows([{ label: 'ali 2020' }], kept, () => ({ a: '' }));
  assert.deepEqual(rows, [{ a: '', label: 'Omer 2020', recordId: 'b' }]);
  assert.equal(missingRows(rows.concat({ label: 'renamed', recordId: 'a' }), kept).length, 0);
});

test('PRISMA takes the review’s own counts and keeps the registers typed by hand', () => {
  const p = prismaOf(review({ a: { decision: 'include' } }), { registers: 4, databases: 999 });
  assert.equal(p.databases, 5);
  assert.equal(p.registers, 4);
  assert.equal(p.screened, 1);
});

test('Example numbers are never offered as the person’s earlier work', () => {
  const store = { metaStudies: [{ label: 'Study A 2020', a: 10 }, { label: 'Study B 2022' }], gradeRows: [{ outcome: 'Mortality', effect: 'RR 0.82 (0.70–0.96)' }], dtaStudies: [{ label: 'Study A' }], networkContrasts: [{ treat1: 'Placebo', treat2: 'Drug A' }] };
  assert.deepEqual(earlierWork((k) => store[k]), {});
  assert.deepEqual(Object.keys(earlierWork((k) => ({ metaStudies: [{ label: 'Ali 2019', a: 3 }], robAssessments: [{ study: 'x' }] }[k]))), ['metaStudies', 'robAssessments']);
});

test('Every old link to the pipeline, screening and meta-analysis pages opens its part', () => {
  assert.equal(studiesUrl('/pipeline'), '/studies');
  assert.equal(studiesUrl('/pipeline', '?topic=zinc%20x'), '/studies?topic=zinc%20x');
  assert.equal(studiesUrl('/pipeline', '?open=oa'), '/studies?at=extract&show=texts');
  assert.equal(studiesUrl('/screening'), '/studies?at=screen');
  assert.equal(studiesUrl('/meta'), '/studies?at=combine&show=meta');
  assert.equal(studiesUrl('/meta', '?tab=rob'), '/studies?at=extract&show=rob');
});
