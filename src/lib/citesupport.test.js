import test from 'node:test';
import assert from 'node:assert/strict';
import { markedPieces, quoteIn, supportFromReply, supportPrompt, supportSentences } from './cite.js';

const abs = 'Background: Orphanage children are at risk of undernutrition. Methods: We measured 120 children aged 2-5 years in Kogi state. Results: Stunting affected 38% of institutionalised children, against 21% in the community. Conclusion: Children in institutional care need nutrition support.';
const claim = 'Children residing in institutional care, including orphanages, face a disproportionately high risk of failure to thrive and stunting.';

test('finds the abstract sentences that back a claim', () => {
  const out = supportSentences(abs, claim);
  assert.ok(out.length >= 1);
  assert.ok(out.some((s) => /institutional/.test(s)));
  assert.ok(!out.some((s) => /^Methods/.test(s)));
});

test('a quote counts only when the abstract holds it', () => {
  assert.equal(quoteIn(abs, 'Stunting affected 38% of institutionalised children'), 'Stunting affected 38% of institutionalised children');
  assert.equal(quoteIn(abs, '"stunting affected 38%  of institutionalised children"'), 'Stunting affected 38% of institutionalised children');
  assert.equal(quoteIn(abs, 'Stunting affected 60% of institutionalised children'), '');
});

test('marks sentences in place', () => {
  const s = 'Results: Stunting affected 38% of institutionalised children, against 21% in the community.';
  const p = markedPieces(abs, [s]);
  assert.equal(p.map((x) => x.text).join(''), abs);
  assert.deepEqual(p.filter((x) => x.mark).map((x) => x.text), [s]);
});

test('a verdict without its quote is dropped', () => {
  assert.deepEqual(supportFromReply({ verdict: 'supports', quote: 'Stunting affected 38% of institutionalised children' }, abs), { verdict: 'supports', quote: 'Stunting affected 38% of institutionalised children' });
  assert.equal(supportFromReply({ verdict: 'supports', quote: 'made up words that are not there' }, abs), null);
  assert.deepEqual(supportFromReply({ verdict: 'no', quote: '' }, abs), { verdict: 'no', quote: '' });
  assert.match(supportPrompt(claim, abs), /letter for letter/);
});
