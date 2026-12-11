import test from 'node:test';
import assert from 'node:assert/strict';
import { draftContext, DRAFT_SIZES } from './draftcontext.js';

const filler = (w, n) => Array.from({ length: n }, () => w).join(' ');
const paper = [
  'Failure to thrive among infants in Khartoum',
  'Abstract', `We studied 70 infants. ${filler('abs', 300)}`,
  'Introduction', `INTRO-START ${filler('intro', 3000)}`,
  'Methods', `METHODS-START A cross-sectional study at Omdurman hospital. ${filler('meth', 3000)}`,
  'Results', `RESULTS-START ${filler('res', 3000)}`,
  'Discussion', `DISCUSSION-START ${filler('disc', 3000)}`,
].join('\n');

test('a short paper goes whole', () => {
  assert.equal(draftContext('Short paper.', [], 9000), 'Short paper.');
});

test('a long paper keeps the title, the item sections and the methods, within the limit', () => {
  const out = draftContext(paper, [{ section: 'introduction' }], 4500);
  assert.ok(out.length <= 4500, String(out.length));
  assert.match(out, /Failure to thrive/);
  assert.match(out, /INTRO-START/);
  assert.match(out, /METHODS-START A cross-sectional study/);
  assert.match(out, /We studied 70 infants/);
  assert.doesNotMatch(out, /DISCUSSION-START/);
});

test('sizes shrink', () => {
  assert.ok(DRAFT_SIZES.every((s, i) => i === 0 || s < DRAFT_SIZES[i - 1]));
  for (const s of DRAFT_SIZES) assert.ok(draftContext(paper, [{ section: 'results' }], s).length <= s);
});
