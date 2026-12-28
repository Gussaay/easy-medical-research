import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractDois, readinessScan, uncitedClaims } from './readiness.js';

test('readiness scan scores and flags desk-reject risks', () => {
  const good = 'A randomised controlled trial\nAbstract: Study report.\nKeywords: zinc; trial\nMethods\nEthical approval was obtained from the ethics committee. Informed consent was obtained. Trial registered in NCT12345678.\nResults\nWe recruited 200 participants.\nDiscussion\nThe study has limitations.\nFunding: none.\nConflicts of interest: none.\nAuthor contributions: QE designed and drafted the study.\nData availability: data are available upon request.\nReferences\n1. Example citation 2025.';
  const scan = readinessScan(good);
  assert.equal(scan.score, 100);
  assert.equal(scan.deskRejectRisks.length, 0);
  const bad = readinessScan('Some text about children.');
  assert.ok(bad.score < 30);
  assert.ok(bad.deskRejectRisks.length >= 3);
});

test('DOI extraction and uncited claims', () => {
  assert.deepEqual(
    extractDois('See doi:10.1016/S0140-6736(20)30001-1 and 10.1000/xyz123.'),
    ['10.1016/s0140-6736(20)30001-1', '10.1000/xyz123'],
  );
  const claims = uncitedClaims('Studies have shown that zinc reduces diarrhoea duration in young children substantially. We recruited 200 children from the clinic.');
  assert.equal(claims.length, 1);
});

test('readiness and journal audit require actual author declarations, not headings or bibliography terms', async () => {
  const { auditJournal } = await import('./journalRules.js');
  const text = 'A cohort study\nMethods\nInformed consent was obtained from parents.\nFunding\nResults\nConflicts of interest are important in research.\nReferences\n1. Paper on ethical approval and funding. 2025.';
  const scan = readinessScan(text);
  for (const key of ['ethics','funding','conflicts']) assert.equal(scan.checks.find(c=>c.id===key).pass,false,key);
  assert.equal(scan.checks.find(c=>c.id==='consent').pass,true);
  const audit = auditJournal(text,{ethics:true,funding:true,coi:true});
  assert.equal(audit.issues.length,3);
  assert.equal(scan.checks.some(c=>c.id==='registration'),false);
  assert.equal(scan.total,scan.checks.length);
  assert.equal(scan.passed,scan.checks.filter(c=>c.pass).length);
});
