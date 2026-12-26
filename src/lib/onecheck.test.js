// The separate checks on the same sample papers, against the one list (simpler flow, step 3):
// no finding of theirs may be missing, and the one count is the sum of its lines.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkText, countWords, oneCheck, wordsKey } from './onecheck.js';
import { analyseManuscript } from './manuscript.js';
import { readinessScan } from './readiness.js';
import { consistencyCheck } from './consistency.js';
import { statCheck } from './publishing2.js';
import { writingQuality } from './writingQuality.js';
import { projectSubmitInput, referenceFlaws, citationMatch } from './submitCheck.js';
import { buildPlan } from './fixengine.js';
import { compareResults, dataFacts } from './resultscheck.js';
import { applyFix, docText, newDoc } from './tracked.js';
import { blanksOf } from './quickfix.js';

const DRAFT = `Exclusive breastfeeding and diarrhoea among infants attending three health centres: a cross-sectional study

Abstract
Background: Diarrhea is common in infants. Methods: We studied 120 infants. Results: Diarrhoea was less common in breastfed infants. Conclusion: Breastfeeding causes less diarrhoea.

Introduction
Diarrhoea is a leading cause of illness in young children and most episodes are treated at home [1]. As an AI language model, I cannot access the latest figures. It is important to note that studies have shown a higher risk of diarrhoea in infants who are not breastfed in many settings. Research has shown that mortality is reduced where breastfeeding is common in the first months of life. Evidence reported in many countries shown an increased prevalence of pneumonia in the same infants [9].

Methods
This cross-sectional study included 120 infants aged 0 to 11 months. SAM was assessed in every infant. SAM was defined by weight. Zscores were calculated and mean weight was 5kg . Data were analysed with SPSS version 26 and the chi-square test.

Results
A total of 120 infants were included. Diarrhoea was reported in 45 (37.5%) infants and about 20 percent had fever. The difference was significant (p = 0.21). The difference by sex was not significant (p = 0.01). The boys were [N] in number.

Discussion
Our findings prove that breastfeeding causes less diarrhoea [2]. This is consistent with other studies [3].

Conclusion
In conclusion, breastfeeding protects infants. We recommend support for mothers.

References
1. Smith A, Jones B. Diarrhoea in young children in low income countries. Lancet. 2020;395:100-110. doi:10.1016/S0140-6736(20)30001-1
2. Smith A, Jones B. Diarrhoea in young children in low income countries. Lancet. 2020;395:100-110. doi:10.1016/S0140-6736(20)30001-1
3. Hassan M. Infant feeding.
5. Ali K, Omar S. Breastfeeding support in primary care, a survey of mothers. BMC Public Health. 2011;11:15.`;

const PROPOSAL = `Factors associated with late vaccination among children under two years: a research proposal

Introduction
Vaccination prevents many deaths in children each year [1]. Studies have found that late vaccination is associated with an increased risk of measles in many countries.

Objectives
To estimate the prevalence of late vaccination among children under two years.

Methods
A community-based cross-sectional study will be conducted. Mothers will be interviewed at home. The study will be carried out in ten villages and every mother with a child under two years will be invited to take part in it by a trained interviewer who speaks the local language.

References
1. World Health Organization. Immunization coverage: key facts. Geneva: WHO; 2023.`;

