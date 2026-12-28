import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPrisma, prismaSummary, prismaMarkdown, PRISMA_ITEMS } from './prismaChecklist.js';
import { auditJournal, journalAuditText } from './journalRules.js';
import { authorCompare, authorLine, auditJson, typedSurnames } from './refAudit.js';

const SR = `Zinc for childhood diarrhoea: a systematic review and meta-analysis
Abstract
Background: Diarrhoea kills children.
Methods: We searched PubMed.
Results: Nine trials.
Conclusions: Zinc helps.
Introduction
Little is known about zinc in Sudanese children. We aimed to pool trials of zinc.
Methods
We searched PubMed, Embase and Scopus up to March 2026. Studies were included if they were randomised. Two reviewers independently screened titles. Data were extracted with a piloted form. Risk of bias was judged with RoB 2. We pooled risk ratios with a random-effects model and I2. Publication bias was judged with a funnel plot.
Results
The flow diagram shows 9 studies included. The pooled risk ratio was 0.8 (95% CI 0.7 to 0.9).
Discussion
A limitation is the small number of trials.
Funding: none.
Competing interests: the authors declare no competing interests.`;

test('PRISMA checklist has 27 items and finds passages with their quotes', () => {
  assert.equal(PRISMA_ITEMS.length, 27);
  const rows = checkPrisma(SR);
  assert.equal(rows.length, 27);
  const by = (n) => rows.find((r) => r.n === n);
  assert.ok(by(1).found);
  assert.ok(by(6).found && /PubMed/.test(by(6).quote));
  assert.ok(by(8).found && /independently/.test(by(8).quote));
  assert.ok(by(26).found);
  assert.equal(by(24).found, false); // no registration
  assert.equal(by(15).found, false); // no GRADE
  const s = prismaSummary(rows);
  assert.equal(s.found + s.missing, 27);
  const md = prismaMarkdown(rows, new Set([1]), 'Zinc');
  assert.match(md, /\| 1 \| Title \| Title:.*? \| Reported \|/);
  assert.match(md, /\| 24 \|.*Not found/);
});

test('journal audit lists only blocking issues, each tied to its rule', () => {
  const ok = auditJournal(SR, { abstractWords: 250, structuredAbstract: true, funding: true, coi: true }, '1. A\n2. B');
  assert.equal(ok.issues.length, 0);
  assert.equal(ok.checked.length, 4);
  const bad = auditJournal(SR, { abstractWords: 5, registration: true, maxReferences: 1, numbered: 'author-year' }, '1. A ref 2020\n2. B ref 2021');
  const rules = bad.issues.map((i) => i.rule).join(' | ');
  assert.match(rules, /Abstract words: 5 at most/);
  assert.match(rules, /registration required/);
  assert.match(rules, /References: 1 at most/);
  assert.match(journalAuditText(bad, { journal: 'BMJ' }), /to fix before submission/);
  assert.match(journalAuditText(auditJournal(SR, {}), {}), /No rules entered/);
});

test('author comparison flags names not on the record, and respects et al.', () => {
  const rec = [{ family: 'Bhutta' }, { family: 'Black' }, { family: 'Lazzerini' }];
  assert.deepEqual(typedSurnames('1. Bhutta ZA, Black RE, et al. Zinc. Lancet. 2013').names, ['bhutta', 'black']);
  const etal = authorCompare('1. Bhutta ZA, Black RE, et al. Zinc. Lancet. 2013', rec);
  assert.equal(authorLine(etal), '');
  const wrong = authorCompare('2. Smith J, Black RE. Zinc. Lancet. 2013', rec);
  assert.ok(wrong.firstDiffers);
  assert.deepEqual(wrong.notOnRecord, ['smith']);
  assert.match(authorLine(wrong), /not on the index record: smith/);
  assert.equal(authorCompare('Zinc trial', []), null);
  const json = JSON.parse(auditJson([{ number: 2, raw: '2. Smith J, Black RE. Zinc. Lancet. 2013', state: 'mismatch', record: { title: 'Zinc', authors: rec, year: 2013 }, fields: [] }], { at: 'x' }));
  assert.equal(json.references[0].typed, '2. Smith J, Black RE. Zinc. Lancet. 2013');
  assert.deepEqual(json.references[0].authors.notOnRecord, ['smith']);
  assert.match(json.note, /not the same as fabricated/);
});

test('PRISMA checklist: text without headings is still searched', async () => {
  const { checkPrisma } = await import('./prismaChecklist.js');
  const r = checkPrisma('We searched PubMed and Embase on 1 March 2025. Risk of bias was assessed with RoB 2 by two reviewers.');
  assert.ok(r.filter((x) => x.found).length >= 2);
});
