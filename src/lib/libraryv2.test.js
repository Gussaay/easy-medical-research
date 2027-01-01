// The v2 library pipeline (scripts/library/v2, agent-functions/core additions),
// run with the app's tests: node --test src/lib/*.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { budgetFor, requireBudget, validateRun, withinCap, budgetFromEnv, BudgetMissing } from '../../scripts/library/v2/budget.mjs';
import { stopRequested, checkStop, Stopped } from '../../scripts/library/v2/stop.mjs';
import { ledgerLine, appendLedger, ledgerTotal, recordBatch, LEDGER_FILE } from '../../scripts/library/v2/ledger.mjs';
import { evidenceType, rankInputs, rankPapers, applyCap, capsFor, DEFAULT_CAP } from '../../scripts/library/v2/rank.mjs';
import { applyStatuses, retractionOf, statusQuery, readStatusResponse } from '../../scripts/library/v2/status.mjs';
import { judgeAgreement, calibrationState, calibrationNote, setHash, CALIBRATION_MIN, SUPPORTS, DOES_NOT } from '../../scripts/library/v2/calibration.mjs';
import { licencePolicy, licenceMode, servableFor, pendingLicence, COMMERCIAL } from '../../agent-functions/core/licence.js';
import { prefilter, topicsFor } from '../../agent-functions/core/prefilter.js';
import { retrieve, LIMITS } from '../../agent-functions/core/agent.js';
import { cacheKey, cacheFresh } from '../../agent-functions/core/cache.js';
import { jurisdictionFor, citationOf, topicsOf, peerReviewOf, passageFields, paperFields, PASSAGE_FIELDS, PAPER_FIELDS } from '../../scripts/library/v2/schema.mjs';
import { labelled } from '../../agent-functions/core/agent.js';
import { splitRow, parseScimago, listYearOf, journalTypeOf, journalFieldsFor, normIssn } from '../../scripts/library/v2/journals.mjs';
import { answerPrompt } from '../../agent-functions/core/prompts.js';

const tmp = () => mkdtempSync(join(tmpdir(), 'v2-'));

// ---- budget -------------------------------------------------------------------
test('v2 budget: no block, no run; a phase missing its keys refuses', () => {
  // 'harvest' implies 'merge', and an implied phase needs its own budget entry: the
  // run below carries merge.maxPapers for that reason.
  const run = { steps: ['harvest', 'embed'], budget: { harvest: { shards: 5, jobMinutes: 1650 }, embed: { maxPassages: 30000, maxSpendUsd: 0 }, merge: { maxPapers: 1300 } } };
  assert.equal(validateRun(run).ok, true);
  assert.equal(budgetFor(run, 'embed').budget.maxPassages, 30000);

  const missing = { steps: ['harvest', 'embed'], budget: { harvest: { shards: 5, jobMinutes: 1650 } } };
  const v = validateRun(missing);
  assert.equal(v.ok, false);
  assert.match(v.problems[0], /embed/);
  assert.throws(() => requireBudget(missing, 'embed'), BudgetMissing);

  // a key present but not a number is missing
  assert.equal(budgetFor({ budget: { load: { maxWrites: 'many' } } }, 'load').ok, false);
  // an unknown phase is refused rather than silently unbudgeted
  assert.match(budgetFor({ budget: {} }, 'nonsense').problem, /unknown phase/);
  // a step the pipeline knows but the run does not budget is refused
  assert.equal(validateRun({ steps: ['load'], budget: {} }).ok, false);
  // no steps at all is refused
  assert.equal(validateRun({ budget: {} }).ok, false);
  assert.equal(withinCap(9, 10), true);
  assert.equal(withinCap(10, 10), false);
});

test('v2 budget: a phase reads the run file when no BUDGET is passed, and BUDGET wins when it is', () => {
  const dir = tmp();
  const file = join(dir, 'run.json');
  writeFileSync(file, JSON.stringify({ steps: ['floor'], budget: { floor: { maxQuestions: 368 } } }));
  assert.equal(budgetFromEnv('floor', { RUN_FILE: file }).maxQuestions, 368);
  assert.throws(() => budgetFromEnv('floor', { RUN_FILE: join(dir, 'missing.json') }), BudgetMissing);
  assert.throws(() => budgetFromEnv('embed', { RUN_FILE: file }), BudgetMissing);
  const passed = JSON.stringify({ budget: { floor: { maxQuestions: 5 } } });
  assert.equal(budgetFromEnv('floor', { BUDGET: passed, RUN_FILE: file }).maxQuestions, 5);
});