const CHECKS = [{ state: 'mismatch', fields: [{ name: 'year', result: 'differ' }] }, { state: 'verified' }, { state: 'no-index-record' }, { state: 'verified' }];
const DATASET = {
  fields: [{ name: 'fever', label: 'Fever', type: 'choice', options: ['Yes', 'No'] }, { name: 'weight', label: 'Weight', type: 'number' }],
  records: Array.from({ length: 20 }, (_, i) => ({ id: i, values: { fever: i < 9 ? 'Yes' : 'No', weight: i % 3 ? 5 + i / 10 : '' } })),
};
const run = (text, more = {}) => oneCheck({ text, analysis: analyseManuscript(text), ...more });
const CITED = /\[\d|\(\d|\bet al\b|\((?:19|20)\d\d\)|, (?:19|20)\d\d\)/;
const has = (c, words) => c.findings.some((f) => [f.en, f.whyEn, f.quote, ...(f.rows || [])].join(' ').replace(/\s+/g, ' ').includes(String(words).replace(/\s+/g, ' ')));

for (const [name, text] of [['a draft', DRAFT], ['a proposal', PROPOSAL]]) {
  const analysis = analyseManuscript(text);
  const c = run(text, { checks: name === 'a draft' ? CHECKS : null });

  test(`${name}: every gap and every readiness check is in the one list`, () => {
    for (const g of analysis.gaps) {
      if (g.id === 'originality') continue; // before publishing, not among the faults of the text
      assert.ok(c.findings.some((f) => f.gap?.id === g.id || (g.id === 'ready-references' && f.gap?.id === 'no-refs') || (g.id === 'guideline' && f.kind === 'item')), g.id); // the guideline is said item by item
    }
    for (const r of readinessScan(text).checks.filter((x) => !x.pass && analysis.gaps.some((g) => g.id === `ready-${x.id}`))) assert.ok(c.findings.some((f) => f.gap?.id === `ready-${r.id}`), r.id);
  });

  test(`${name}: every fix the fix list offered is in the one list`, () => {
    const plan = buildPlan(c.body); // the old list also read DOIs in the references as abbreviations
    for (const i of [...plan.changes, ...plan.manual]) {
      if (i.area === 'abbreviation') assert.ok(c.findings.some((f) => f.id === `abbr:${i.id.split(':')[1]}`), i.id);
      if (i.area === 'consistency' && c.body.includes(i.before)) assert.ok(c.findings.some((f) => f.kind === 'rule' && f.quote === i.before) || /^(abstract|introduction)/i.test(i.before), i.title);
    }
  });

  test(`${name}: every wording flag, and every statistics and consistency flag`, () => {
    const q = writingQuality({ text: c.body, references: analysis.references });
    // "Studies have shown" with nobody named is asked for once: as a sentence with no source, or as the sentence without those words.
    for (const f of q.flags.filter((x) => x.kind === 'vague')) assert.ok(c.findings.some((x) => x.quote?.includes(f.quote) && (x.check === 'sources' || x.fix)) || text.split('\n').some((l) => l.includes(f.quote) && CITED.test(l.slice(l.indexOf(f.quote)))), f.quote);
    for (const f of q.flags.filter((x) => x.group !== 'refs' && x.kind !== 'vague')) assert.ok(has(c, f.quote) && has(c, f.why[0]), f.why[0]);
    for (const f of statCheck(c.body)) assert.ok(has(c, f.sentence), f.problem);
    for (const f of consistencyCheck(c.body)) {
      if (f.type === 'abbreviation') assert.ok(['CI', 'SD', 'OR'].some((x) => f.detail.includes(`"${x}"`)) || c.findings.some((x) => f.detail.startsWith(`"${x.abbr}"`)), f.detail);
      else assert.ok(c.findings.some((x) => x.kind === 'rule' || x.whyEn === f.detail), f.detail);
    }
  });

  test(`${name}: every reference and citation problem of "Before you submit"`, () => {
    const input = projectSubmitInput({ id: 'x' }, { text });
    const flaws = referenceFlaws(input.referencesText).flaws;
    assert.equal(c.findings.filter((x) => x.id === 'refs-order').length, flaws.some((f) => f.kind === 'numbering') ? 1 : 0);
    for (const f of flaws.filter((x) => x.kind !== 'numbering')) assert.ok(c.findings.some((x) => x.kind === 'reference' && x.quote.includes(f.raw.slice(0, 20))), `${f.kind} ${f.raw}`);
    const m = citationMatch(input.body, input.referencesText);
    if (m.missing.length || m.uncited.length || m.outOfOrder) {
      const rows = c.findings.find((f) => f.id === 'gap:cite-audit').rows.join('\n');
      for (const n of m.missing) assert.match(rows, new RegExp(`\\b${n}\\b`));
    }
  });

  test(`${name}: one count, the sum of its lines, with nothing listed twice`, () => {
    assert.equal(c.open, c.lines.reduce((n, l) => n + l.open, 0));
    assert.equal(c.fix, c.lines.reduce((n, l) => n + l.fix, 0));
    assert.equal(new Set(c.findings.map((f) => f.id)).size, c.findings.length);
    assert.match(countWords(c).en, new RegExp(`^${c.open} left`));
    assert.match(checkText(c, 'My paper'), /never passed/);
  });
}

test('a reference with several problems is one finding with every reason', () => {
  const c = run(DRAFT, { checks: CHECKS });
  const three = c.findings.filter((f) => f.kind === 'reference' && f.number === 3);
  assert.equal(three.length, 1);
  assert.match(three[0].whyEn, /Not found/);
  assert.match(three[0].whyEn, /no year/i);
  assert.equal(c.findings.find((f) => f.number === 1).level, 'fix');
});

test('the results are read against the data when there is a data file', () => {
  const without = run(DRAFT);
  assert.equal(without.lines.find((l) => l.id === 'results').state, 'no-data');
  const c = run(DRAFT, { dataset: DATASET });
  const results = analyseManuscript(DRAFT) && DRAFT.split('\nResults\n')[1].split('\nDiscussion')[0];
  const cmp = compareResults(results, dataFacts(DATASET.fields, DATASET.records));
  for (const r of cmp.rows.filter((x) => x.status === 'differs')) assert.ok(has(c, r.sentence));
  assert.ok(cmp.placeholders.every((s) => has(c, s)));
  assert.ok(c.findings.some((f) => f.kind === 'empty-cells'));
});

test('a check that did not run is never a pass', () => {
  const c = run('A short clean text. '.repeat(30));
  assert.equal(c.complete, false);
  assert.ok(c.notRun.includes('language'));
  const empty = { open: 0, complete: false };
  assert.equal(countWords(empty).en, 'Nothing left in the checks that ran');
  assert.equal(countWords({ open: 0, complete: true }).en, 'Nothing left to look at');
});

test('leaving a finding takes it off the count and keeps it in the list', () => {
  const c = run(DRAFT);
  const one = c.findings[0];
  const after = run(DRAFT, { left: { [one.id]: 1 } });
  assert.equal(after.open, c.open - 1);
  assert.equal(after.findings.length, c.findings.length);
  assert.equal(after.left, 1);
});

test('a fix put in the document takes its finding off the list', () => {
  let doc = newDoc(DRAFT);
  const c = oneCheck({ text: docText(doc), doc });
  const fixable = c.findings.filter((f) => f.fix && !blanksOf(f.fix.text).length);
  assert.ok(fixable.length >= 5);
  for (const f of fixable) {
    const out = applyFix(doc, f.fix);
    const next = oneCheck({ text: docText(out.doc), doc: out.doc });
    assert.ok(!next.findings.some((x) => x.id === f.id), `${f.en}: ${f.quote}`);
  }
});

test('the AI reading of a claim is on the line of its chapter, with its layer, and what is dealt with is not counted', () => {
  const doc = newDoc(DRAFT);
  const id = doc.paras.find((p) => p.o.startsWith('Our findings prove')).id;
  const unit = { key: 'u1', title: 'Discussion', state: 'done', ids: [id], items: [
    { id: '1', kind: 'replace', find: 'Our findings prove that breastfeeding causes less diarrhoea', replace: 'Breastfeeding was associated with less diarrhoea', type: 'claim', why: 'A cross-sectional study cannot show cause' },
    { id: '2', kind: 'replace', find: 'This is consistent with other studies', replace: 'This agrees with other studies', type: 'language', why: 'Shorter', status: 'skipped' }] };
  const c = oneCheck({ text: DRAFT, doc, review: { units: [unit] } });
  const mine = c.findings.filter((f) => f.kind === 'review');
  assert.equal(mine.length, 1);
  assert.equal(mine[0].layer, 'c');
  assert.equal(mine[0].check, 'writing');
  assert.equal(mine[0].line, 'discussion');
});

test('the same words give the same key', () => {
  assert.equal(wordsKey('A  b'), wordsKey('a b'));
  assert.notEqual(wordsKey('a b'), wordsKey('a c'));
});

test('the same thing said by two checks is one finding', () => {
  const c = run(DRAFT, { checks: CHECKS });
  assert.equal(c.findings.filter((f) => /\bSAM\b/.test(`${f.en} ${f.whyEn}`)).length, 1);
  assert.equal(c.findings.filter((f) => /"diarrhea"/.test(f.whyEn)).length, 1);
  const cites = c.findings.find((f) => f.id === 'gap:cite-audit');
  assert.ok(cites.rows.some((r) => /^Citation 9 points past/.test(r)));
  assert.equal(cites.en, `${cites.rows.length} problems between the citations and the list`);
});
