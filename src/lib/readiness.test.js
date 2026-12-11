import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractDois, readinessScan, uncitedClaims } from './readiness.js';

test('readiness scan scores and flags desk-reject risks', () => {
  const good = 'Abstract. Keywords: zinc. Methods. Results. Discussion. Limitations. References. Ethics approval obtained, informed consent, funding: none, conflicts declared, author contributions, data availability statement, acknowledgements, registered in PROSPERO.';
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
