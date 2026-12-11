import test from 'node:test';
import assert from 'node:assert/strict';
import { cohenKappa, kappaLabel, recordKey, decisionsFile, parseDecisionsFile, compareDecisions, finalDecisions } from './agreement.js';
import { seatCode, makeSeatCodes, checkSeatCode, cleanCode, entitlements, bumpUsage, usedToday, orgTag, daysLeft, seatsCsv } from './licence.js';
import { buildReviewPack, parseReviewPack, buildFeedback, parseFeedback, signOffSummary, SIGN_OFF } from './review.js';
import { trustReport, aiDisclosure, dataCompleteness, trustReportText } from './trustReport.js';
import { normalizeArabic, searchPhrases, findSlips, arabicShare, PHRASES, PHRASE_SECTIONS } from './arabicWriting.js';
import { LOCAL_JOURNALS, filterJournals, makeOwnJournal, REGIONS, FIELDS } from './localJournals.js';

test('kappa matches a worked example', () => {
  // 20 yes/yes, 5 yes/no, 10 no/yes, 15 no/no: po 0.7, pe 0.5, kappa 0.4
  const pairs = [
    ...Array(20).fill({ a: 'include', b: 'include' }), ...Array(5).fill({ a: 'include', b: 'exclude' }),
    ...Array(10).fill({ a: 'exclude', b: 'include' }), ...Array(15).fill({ a: 'exclude', b: 'exclude' }),
  ];
  const k = cohenKappa(pairs);
  assert.equal(k.n, 50);
  assert.ok(Math.abs(k.po - 0.7) < 1e-9);
  assert.ok(Math.abs(k.pe - 0.5) < 1e-9);
  assert.ok(Math.abs(k.kappa - 0.4) < 1e-9);
  assert.ok(k.low < 0.4 && k.high > 0.4);
  assert.equal(k.label, 'Fair');
  assert.equal(cohenKappa([]), null);
  assert.equal(cohenKappa([{ a: 'exclude', b: 'exclude' }]).kappa, null);
  assert.equal(kappaLabel(0.85), 'Almost perfect');
  assert.equal(kappaLabel(-0.1), 'Poor (worse than chance)');
});

test('decision files round-trip and compare by DOI, PMID or title', () => {
  assert.equal(recordKey({ doi: 'https://doi.org/10.1/ABC' }), 'doi:10.1/abc');
  assert.equal(recordKey({ pmid: '123' }), 'pmid:123');
  assert.equal(recordKey({ title: 'Malaria in <i>Children</i>!' }), 'title:malaria in children');
  const mine = decisionsFile([
    { paper: { doi: '10.1/a', title: 'A' }, label: 'include' },
    { paper: { pmid: '9', title: 'B' }, label: 'exclude', reason: 'Wrong population' },
    { paper: { title: 'C only mine' }, label: 'include' },
  ], 'Qusay');
  const theirs = parseDecisionsFile(JSON.stringify(decisionsFile([
    { paper: { doi: '10.1/A', title: 'A' }, label: 'include' },
    { paper: { pmid: '9', title: 'B' }, label: 'include' },
    { paper: { title: 'D only theirs' }, label: 'exclude' },
  ], 'Amna')));
  assert.equal(theirs.reviewer, 'Amna');
  const cmp = compareDecisions(mine.decisions, theirs.decisions);
  assert.equal(cmp.pairs.length, 2);
  assert.equal(cmp.conflicts.length, 1);
  assert.equal(cmp.conflicts[0].key, 'pmid:9');
  assert.equal(cmp.onlyMine.length, 1);
  assert.equal(cmp.onlyTheirs.length, 1);
  const fin = finalDecisions(cmp, { 'pmid:9': 'exclude' });
  assert.equal(fin.open, 0);
  assert.equal(fin.decisions.length, 2);
  assert.throws(() => parseDecisionsFile('{"kind":"other"}'), /not a screening decisions file/);
  assert.throws(() => parseDecisionsFile('not json'), /not a screening decisions file/);
});

test('seat codes carry a working checksum', () => {
  const codes = makeSeatCodes('uofk-2027', 25, 's1');
  assert.equal(codes.length, 25);
  assert.equal(new Set(codes).size, 25);
  for (const code of codes) {
    const r = checkSeatCode(code);
    assert.ok(r.ok, code);
    assert.equal(r.tag, orgTag('uofk-2027'));
  }
  const one = seatCode('x', 1);
  assert.ok(checkSeatCode(one.toLowerCase().replace(/-/g, ' ')).ok);
  const last = one.at(-1);
  const wrong = one.slice(0, -1) + (last === 'A' ? 'B' : 'A');
  assert.equal(checkSeatCode(wrong).reason, 'checksum');
  assert.equal(checkSeatCode('hello').reason, 'format');
  assert.equal(cleanCode('era-ab0c-d1ef-g'), 'ERA-AB0C-D1EF-G');
  assert.equal(cleanCode('eraaboc dlef g'), 'ERA-AB0C-D1EF-G');
  const csv = seatsCsv({ codes: codes.slice(0, 2) }, [{ code: codes[0], name: 'Sara', joinedAt: '2026-12-11T10:00:00Z' }]);
  assert.match(csv, /"Sara","2026-12-11"/);
});