// ---- kill switch --------------------------------------------------------------
test('v2 kill switch: the file is read fresh every time', () => {
  const dir = tmp();
  const file = join(dir, 'library-stop.json');
  assert.equal(stopRequested(file).stopped, false);
  assert.equal(checkStop(file), false);
  writeFileSync(file, JSON.stringify({ reason: 'stop spending' }));
  assert.deepEqual(stopRequested(file), { stopped: true, reason: 'stop spending' });
  assert.throws(() => checkStop(file), Stopped);
  // a file that is not JSON still stops the run
  writeFileSync(file, 'stop');
  assert.equal(stopRequested(file).stopped, true);
  assert.match(stopRequested(file).reason, /not readable/);
});

// ---- ledger -------------------------------------------------------------------
test('v2 ledger: one line per batch, with the running total and the cap', () => {
  // The ledger's default path is relative to the working directory, so this test runs
  // inside its own temp directory: otherwise it reads the repository's real ledger and
  // asserts a running total that belongs to the pipeline, not to the test.
  const dir = tmp();
  const cwd = process.cwd();
  process.chdir(dir);
  try {
  // The running total is every ledger file of the library, by design (a shard's total is
  // the library's, not its own), so this test uses a library of its own and writes
  // through the default path inside the temp directory.
  const lib = `test-${process.pid}-${Date.now()}`;
  const file = LEDGER_FILE(lib);
  const first = appendLedger(ledgerLine({ phase: 'embed', model: 'gemini-embedding-001', units: 100, unit: 'passages', inputTokens: 15000, costUsd: 0.002, cap: 30000, capUnit: 'passages', library: lib }));
  const second = appendLedger(ledgerLine({ phase: 'embed', units: 50, unit: 'passages', costUsd: 0.001, cap: 30000, capUnit: 'passages', library: lib, stopReason: 'cap reached' }));
  assert.equal(first.totalUsd, 0.002);
  assert.equal(second.totalUsd, 0.003);
  assert.equal(second.stopReason, 'cap reached');
  const lines = readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(lines.length, 2);
  assert.equal(lines[0].phase, 'embed');
  assert.equal(lines[0].cap, 30000);
  assert.ok(lines[0].ts);
  assert.deepEqual(ledgerTotal(file).units, { embed: 150 });
  // no LEDGER_COMMIT: the line is written and nothing is committed
  const r = recordBatch({ phase: 'load', units: 200, unit: 'writes', library: lib }, { file, env: {} });
  assert.equal(r.commit.committed, false);
  } finally { process.chdir(cwd); }
});

// ---- ranking and caps ---------------------------------------------------------
const ARI = /pneumonia|respiratory|oxygen/i;
test('v2 rank: title hits, then abstract hits, then evidence type, then recency, then cites, then PMCID', () => {
  assert.equal(evidenceType(['Systematic Review'], ''), 'systematic-review');
  assert.equal(evidenceType(['Meta-Analysis'], ''), 'systematic-review');
  assert.equal(evidenceType(['Practice Guideline'], ''), 'guideline');
  assert.equal(evidenceType(['Randomized Controlled Trial'], ''), 'rct');
  assert.equal(evidenceType([], 'A cohort study of children'), 'observational');
  assert.equal(evidenceType(['Journal Article'], 'Something else'), 'other');

  const papers = [
    { id: 'PMC9', title: 'Other work', abstract: ['pneumonia pneumonia pneumonia'], year: 2024, cites: 100, pubTypes: [] },
    { id: 'PMC2', title: 'Pneumonia in children', abstract: ['short'], year: 2010, cites: 1, pubTypes: ['Journal Article'] },
    { id: 'PMC3', title: 'Pneumonia and oxygen', abstract: ['x'], year: 2015, cites: 5, pubTypes: ['Systematic Review'] },
  ];
  const ranked = rankPapers(papers, { topicRe: ARI });
  // two title hits beat one; among the one-hit papers the systematic review comes first
  assert.equal(ranked[0].id, 'PMC3');
  assert.equal(ranked[1].id, 'PMC2');
  assert.equal(ranked[2].id, 'PMC9');
  // the same corpus re-ranks identically
  assert.deepEqual(rankPapers(papers, { topicRe: ARI }).map((p) => p.id), ranked.map((p) => p.id));
  // the tie-break is the PMCID, so the order is total
  const tie = [
    { id: 'PMC20', title: 'Pneumonia', abstract: [], year: 2020, cites: 0, pubTypes: [] },
    { id: 'PMC10', title: 'Pneumonia', abstract: [], year: 2020, cites: 0, pubTypes: [] },
  ];
  assert.deepEqual(rankPapers(tie, { topicRe: ARI }).map((p) => p.id), ['PMC10', 'PMC20']);
  assert.equal(rankInputs(papers[2], ARI).evidenceRank, 5);
});

