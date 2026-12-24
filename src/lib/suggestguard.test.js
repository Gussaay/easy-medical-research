import test from 'node:test';
import assert from 'node:assert/strict';
import { callsSignificant, guardClaims, guardItem, inTable, isTableText, offer, sameToReader, unadjusted, unsupportedClaims } from './suggestguard.js';
import { changesName, checkReply, needsOwnCheck, unitPrompt } from './fullreview.js';
import { significanceCorrections, adjustedResult } from './resultscheck.js';

const PAPER = `Growth of infants in a ward
Abstract
This cross-sectional study included 80 infants with low growth score (LGS).
Methods
Data were collected by interview. Informed consent was obtained from the mothers.
Results
Feeding was linked with growth (p = 0.012).
References
1. A STROBE paper. J. 2019.`;

test('a statement the paper does not make is offered, never stated', () => {
  const add = guardClaims({ kind: 'add', text: 'This study adhered to the STROBE guidelines.' }, 'The study was cross-sectional.');
  assert.equal(add.text, '[Add if true: This study adhered to the STROBE guidelines]');
  assert.equal(add.flag, 'fill');
  assert.equal(add.plainText, 'This study adhered to the STROBE guidelines.');
  const rep = guardClaims({ kind: 'replace', find: 'The study was cross-sectional.', replace: 'The study was cross-sectional, reported following STROBE.' }, 'The study was cross-sectional.');
  // Offered on its own (E2): never hung on the end of the author's sentence.
  assert.deepEqual([rep.kind, rep.find, rep.replace, rep.after, rep.text, rep.flag], ['add', '', '', '', '[Add if true: reported following STROBE]', 'fill']);
  assert.equal(offer('Approval came from [committee].'), '[Add if true] Approval came from [committee].');
});

test('claims on ethics, consent, funding, registration and methods are all held', () => {
  const ids = (s) => unsupportedClaims(s, 'We measured infants.').map((c) => c.id);
  assert.deepEqual(ids('Ethical approval was obtained from the university committee.'), ['ethics']);
  assert.deepEqual(ids('Written informed consent was obtained from the mothers.'), ['written-consent']);
  assert.deepEqual(ids('This research received no external funding.'), ['funding']);
  assert.deepEqual(ids('The study was registered in PROSPERO.'), ['registration']);
  assert.deepEqual(ids('Participants were selected by simple random sampling.'), ['random-sample']);
  assert.deepEqual(ids('The sample size was calculated for a 95% confidence level.'), ['sample-size']);
  assert.deepEqual(ids('Future studies should use random sampling.'), []);
  assert.deepEqual(ids('The infants were measured every week.'), []);
});

test('what the paper does say is not held', () => {
  assert.deepEqual(unsupportedClaims('Informed consent was obtained from all mothers.', 'Informed consent was obtained from the mothers.'), []);
  assert.deepEqual(unsupportedClaims('The report follows STROBE.', 'We followed the STROBE checklist.'), []);
});

