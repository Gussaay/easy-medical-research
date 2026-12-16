// Waiting-list batch 1: reference flags, claim strength, transparency pack.
import test from 'node:test';
import assert from 'node:assert/strict';
import { flagsFor, listSummary, median, summaryLine } from './refFlags.js';
import { claimStrength } from './claimStrength.js';
import { writingQuality } from './writingQuality.js';
import { transparencyPack, trustReport } from './trustReport.js';

test('reference flags come only from a check and are never verdicts', () => {
  assert.deepEqual(flagsFor({ title: 'x' }), []);
  assert.equal(flagsFor({ workType: 'preprint' })[0].id, 'preprint');
  assert.match(flagsFor({ workType: 'editorial' })[0].en, /editorial/);
  assert.deepEqual(flagsFor({ workType: 'article' }), []);
  assert.deepEqual(flagsFor({ workType: 'review' }), []);
  assert.equal(flagsFor({ workType: 'article', citedBy: 0, year: 2018 }, { now: 2026 })[0].id, 'uncited');
  // A new paper with no citations yet is not flagged, and unknown counts are not zero.
  assert.deepEqual(flagsFor({ workType: 'article', citedBy: 0, year: 2025 }, { now: 2026 }), []);
  assert.deepEqual(flagsFor({ workType: 'article', citedBy: null, year: 2010 }, { now: 2026 }), []);
});

test('the list summary counts flags and gives the median year', () => {
  assert.equal(median([2010, 2020, 2015]), 2015);
  assert.equal(median([2010, 2020]), 2015);
  assert.equal(median([]), null);
  const s = listSummary([
    { workType: 'preprint', year: 2024 }, { workType: 'letter', year: 2019 }, { workType: 'article', citedBy: 0, year: 2012 },
    { workType: 'article', citedBy: 40, year: 2021, retracted: true }, { title: 'unchecked', year: 2000 },
  ], { now: 2026 });
  assert.equal(s.checked, 4);
  assert.deepEqual(s.counts, { preprint: 1, 'non-research': 1, uncited: 1, retracted: 1 });
  assert.equal(s.medianYear, 2019);
  assert.match(summaryLine(s), /4 of 5 checked: 1 preprint, 1 non-research item, 1 uncited older paper, median year 2019/);
  assert.match(summaryLine(listSummary([])), /No saved references/);
});

test('the trust report shows the reference flags line', () => {
  const r = trustReport({ papers: [{ doi: '10.1/a', workType: 'preprint', year: 2024 }, { doi: '10.1/b', workType: 'article', year: 2020 }] });
  const flags = r.items.find((i) => i.id === 'flags');
  assert.equal(flags.score, 0.5);
  assert.equal(trustReport({ papers: [{ doi: '10.1/a' }] }).items.find((i) => i.id === 'flags').state, 'unchecked');
});

test('claim strength reads only cited sentences and keeps citations and numbers', () => {
  const flags = claimStrength([
    'Zinc clearly demonstrates benefit in diarrhoea (Smith, 2020).',
    'Breastfeeding causes lower infection rates in 23% of infants [3].',
    'Malnutrition leads to stunting.',
    'This proves that ORS works (12).',
    'أثبتت الدراسة أن الزنك مفيد (علي، 2019).',
  ]);
  assert.equal(flags.length, 4);
  assert.equal(flags[0].fix.text, 'Zinc indicates benefit in diarrhoea (Smith, 2020).');
  assert.equal(flags[1].kind, 'cause');
  assert.equal(flags[1].fix.text, 'Breastfeeding is associated with lower infection rates in 23% of infants [3].');
  assert.equal(flags[2].fix.text, 'This suggests that ORS works (12).');
  assert.equal(flags[3].fix.text, 'أشارت الدراسة إلى أن الزنك مفيد (علي، 2019).');
  for (const f of flags) assert.ok(f.fix.text.includes(f.quote.match(/\(.*\)|\[.*\]/)[0]));
});

test('the writing check groups strong claims on their own', () => {
  const r = writingQuality({ text: 'Our results clearly show a benefit, and earlier work proved it (Ali, 2019). Rates were 12% (Omar, 2020).' });
  assert.equal(r.counts.claims, 1);
});

test('the transparency pack says what was not recorded', () => {
  const report = trustReport({});
  const empty = transparencyPack({ title: 'T', report, date: new Date('2026-12-16') });
  assert.match(empty, /# Transparency pack: T/);
  assert.match(empty, /No writing history on this device/);
  assert.match(empty, /No claims were checked/);
  assert.match(empty, /Not written yet/);
  const full = transparencyPack({
    report: trustReport({ aiUses: ['language'] }),
    totals: { you: { added: 900, steps: 12 }, app: { added: 100, steps: 3 }, days: 4 },
    decisions: { a: { status: 'supports', claim: 'Zinc helps.', source: 'Smith 2020', passage: 'Zinc reduced duration.' }, b: { status: 'contradicts' }, c: { status: 'rejected', claim: 'x' } },
  });
  assert.match(full, /The author's share of the words added: 90%/);
  assert.match(full, /2 decisions by the author: 1 supports, 1 contradicts, 0 not enough/);
  assert.match(full, /\*\*Supports\*\*: Zinc helps\.\n {2}- Source \(Smith 2020\): "Zinc reduced duration\."/);
  assert.match(full, /1 earlier decision was saved before/);
  assert.match(full, /language editing and grammar/);
});