test('v2 cap: 400 by default, by rank not arrival, and the losers are kept in the cut list', () => {
  assert.equal(DEFAULT_CAP, 400);
  assert.deepEqual(capsFor(['pneumonia-ari', 'imnci']), { 'pneumonia-ari': 400, imnci: 400 });
  assert.deepEqual(capsFor(['pneumonia-ari', 'imnci'], { caps: { imnci: 25 } }), { 'pneumonia-ari': 400, imnci: 25 });

  const many = Array.from({ length: 5 }, (_, i) => ({ id: `PMC${i + 1}`, title: `Pneumonia paper ${i}`, abstract: [], year: 2020 - i, cites: 0, pubTypes: [] }));
  const { kept, cut, cap } = applyCap(many, 2, { topic: 'pneumonia-ari', topicRe: ARI });
  assert.equal(cap, 2);
  assert.equal(kept.length, 2);
  assert.equal(cut.length, 3);
  // recency decides inside one evidence type: the two newest stay
  assert.deepEqual(kept.map((p) => p.id), ['PMC1', 'PMC2']);
  assert.equal(cut[0].position, 3);
  assert.match(cut[0].why, /below the cap of 2/);
  assert.ok(cut[0].rank.titleHits >= 1);
  // a higher cap later takes the papers already recorded, with no re-harvest
  const raised = applyCap(many, 4, { topic: 'pneumonia-ari', topicRe: ARI });
  assert.equal(raised.kept.length, 4);
  assert.ok(raised.kept.some((p) => p.id === cut[0].id));
});

// ---- preprint and retraction status ------------------------------------------
test('v2 status: published wins, unmatched keeps both tagged, withdrawn excluded, retracted flagged not deleted', () => {
  const papers = [
    { id: 'PMC1', title: 'Preprint with a published version', year: 2023, preprint: true },
    { id: 'PMC2', title: 'The published version', year: 2024 },
    { id: 'PMC3', title: 'Preprint with no link', year: 2023, preprint: true },
    { id: 'PMC4', title: 'Withdrawn work', year: 2021 },
    { id: 'PMC5', title: 'Retracted work', year: 2019 },
    { id: 'PMC6', title: 'Fine work', year: 2020 },
  ];
  const statuses = new Map([
    ['PMC1', { updateType: 'PUBLISHED_VERSION_AVAILABLE', publishedId: 'PMC2' }],
    ['PMC3', { updateType: 'PUBLISHED_VERSION_AVAILABLE', publishedId: null }],
    ['PMC4', { updateType: 'WITHDRAWN', publishedId: null }],
    ['PMC5', { updateType: 'RETRACTED', publishedId: null }],
    ['PMC2', { updateType: 'NO_UPDATE', publishedId: null }],
    ['PMC6', { updateType: 'NO_UPDATE', publishedId: null }],
  ]);
  const retractions = new Map([['PMC5', { retracted: true, noticeId: 'R-1' }]]);
  const out = applyStatuses(papers, statuses, { retractions });
  const ids = out.papers.map((p) => p.id);
  assert.ok(!ids.includes('PMC1'), 'the preprint with a published version goes');
  assert.ok(!ids.includes('PMC4'), 'a withdrawn record is excluded');
  assert.ok(ids.includes('PMC2'));
  assert.ok(ids.includes('PMC3'), 'an unmatched preprint stays');
  assert.equal(out.papers.find((p) => p.id === 'PMC3').preprint, true);
  const retracted = out.papers.find((p) => p.id === 'PMC5');
  assert.ok(retracted, 'a retracted paper is flagged, not deleted');
  assert.equal(retracted.retracted, true);
  assert.equal(retracted.retractionNotice, 'R-1');
  assert.deepEqual(out.flagged.map((f) => f.id), ['PMC5']);
  assert.equal(out.unchecked.length, 0);
  // an unchecked record is reported as unchecked, never as clean
  const unchecked = applyStatuses([{ id: 'PMC9', title: 'x' }], new Map());
  assert.deepEqual(unchecked.unchecked, ['PMC9']);
  assert.equal(unchecked.papers[0].status, 'unchecked');
});