test('the review offers the invented STROBE sentence, though a reference names STROBE', () => {
  const passage = 'This cross-sectional study included 80 infants with low growth score (LGS).';
  const out = checkReply({ summary: 's', fixes: [], add: [{ after: passage, text: 'The study is reported in line with the STROBE statement.', why: 'x' }] }, passage, 'u', '', { paper: PAPER });
  assert.match(out.items[0].text, /^\[Add if true: /);
  assert.equal(out.items[0].flag, 'fill');
});

test('table text and edits nobody can see are not suggestions', () => {
  assert.equal(sameToReader('chi-square test', 'chi\u2011square test'), true);
  assert.equal(sameToReader('the test', 'a test'), false);
  assert.equal(isTableText('| Sex | 12 | 14 |'), true);
  assert.equal(isTableText('Table 3 : growth and age Diagnosis Total P value'), true);
  assert.equal(isTableText('Table 3 shows that growth fell with age.'), false);
  assert.equal(isTableText('Of the 80 infants, 45 (56.3%) had low growth.'), false);
  assert.equal(inTable('Growth fell.\n| Male | 12 | 14 |', 'Male | 12'), true);
  const passage = 'Table 3 : growth and age Diagnosis Total P value low 12 14\nWe used the chi-square test here.';
  const out = checkReply({ summary: '', fixes: [
    { find: 'growth and age Diagnosis', replace: 'growth by age: Diagnosis', why: 'x' },
    { find: 'the chi-square test', replace: 'the chi\u2011square test', why: 'x' },
    { find: 'We used the chi-square test here.', replace: 'The chi-square test was used.', why: 'x' },
  ] }, passage);
  assert.equal(out.items.length, 1);
  assert.equal(out.dropped, 2);
});

test('the name warning leaves spelling fixes and the paper’s own abbreviations alone', () => {
  const abbrs = new Set(['FTT']);
  assert.equal(changesName('weight-for-age Zscores were', 'weight-for-age Z-scores were'), false);
  assert.equal(changesName('the FFT group', 'the FTT group', abbrs), false);
  assert.equal(changesName('the FFT group', 'the FTT group'), true, 'without a definition the author checks');
  assert.equal(changesName('in Nortova orphanage', 'in Naortova orphanage', abbrs), true);
  assert.equal(needsOwnCheck('Zscores of 45', 'Z-scores of 45'), false);
  assert.equal(needsOwnCheck('in the hospital', 'in Omdurman hospital', abbrs), true);
});

const ROW = { field: { name: 'feed' }, p: 0.0196, holmP: 0.183, adjusted: 'Adjusted for weight at birth, the odds ratio for "more" is 3.11 (95% CI 0.23 to 42.41, p = 0.395), compared with 11 before adjustment. The conclusion changes after adjustment.' };
const FLAG = { vars: ['out', 'feed'], written: '0.011', chiP: 0.0112 };

test('a result that does not survive correction is not called significant', () => {
  assert.equal(adjustedResult(ROW.adjusted).p, 0.395);
  const [c] = significanceCorrections([ROW, { field: { name: 'age' }, p: 0.0001, holmP: 0.001, adjusted: '' }], [FLAG]);
  assert.match(c.sentence, /not statistically significant after Holm correction for 2 tests \(p = 0\.183\) or after adjustment for weight at birth \(odds ratio 3\.11/);
  assert.equal(callsSignificant('There was a significant association (p = 0.011).', c), true);
  assert.equal(callsSignificant('There was no significant association (p = 0.011).', c), false);
  assert.equal(callsSignificant('There was a significant association (p = 0.001).', c), false);
  const item = guardItem({ kind: 'replace', find: 'there is significant statically association (P value (0.011)', replace: 'There was a statistically significant association between feeding and growth (p = 0.011).', flag: '' }, { corrections: [c] });
  assert.match(item.replace, /^There was an association between feeding and growth \(p = 0\.011\)\. This result was not statistically significant after/);
  assert.equal(item.flag, 'numbers');
  assert.equal(unadjusted('The difference was statistically significant (p = 0.011).'), 'The difference was seen before correction (p = 0.011).');
});

test('a result that holds after correction is left alone', () => {
  assert.deepEqual(significanceCorrections([{ field: { name: 'age' }, p: 0.0001, holmP: 0.001, adjusted: '' }]), []);
});

test('what the author already put in, skipped or reworded is theirs', () => {
  const mine = { kind: 'add', text: 'We followed STROBE.', status: 'in' };
  assert.equal(guardItem(mine, { own: '' }), mine);
  const worded = { kind: 'add', text: 'We followed STROBE.', edited: 'We followed STROBE.' };
  assert.equal(guardItem(worded, { own: '' }), worded);
});

test('the review prompt names one abstract limit and the results that do not hold', () => {
  const p = unitPrompt({ text: 'x', unit: { kind: 'abstract', title: 'Abstract', parts: 1 }, abstractMax: 250, corrections: [{ written: ['0.011'], sentence: 'Not significant after correction.' }] });
  assert.match(p, /in at most 250 words/);
  assert.match(p, /p = 0\.011: Not significant after correction/);
  assert.match(p, /Add if true/);
});
