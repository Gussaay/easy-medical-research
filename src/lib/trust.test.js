import { test } from 'node:test';
import assert from 'node:assert/strict';
import { citationAudit, compareReference, parseReferenceList } from './verifier.js';
import { buildEvidenceRows, diffRuns, extractClaims, quoteGate } from './evidence.js';

test('F1: parse + five-state comparison', () => {
  const entries = parseReferenceList(
    '1. Smith J. Zinc for diarrhoea. Lancet. 2020;395:100-110. doi:10.1016/S0140-6736(20)30001-1\n'
    + '2. Ministry of Health. National Child Health Strategy 2024. Khartoum.',
  );
  assert.equal(entries.length, 2);
  assert.equal(entries[0].doi, '10.1016/s0140-6736(20)30001-1');
  assert.equal(entries[0].year, 2020);

  const record = { title: 'Zinc for diarrhoea', year: 2020, pages: '100-110', titleMatched: true };
  assert.equal(compareReference(entries[0], record).state, 'verified');
  assert.equal(compareReference(entries[0], { ...record, year: 2019 }).state, 'partially-verified');
  assert.equal(compareReference(entries[0], { ...record, pages: '200-210' }).state, 'mismatch');
  assert.equal(compareReference(entries[1], null).state, 'no-index-record');
});

test('F2: citation audit exact on correct draft, catches defects', () => {
  const refs = '1. Smith J. A. 2020.\n2. Jones K. B. 2021.\n3. Lee M. C. 2022.';
  const good = citationAudit('Zinc helps [1]. Trials agree [2,3]. Smith (2020) showed it.', refs);
  assert.equal(good.entries, 3);
  assert.equal(good.findings.filter((f) => f.kind === 'cited-not-listed').length, 0);

  const bad = citationAudit('Claim one [2]. Claim two [5].', refs);
  const kinds = bad.findings.map((f) => f.kind);
  assert.ok(kinds.includes('cited-not-listed')); // [5]
  assert.ok(kinds.includes('listed-not-cited')); // 1 and 3
});

test('F3: claims, quote gate, human-only verdicts, rejection binding', () => {
  const draft = 'Zinc reduced diarrhoea duration by 12 hours in children under five [1]. The clinic is busy.';
  const claims = extractClaims(draft);
  assert.equal(claims.length, 1);

  const source = {
    id: 's1', label: 'Smith 2020',
    text: 'We randomised 400 children with acute diarrhoea. Zinc reduced diarrhoea duration by 12 hours in children under five years. No serious adverse events occurred during follow-up.',
  };
  const rows = buildEvidenceRows(claims, [source], {});
  assert.equal(rows[0].status, 'suggested');
  assert.ok(quoteGate(rows[0].passage, source.text));
  assert.ok(!quoteGate('Zinc cured every child instantly.', source.text));

  // decision persists for exact pair; edited claim reopens as suggested
  const decisions = { [rows[0].id]: { status: 'rejected', note: 'wrong outcome', decidedAt: 'x' } };
  assert.equal(buildEvidenceRows(claims, [source], decisions)[0].status, 'rejected');
  const edited = extractClaims('Zinc reduced diarrhoea duration by 24 hours in children under five [1].');
  assert.equal(buildEvidenceRows(edited, [source], decisions)[0].status, 'suggested');

  const noText = buildEvidenceRows(claims, [{ id: 's2', label: 'Paywalled', text: '' }], {});
  assert.equal(noText[0].status, 'cannot-access');
});

test('F5: run diff', () => {
  const diff = diffRuns(
    { findings: [{ key: 'a' }, { key: 'b' }] },
    { findings: [{ key: 'b' }, { key: 'c' }] },
  );
  assert.deepEqual(diff.newFindings.map((f) => f.key), ['c']);
  assert.deepEqual(diff.fixed.map((f) => f.key), ['a']);
  assert.deepEqual(diff.stillOpen.map((f) => f.key), ['b']);
});