test('v2 status: the request body and a tolerant read of the answer', () => {
  // DOI first: on this corpus a PMCID-only lookup returns nothing while the DOI finds the record
  assert.deepEqual(statusQuery([{ id: 'PMC123', pmcid: 'PMC123' }]), [{ src: 'PMCID', extId: '123' }]);
  assert.deepEqual(statusQuery([{ id: 'x', doi: '10.1000/x' }]), [{ src: 'DOI', extId: '10.1000/x' }]);
  assert.deepEqual(statusQuery([{ id: 'y', pmid: '99' }]), [{ src: 'MED', extId: '99' }]);
  const rows = readStatusResponse({ updateList: { update: [{ extId: '123', updateType: 'WITHDRAWN' }] } }, ['123']);
  assert.deepEqual(rows, [{ extId: '123', updateType: 'WITHDRAWN', publishedId: null }]);
  assert.equal(retractionOf({ commentCorrectionList: { commentCorrection: [{ type: 'Retraction in', id: 'R-9' }] } }).retracted, true);
  assert.equal(retractionOf({ pubTypes: ['Retracted Publication'] }).retracted, true);
  assert.equal(retractionOf({ pubTypes: ['Journal Article'] }).retracted, false);
});

// ---- judge calibration --------------------------------------------------------
test('v2 calibration: agreement, kappa, per class, and an uncalibrated number cannot pass', () => {
  const items = [
    { id: 'a', kind: 'plain', verdict: SUPPORTS, primary: SUPPORTS, second: SUPPORTS },
    { id: 'b', kind: 'plain', verdict: SUPPORTS, primary: SUPPORTS, second: SUPPORTS },
    { id: 'c', kind: 'side_mention', verdict: DOES_NOT, primary: DOES_NOT, second: DOES_NOT },
    { id: 'd', kind: 'number_conflict', verdict: DOES_NOT, primary: DOES_NOT, second: SUPPORTS },
  ];
  const a = judgeAgreement(items);
  assert.equal(a.n, 4);
  assert.equal(a.agreement, 0.75);
  assert.equal(a.perClass[SUPPORTS].agreement, 1);
  assert.equal(a.perClass[DOES_NOT].agreement, 0.5);
  assert.deepEqual(a.disagreements.map((d) => d.id), ['d']);
  assert.equal(typeof a.kappa, 'number');
  assert.ok(a.kappa < a.agreement);

  assert.equal(calibrationState(null).calibrated, false);
  assert.match(calibrationState(null).reason, /no judge calibration/);
  assert.equal(calibrationState({ agreement: 0.8, kappa: 0.6 }).calibrated, false);
  assert.match(calibrationNote(calibrationState({ agreement: 0.8 })), /^uncalibrated/);
  const good = calibrationState({ agreement: 0.9, kappa: 0.79 });
  assert.equal(good.calibrated, true);
  assert.match(calibrationNote(good), /^calibrated: judges agree 90.0%/);
  // a report for another frozen set is refused
  assert.equal(calibrationState({ agreement: 0.95, hash: 'aaaa' }, { expectedHash: 'bbbb' }).calibrated, false);
  // the mark is the one the skill names
  assert.equal(CALIBRATION_MIN, 0.85);
  // the frozen set hashes its items, and its hash changes when an item does
  const set = JSON.parse(readFileSync('agent/testset/judge-calibration.json', 'utf8'));
  assert.ok(set.items.length >= 20 && set.items.length <= 30);
  const h = setHash(set);
  assert.equal(h.length, 16);
  assert.notEqual(setHash({ items: [...set.items.slice(1)] }), h);
  assert.equal(set.items.filter((i) => i.kind === 'invented').length, 2);
  for (const k of ['side_mention', 'partial', 'number_conflict', 'contradiction']) assert.ok(set.items.some((i) => i.kind === k), k);
});

