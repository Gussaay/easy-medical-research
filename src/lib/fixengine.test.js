import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  abbreviationRewrite, abbreviationUses, buildPlan, countPlan, findExpansion, fixFor,
  itemForExpansion, paragraphsOf, planSummaryLine, referenceFindings, referenceTextFromRecord,
  rewriteParagraph, spellingConflicts, usageConflicts,
} from './fixengine.js';
import { applyFix, docText, newDoc } from './tracked.js';

const PAPER = [
  'Growth faltering among institutionalised infants in Khartoum: a cross-sectional study',
  'Abstract',
  'Background: Severe acute malnutrition (SAM) is common in orphanages. We measured weight-for-age z-score (WAZ) in 210 infants.',
  'Methods',
  'This was a cross-sectional study in three orphanages. Weight was measured with a Seca scale and length with a stadiometer.',
  'Results',
  'The prevalence of SAM was 18.5 percent of infants. Stunting was 31.2%. The difference was significant (p = 0.000).',
  'Discussion',
  'The behavior of caregivers mattered. Behaviour was recorded in every file. The center nurse reviewed each file.',
  'Conclusion',
  'SAM and MUAC should both be recorded at admission.',
  'References',
  '1. Smith J. Growth in orphanages. Arch Dis Child. 2019;104(3):210-5. doi:10.1136/adc.2018.1',
].join('\n');

test('spelling: both spellings in the paper, the commoner one wins', () => {
  const c = spellingConflicts('The behavior was noted. Behaviour was recorded. Behaviour again.');
  assert.equal(c.length, 1);
  assert.equal(c[0].keep, 'behaviour');
  assert.equal(c[0].change, 'behavior');
});

test('rewriteParagraph: spelling, percent, spacing and an impossible p', () => {
  const usage = usageConflicts('50 percent of 40% and p = 0.000');
  assert.equal(usage.length, 2);
  const out = rewriteParagraph('Behavior was 18.5 percent , and 31.2% of files .  p = 0.000', {
    spelling: [{ change: 'behavior', keep: 'behaviour' }],
    usage,
  });
  assert.match(out.text, /^Behaviour was 18\.5%/);
  assert.match(out.text, /31\.2% of files\./);
  assert.match(out.text, /p < 0\.001$/);
  assert.ok(out.notes.length >= 3);
});

test('rewriteParagraph keeps a sentence-initial capital', () => {
  const out = rewriteParagraph('Behavior problems were common.', {
    spelling: [{ change: 'behavior', keep: 'behaviour' }],
  });
  assert.equal(out.text, 'Behaviour problems were common.');
});

test('abbreviations: defined ones are left alone, undefined ones are found', () => {
  const uses = abbreviationUses('Severe acute malnutrition (SAM) was common. SAM recurred. MUAC fell. MUAC fell again.');
  const names = uses.map((u) => u.abbr);
  assert.ok(!names.includes('SAM'), 'SAM is defined in the paper');
  assert.ok(names.includes('MUAC'));
});

test('the full term behind an abbreviation is found in the paper', () => {
  assert.equal(findExpansion('Severe acute malnutrition was common in the sample.', 'SAM')?.term, 'Severe acute malnutrition');
  assert.equal(findExpansion('Weight-for-age z-score was recorded.', 'WAZ')?.term, 'Weight-for-age z-score');
  assert.equal(findExpansion('Nothing here spells it out.', 'SAM'), null);
});

test('an abbreviation is defined at its first use', () => {
  const r = abbreviationRewrite('Severe acute malnutrition was common. Later SAM was treated.', 'SAM', 'severe acute malnutrition');
  assert.ok(r);
  assert.match(r.after, /malnutrition \(SAM\)/);
});

test('an abbreviation the paper never writes out becomes a question', () => {
  const plan = buildPlan('MUAC was low in 40 infants. MUAC was measured twice.');
  const ask = plan.manual.find((m) => m.id === 'abbreviation:MUAC');
  assert.ok(ask, 'MUAC needs the author');
  assert.equal(ask.kind, 'ask');
  assert.match(ask.ask.label, /MUAC/);
  // Once the author gives the term, it becomes a change the app can make.
  const item = itemForExpansion('MUAC was low in 40 infants. MUAC was measured twice.', 'MUAC', 'mid-upper arm circumference');
  assert.ok(item);
  assert.match(item.after, /mid-upper arm circumference \(MUAC\)/);
});