test('entitlements and daily AI usage', () => {
  assert.equal(entitlements({}).aiLimit, 5);
  assert.equal(entitlements({}).savedLimit, 20);
  assert.equal(entitlements({ plan: 'institution', expires: '2999-01-01' }).aiLimit, Infinity);
  const past = entitlements({ plan: 'institution', expires: '2020-01-01' });
  assert.equal(past.plan.id, 'free');
  assert.ok(past.expired);
  const t = Date.parse('2026-12-11T09:00:00Z');
  let u = bumpUsage({}, t); u = bumpUsage(u, t);
  assert.equal(usedToday(u, t), 2);
  assert.equal(usedToday(u, t + 86400000), 0);
  assert.equal(bumpUsage(u, t + 86400000).count, 1);
  assert.equal(daysLeft('2026-12-12', Date.parse('2026-12-11T12:00:00Z')), 2);
});

test('review pack and feedback round-trip, keeping text only', () => {
  const pack = buildReviewPack({
    student: 'Qusay', project: { name: 'Malaria study', pathway: 'develop' }, proposalText: '# Title\nBody',
    papers: [{ title: 'P1', retracted: true }], datasets: [{ name: 'Survey', records: [{}, {}], fields: [{ name: 'age', label: 'Age' }] }],
    figures: [{ name: 'Flow', kind: 'diagram', template: 'consort' }], progress: ['Question: done'],
  });
  assert.deepEqual(pack.sections.map((s) => s.id), ['proposal', 'references', 'data', 'figures', 'progress']);
  assert.match(pack.sections[1].text, /RETRACTED/);
  const read = parseReviewPack(JSON.stringify({ ...pack, evil: '<script>', sections: [...pack.sections, { id: 'x', title: 7, text: { a: 1 } }] }));
  assert.equal(read.evil, undefined);
  assert.equal(read.sections.at(-1).text, '[object Object]');
  const fb = buildFeedback(read, { supervisor: 'Dr Amna', comments: { proposal: 'Narrow the question.' }, checks: { question: 'fix', ethics: 'ok', bogus: 'ok' }, decision: 'nope' });
  assert.equal(fb.decision, 'revise');
  assert.equal(fb.comments.length, 1);
  const back = parseFeedback(JSON.stringify(fb));
  const sum = signOffSummary(back.checks);
  assert.equal(sum.ok, 1); assert.equal(sum.fix, 1); assert.equal(sum.total, SIGN_OFF.length);
  assert.throws(() => parseReviewPack(JSON.stringify(fb)), /not a review pack/);
});

test('trust report counts only what was checked', () => {
  const empty = trustReport({});
  assert.equal(empty.overall, null);
  assert.ok(empty.items.every((i) => i.state === 'unchecked'));
  const r = trustReport({
    papers: [{ doi: '10.1/a', retracted: false }, { doi: '10.1/b', retracted: true }, { pmid: '1' }, { title: 'x' }],
    verifyRun: { counts: { verified: 3, mismatch: 1 } },
    decisions: { a: { status: 'supports' }, b: { status: 'contradicts' }, c: { status: 'rejected' } },
    datasets: [{ fields: [{ name: 'a' }, { name: 'b' }], records: [{ values: { a: 1, b: '' } }, { values: { a: 2, b: 3 } }] }],
    aiUses: ['language'],
  });
  const by = Object.fromEntries(r.items.map((i) => [i.id, i]));
  assert.equal(by.identifiers.score, 0.75);
  assert.equal(by.retractions.state, 'bad');
  assert.equal(by.verified.score, 0.75);
  assert.equal(by.claims.score, 0.5);
  assert.equal(by.data.score, 0.75);
  assert.equal(by.originality.state, 'unchecked');
  assert.equal(r.retracted, 1);
  assert.match(r.disclosure, /language editing and grammar/);
  assert.match(trustReportText(r, 'T'), /\[NOT CHECKED\] Originality check/);
  assert.equal(aiDisclosure([]), 'No generative AI tools were used in preparing this work.');
  assert.match(aiDisclosure(['language', 'translation', 'search']), /grammar, translation and search/);
  assert.equal(dataCompleteness([]).complete, null);
});

test('Arabic phrase bank search and English slip check', () => {
  assert.equal(normalizeArabic('أُجريت دراسةٌ'), 'اجريت دراسه');
  assert.ok(PHRASES.length >= 40);
  assert.ok(PHRASES.every((p) => PHRASE_SECTIONS.some((s) => s.id === p.section) && p.ar && p.en));
  assert.ok(searchPhrases('دراسة مقطعية').some((p) => /cross-sectional/.test(p.en)));
  assert.ok(searchPhrases('اجريت').length >= 2);
  assert.ok(searchPhrases('prevalence', 'results').every((p) => p.section === 'results'));
  const slips = findSlips('We discussed about the evidences. Despite of this, the data shows a statistical significant rise.');
  assert.deepEqual(slips.map((s) => s.fix), ['discuss', 'evidence', 'despite', 'the data show', 'statistically significant']);
  assert.equal(findSlips('Clean sentence here.').length, 0);
  assert.ok(arabicShare('هذا نص') > 0.9);
  assert.equal(arabicShare('English only'), 0);
});

test('local journals list is well formed', () => {
  const ids = new Set();
  for (const j of LOCAL_JOURNALS) {
    assert.ok(!ids.has(j.id)); ids.add(j.id);
    assert.match(j.url, /^https:\/\//);
    assert.ok(REGIONS.some((r) => r.id === j.region));
    assert.ok(FIELDS.some((f) => f.id === j.field));
  }
  assert.ok(filterJournals(LOCAL_JOURNALS, { region: 'sudan' }).length >= 3);
  assert.ok(filterJournals(LOCAL_JOURNALS, { field: 'paediatrics', query: 'sudan' }).length >= 1);
  assert.equal(makeOwnJournal({ name: 'X', url: 'http://x.org' }), null);
  assert.equal(makeOwnJournal({ name: 'X', url: 'https://x.org/j' }).own, true);
});