// ---- licence and servable -----------------------------------------------------
test('v2 licence: servable flags, the one switch, and the pending list', () => {
  assert.throws(() => licenceMode(''), /LIBRARY_LICENCE_MODE must be/);
  assert.throws(() => licenceMode('everything'), /LIBRARY_LICENCE_MODE must be/);
  assert.equal(licenceMode('all'), 'all');
  assert.equal(licenceMode('OPEN'), 'open');
  // personal phase: everything is servable, the licence is still written down
  assert.equal(servableFor('cc-by-nc', 'all'), true);
  assert.equal(servableFor('unknown', 'all'), true);
  assert.equal(licencePolicy('cc-by-nc', 'all').keep, true);
  // before a public or paid release: only commercial-use open licences
  assert.equal(servableFor('cc-by-nc', 'open'), false);
  assert.equal(servableFor('cc-by-nd', 'open'), true);
  assert.equal(servableFor('cc0', 'open'), true);
  assert.equal(licencePolicy('cc-by-nc', 'open').keep, false);
  assert.equal(licencePolicy('cc-by-nd', 'open').abstractOnly, true);
  // the default of licencePolicy is the strict mode, never the wider one
  assert.equal(licencePolicy('cc-by-nc').keep, false);
  assert.deepEqual(COMMERCIAL.has('cc-by'), true);
  const p = pendingLicence(['cc-by', 'cc-by-nc', 'cc-by-nc', 'unknown', 'programme-summary']);
  assert.deepEqual(p.codes, ['cc-by-nc', 'programme-summary', 'unknown']);
  assert.equal(p.total, 4);
});

// ---- retrieval cost control ---------------------------------------------------
test('v2 prefilter: one topic when the question names one, none when it names several or none', () => {
  assert.equal(prefilter('What oxygen saturation target for a child with pneumonia?').topic, 'pneumonia-ari');
  assert.equal(prefilter('How should IMCI training be run for health workers?').topic, 'imnci');
  assert.equal(prefilter('Treatment of severe acute malnutrition in children').topic, 'nutrition-growth');
  assert.equal(prefilter('What is the capital of France?').topic, null);
  assert.equal(prefilter('What is the capital of France?').servable, true);
  // a question that names two topics searches both (no topic filter), so nothing is hidden
  const both = prefilter('Pneumonia in children with severe acute malnutrition');
  assert.ok(both.topics.length >= 2);
  assert.equal(both.topic, null);
  assert.deepEqual(topicsFor('pneumonia'), ['pneumonia-ari']);
});

test('v2 top-K: a caller cannot make one question read the whole index', async () => {
  const seen = [];
  const deps = {
    papers: {},
    vectorSearch: async (_q, k) => { seen.push(k); return []; },
    getPassages: async () => new Map(),
  };
  await retrieve('pneumonia in children', deps, { rerank: false, pool: 5000, k: 5000, keep: 5000, lane: 5000 });
  assert.equal(seen.length, 1);
  assert.ok(seen[0] <= LIMITS.pool, `vector search asked for ${seen[0]}, more than ${LIMITS.pool}`);
  assert.equal(LIMITS.keep, 8);
  assert.equal(LIMITS.pool, 30);
});

test('v2 answer cache: keyed by the question, the corpus and the model; stale entries are refetched', () => {
  const a = cacheKey('What dose of amoxicillin?', { library: 'child-core-v2', tier: 1, model: 'gemini-3.5-flash-lite' });
  const b = cacheKey('  What dose of amoxicillin?  ', { library: 'child-core-v2', tier: 1, model: 'gemini-3.5-flash-lite' });
  assert.equal(a, b, 'the same question normalises to the same key');
  assert.notEqual(a, cacheKey('What dose of amoxicillin?', { library: 'child-core-v3', tier: 1, model: 'gemini-3.5-flash-lite' }));
  assert.notEqual(a, cacheKey('What dose of amoxicillin?', { library: 'child-core-v2', tier: 2, model: 'gemini-3.5-flash-lite' }));
  assert.notEqual(a, cacheKey('What dose of amoxicillin?', { library: 'child-core-v2', tier: 1, model: 'other-model' }));
  assert.equal(cacheFresh(null), false);
  assert.equal(cacheFresh(Date.now() - 1000), true);
  assert.equal(cacheFresh(Date.now() - 40 * 24 * 60 * 60 * 1000), false);
});

// ---- the frozen schema --------------------------------------------------------
test('schema: jurisdiction is a five-owner map, never inferred', () => {
  assert.equal(jurisdictionFor('WHO'), 'global');
  assert.equal(jurisdictionFor('WHO and UNICEF'), 'global');
  assert.equal(jurisdictionFor('British Thoracic Society'), 'United Kingdom');
  assert.equal(jurisdictionFor('US Centers for Disease Control and Prevention (CDC)'), 'United States');
  assert.equal(jurisdictionFor('Sudan FMOH'), null, 'an unknown body gets nothing, not a guess');
  assert.equal(jurisdictionFor(''), null);
});