test('readiness: keywords and statements are drafted, sections are not invented', () => {
  const plan = buildPlan(PAPER);
  const keywords = plan.changes.find((c) => c.id === 'readiness:keywords');
  assert.ok(keywords, 'a keywords line is offered');
  assert.match(keywords.text, /^Keywords: /);
  assert.ok(keywords.confirm.length, 'the author confirms the words');
  const funding = plan.changes.find((c) => c.id === 'readiness:funding');
  assert.ok(funding);
  assert.ok(funding.confirm.length, 'a funding statement lists what the author must confirm');
  // A paper with no Methods section: the app names it and says it will not write it.
  const thin = buildPlan('A study of growth.\n\nWe looked at 40 infants.');
  const methods = thin.manual.find((m) => m.id === 'readiness:methods');
  assert.ok(methods, 'a missing section is named, not written');
  assert.equal(methods.fixable, false);
});

test('references: a differing record gives a corrected entry, a missing one is not invented', () => {
  const results = [
    {
      number: 1, raw: '1. Smith J. Growth in orphanages. Arch Dis Child. 2019;104(2):210-5.',
      state: 'mismatch', index: 'Crossref',
      fields: [{ name: 'Pages', draft: '210-5', index: '210-215', result: 'differ' }],
      record: {
        title: 'Growth in orphanages', journal: 'Archives of Disease in Childhood', year: 2019,
        volume: '104', issue: '3', pages: '210-215', doi: '10.1136/adc.2018.1',
        authors: [{ family: 'Smith', given: 'Jane' }],
      },
    },
    { number: 2, raw: '2. Nobody A. A paper that does not exist. 2024.', state: 'no-index-record', fields: [] },
  ];
  const findings = referenceFindings(results);
  const fixed = findings.find((f) => f.number === 1);
  assert.equal(fixed.fixable, true);
  assert.match(fixed.text, /Smith J/);
  assert.match(fixed.text, /104\(3\):210-215/);
  assert.match(fixed.text, /doi:10\.1136/);
  const missing = findings.find((f) => f.number === 2);
  assert.equal(missing.fixable, false);
  assert.equal(missing.status, 'could not verify');
});

test('a reference entry is built from the record in Vancouver order', () => {
  const text = referenceTextFromRecord({
    title: 'Severe malnutrition in infancy', journal: 'BMC Pediatrics', year: 2020,
    volume: '20', issue: '1', pages: '45-52', doi: '10.1186/s12887-020-1',
    authors: [{ family: 'Ahmed', given: 'Osman' }, { family: 'Eltayeb', given: 'Qusay' }],
  });
  assert.match(text, /Ahmed O, Eltayeb Q\. Severe malnutrition in infancy\. BMC Pediatrics\. 2020;20\(1\):45-52\. doi:10\.1186/);
});

test('every fix the engine offers actually changes the paper when applied', () => {
  const doc = newDoc(PAPER);
  const plan = buildPlan(PAPER);
  let d = doc;
  let applied = 0;
  for (const item of plan.changes) {
    const fix = fixFor(item, { text: PAPER });
    if (!fix) continue;
    d = applyFix(d, fix).doc;
    applied += 1;
  }
  const after = docText(d);
  assert.ok(applied >= 3);
  assert.ok(!/p = 0\.000/.test(after), 'the impossible p was written as p < 0.001');
  assert.ok(/Keywords: /.test(after), 'the keywords line went in');
  assert.ok(/Funding/.test(after), 'the funding statement went in');
});

test('the plan says what it can fix and what it cannot', () => {
  const plan = buildPlan('A study of growth.\n\nWe looked at 40 infants. MUAC was low. MUAC was low again.');
  const counts = countPlan(plan);
  assert.equal(counts.total, plan.changes.length + plan.manual.length);
  assert.ok(counts.canFix >= 2 && counts.needYou >= 2);
  assert.match(planSummaryLine(plan), /change/);
  assert.deepEqual(paragraphsOf('a\n\nb').length, 2);
});
