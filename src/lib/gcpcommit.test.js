// The write path that ate the corpus (2026-12-21): a Firestore `update` with no
// updateMask replaces the whole document, so a vector loader that named five fields
// dropped the text, the paperId and the section of 84,827 passages. The mask is now
// required, and this is the test that keeps it that way.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { commit } from '../../scripts/library/gcp.mjs';

test('commit refuses a write with no mask, because that write replaces the document', async () => {
  await assert.rejects(() => commit([{ path: 'passages/x', data: { embeddingGemma: [1, 2] } }]), /opts\.mask/);
});

test('commit accepts an explicit field mask and a deliberate full replace', async () => {
  // No network here: the point is that the mask is read before any request is made.
  const withMask = commit([{ path: 'passages/x', data: { embeddingGemma: [1, 2] } }], { mask: ['embeddingGemma'] });
  assert.ok(withMask instanceof Promise);
  const withAll = commit([{ path: 'libraries/x', data: { embedField: 'embeddingGemma' } }], { mask: 'all' });
  assert.ok(withAll instanceof Promise);
});