test('schema: a citation carries authors when they were fetched, and a register entry is cited by its body', () => {
  const journal = { id: 'PMC1', title: 'Amoxicillin for pneumonia', journal: 'Archives of Disease in Childhood', year: 2021, doi: '10.1/x', pmid: '123' };
  assert.equal(citationOf(journal, 'Smith A, Jones B'), 'Smith A, Jones B. Amoxicillin for pneumonia. Archives of Disease in Childhood. 2021. doi:10.1/x');
  assert.equal(citationOf(journal), 'Amoxicillin for pneumonia. Archives of Disease in Childhood. 2021. doi:10.1/x');
  const reg = { id: 'REG-1', register: true, owner: 'WHO', title: 'Guideline on pneumonia', year: 2024, url: 'https://who.int/x' };
  assert.equal(citationOf(reg), 'WHO. Guideline on pneumonia. 2024. https://who.int/x');
  // an author string already ends in a full stop: no doubled period
  assert.equal(citationOf(journal, 'Smith A, Jones B.'), 'Smith A, Jones B. Amoxicillin for pneumonia. Archives of Disease in Childhood. 2021. doi:10.1/x');
  assert.equal(citationOf({ id: 'PMC2', title: 'T', journal: 'J', year: null }), 'T. J. n.d.');
});

test('schema: topics are derived from the queries, the IMNCI title rule, else the stored topic', () => {
  const q2t = new Map([['pneumonia children under five', 'pneumonia-ari'], ['IMCI training health workers', 'imnci']]);
  assert.deepEqual(topicsOf({ queries: ['pneumonia children under five'] }, q2t), ['pneumonia-ari']);
  assert.deepEqual(topicsOf({ queries: ['pneumonia children under five', 'IMCI training health workers'] }, q2t), ['imnci', 'pneumonia-ari']);
  assert.deepEqual(topicsOf({ queries: ['named'], topic: 'nutrition-growth' }, q2t), ['nutrition-growth']);
  assert.ok(topicsOf({ queries: ['named'], title: 'IMNCI in Sudan' }, q2t).includes('imnci'));
  assert.deepEqual(topicsOf({ register: true, topic: 'imnci', owner: 'WHO' }, q2t), ['imnci']);
});

test('schema: peerReview comes from a PMID and a journal, and a programme summary is not an article', () => {
  assert.equal(peerReviewOf({ pmid: '1', journal: 'J' }), 'published');
  assert.equal(peerReviewOf({ journal: 'J' }), 'published');
  assert.equal(peerReviewOf({}), 'unknown');
  assert.equal(peerReviewOf({ register: true, owner: 'WHO' }), 'unknown');
});

test('schema: one passage field set, derived exactly, nothing invented', () => {
  const paper = { id: 'PMC1', title: 'Pneumonia in children', journal: 'ADC', year: 2021, licence: 'cc-by-nc', pubTypes: ['Systematic Review'], sourceClass: 'SYSTEMATIC_REVIEW', effectiveDate: '2021-05-01', queries: ['pneumonia children under five'] };
  const passage = { id: 'PMC1#7', paperId: 'PMC1', words: 375, licence: 'cc-by-nc', sectionType: 'results' };
  const all = passageFields(paper, passage, { mode: 'all', hasVector: true });
  assert.equal(all.servable, true, 'personal phase serves everything it holds');
  assert.equal(all.position, 7);
  assert.equal(all.lang, 'en');
  assert.equal(all.evidenceType, 'systematic-review');
  assert.equal(all.year, 2021);
  assert.equal(all.approxTokens, 499);
  assert.equal(all.journal, 'ADC');
  assert.equal(all.body, null);
  assert.equal(all.jurisdiction, null);
  assert.equal(all.citation, 'Pneumonia in children. ADC. 2021');
  // the open-licence mode flips the same field, and only that field
  const open = passageFields(paper, passage, { mode: 'open', hasVector: true });
  assert.equal(open.servable, false);
  assert.equal(open.citation, all.citation);
  // nothing that was not checked is written
  // no status pass for this paper: the fields are absent, not false
  assert.equal('retracted' in all, false);
  assert.equal('preprint' in all, false);
  // with a verdict: written, and dated, so a false means "checked and not flagged"
  const checked = passageFields(paper, passage, { mode: 'all', status: { retracted: false, noticeId: null, expressionOfConcern: false, preprint: false, checkedAt: '2026-12-17T21:06:00Z', sourceOfVerdict: 'europepmc-record' } });
  assert.equal(checked.retracted, false);
  assert.equal(checked.preprint, false);
  assert.equal(checked.statusCheckedAt, '2026-12-17T21:06:00Z');
  assert.equal(checked.statusSource, 'europepmc-record');
  const flagged = passageFields(paper, passage, { status: { retracted: true, noticeId: 'R-1', preprint: true, checkedAt: '2026-12-17T21:06:00Z', sourceOfVerdict: 'europepmc-record' } });
  assert.equal(flagged.retracted, true);
  assert.equal(flagged.retractionNotice, 'R-1');
  assert.equal(flagged.preprint, true);
  assert.equal(all.hasVector, true);
  assert.equal(passageFields(paper, passage, { hasVector: false }).hasVector, false);
  // a register entry: body and jurisdiction yes, journal no
  const regPaper = { id: 'REG-1', register: true, owner: 'WHO', title: 'Guideline', year: 2024, licence: 'programme-summary', topic: 'pneumonia-ari' };
  const reg = passageFields(regPaper, { id: 'REG-1#1', words: 40, licence: 'programme-summary' }, { mode: 'all' });
  assert.equal(reg.body, 'WHO');
  assert.equal(reg.jurisdiction, 'global');
  assert.equal(reg.guidelineYear, 2024);
  assert.equal(reg.journal, null);
  assert.equal(reg.servable, true);
  assert.equal(passageFields(regPaper, { id: 'REG-1#1', licence: 'programme-summary' }, { mode: 'open' }).servable, false);
  // the field lists are stable, for the update masks
  assert.ok(PASSAGE_FIELDS.includes('citation') && PASSAGE_FIELDS.includes('topics') && PASSAGE_FIELDS.includes('servable'));
  assert.ok(PAPER_FIELDS.includes('peerReview') && PAPER_FIELDS.includes('authors'));
  assert.equal(PAPER_FIELDS.includes('retracted'), false);
});

test('schema: the body reaches the reader, in the passage object and in the answer prompt', () => {
  const papers = { 'REG-1': { id: 'REG-1', title: 'Guideline on pneumonia', year: 2024, owner: 'WHO', body: 'WHO', jurisdiction: 'global', citation: 'WHO. Guideline on pneumonia. 2024.', sourceClass: 'GUIDELINE' } };
  const [p] = labelled([{ id: 'REG-1#1', paperId: 'REG-1', section: 'Recommendation', sectionType: 'recommendations', text: 'Give amoxicillin.', licence: 'programme-summary' }], papers);
  assert.equal(p.body, 'WHO');
  assert.equal(p.jurisdiction, 'global');
  assert.equal(p.citation, 'WHO. Guideline on pneumonia. 2024.');
  const prompt = answerPrompt('What antibiotic?', [p], 'English');
  assert.match(prompt, /issued by WHO \(global\)/);
  assert.match(prompt, /name the issuing body in the sentence/);
});

test('journals: the SCImago list is matched on ISSN only, and a miss is unverified, never guessed', () => {
  const csv = [
    'Rank;Sourceid;Title;Type;Issn;Publisher;Open Access;Open Access Diamond;SJR;SJR Best Quartile;H index;Total Docs. (2025);Categories;Areas',
    '1;28773;"Ca-A Cancer Journal for Clinicians";journal;"15424863, 00079235";"John Wiley and Sons Inc";No;No;104,065;Q1;236;48;"Hematology (Q1); Oncology (Q1)";"Medicine"',
    '2;1;"Paediatrics and Child Health";journal;1234-5678;"Elsevier";Yes;No;1,5;Q2;40;10;"Pediatrics, Perinatology and Child Health (Q2)";"Medicine"',
  ].join('\n');
  const sc = parseScimago(csv);
  assert.equal(sc.rows, 2);
  assert.equal(sc.listYear, 2025);
  assert.equal(splitRow('a;"b;c";d').join('|'), 'a|b;c|d');
  assert.equal(normIssn('0007-9235'), '00079235');
  assert.equal(listYearOf(['Total Docs. (2024)']), 2024);

  // by the second ISSN the journal carries, not by its title
  const hit = journalFieldsFor({ issns: ['9999-9999', '0007-9235'], pmid: '1' }, sc, { fetchedAt: '2026-12-17' });
  assert.equal(hit.journalQuartile, 'Q1');
  assert.equal(hit.journalIssn, '0007-9235');
  assert.deepEqual(hit.journalIssns, ['9999-9999', '0007-9235']);
  assert.equal(hit.journalSjr, 104.065);
  assert.equal(hit.journalHIndex, 236);
  assert.equal(hit.publisher, 'John Wiley and Sons Inc');
  assert.equal(hit.isOpenAccess, false);
  assert.deepEqual(hit.indexedIn, ['PubMed', 'Scopus']);
  assert.equal(hit.journalType, 'specialty');
  assert.match(hit.journalQuartileSource, /SCImago SJR 2025/);
  assert.match(hit.journalQuartileSource, /not a JCR impact factor/);

  // the same title without its ISSN proves nothing
  const miss = journalFieldsFor({ issns: ['1111-2222'], pmid: null }, sc, { fetchedAt: '2026-12-17' });
  assert.equal(miss.journalQuartile, null);
  assert.equal(miss.journalIssn, null);
  assert.deepEqual(miss.journalIssns, ['1111-2222']);
  assert.equal(miss.journalType, null);
  assert.equal(miss.indexedIn, null);
  assert.match(miss.journalQuartileSource, /^unverified: no ISSN match/);

  // with no list at all, every value is absent and still says why
  const none = journalFieldsFor({ issns: ['0007-9235'], pmid: '1' }, parseScimago(''), { fetchedAt: '2026-12-17' });
  assert.equal(none.journalQuartile, null);
  assert.match(none.journalQuartileSource, /unverified/);

  assert.equal(journalTypeOf(['Pediatrics, Perinatology and Child Health']), 'paediatric');
  assert.equal(journalTypeOf(['Public Health, Environmental and Occupational Health']), 'public health');
  assert.equal(journalTypeOf(['Medicine (miscellaneous)']), 'general medicine');
  assert.equal(journalTypeOf(['Hematology']), 'specialty');
  assert.equal(journalTypeOf([]), null);
});

test('journals: the fields ride in the same pass and reach the reader', () => {
  const jf = { journalType: 'paediatric', isOpenAccess: true, indexedIn: ['PubMed', 'Scopus'], publisher: 'Elsevier', journalQuartile: 'Q2', journalQuartileSource: 'SCImago SJR 2025 (SJR best quartile, not a JCR impact factor); https://www.scimagojr.com/journalrank.php?out=xls; fetched 2026-12-17', journalSjr: 1.5, journalHIndex: 40, journalCategories: ['Pediatrics, Perinatology and Child Health'] };
  const paper = { id: 'P1', title: 'Chest indrawing', journal: 'Paediatrics and Child Health', year: 2025, licence: 'cc-by' };
  const fields = paperFields(paper, { journal: jf });
  assert.equal(fields.journalQuartile, 'Q2');
  assert.equal(fields.journalType, 'paediatric');
  for (const k of Object.keys(jf)) assert.ok(PAPER_FIELDS.includes(k), `${k} in the field list`);
  assert.ok(PASSAGE_FIELDS.includes('journalQuartileSource'));
  const [p] = labelled([{ id: 'P1#1', paperId: 'P1', text: 'x', licence: 'cc-by' }], { P1: { ...paper, ...jf } });
  assert.equal(p.journalQuartile, 'Q2');
  assert.equal(p.journalType, 'paediatric');
  assert.deepEqual(p.indexedIn, ['PubMed', 'Scopus']);
});


test('private answer cache cannot collide across accounts', () => {
  const q = 'synthetic pneumonia study';
  const opts = { library: 'test', tier: 1, model: 'test' };
  assert.notEqual(cacheKey(q, { ...opts, uid: 'account-a' }), cacheKey(q, { ...opts, uid: 'account-b' }));
  assert.notEqual(cacheKey(q, { ...opts, uid: 'account-a' }), cacheKey(q, opts));
});


test('private cache identity retains clinical direction and sign', () => {
  const opts = { uid: 'synthetic', library: 'test', tier: 1, model: 'test' };
  assert.notEqual(cacheKey('SpO2 < 90%', opts), cacheKey('SpO2 > 90%', opts));
  assert.notEqual(cacheKey('change of -5%', opts), cacheKey('change of +5%', opts));
  assert.notEqual(cacheKey('pH 7.2?', opts), cacheKey('pH 7.2!', opts));
});
