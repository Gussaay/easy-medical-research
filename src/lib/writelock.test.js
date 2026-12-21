import test from 'node:test';
import assert from 'node:assert/strict';
import { missingFields, fieldNamesOf, verifyKept, guardLine } from '../../scripts/library/v2/writelock.mjs';

test('a write that keeps every field reports nothing missing', () => {
  const before = ['pid', 'text', 'paperId', 'section', 'embedding'];
  const after = ['pid', 'text', 'paperId', 'section', 'embedding', 'embedModel'];
  assert.deepEqual(missingFields(before, after), []);
});

test('the 21 Dec failure is named: a vector-only shell loses the text', () => {
  const before = ['pid', 'text', 'paperId', 'section', 'servable'];
  const after = ['embedModel', 'embedDims', 'embeddedGemma', 'embeddedGemmaAt', 'embeddingGemma'];
  assert.deepEqual(missingFields(before, after), ['paperId', 'pid', 'section', 'servable', 'text']);
});

test('field names come out sorted, so a comparison is stable', () => {
  assert.deepEqual(fieldNamesOf({ fields: { text: {}, pid: {}, a: {} } }), ['a', 'pid', 'text']);
  assert.deepEqual(fieldNamesOf({}), []);
});

test('verifyKept reads the document back and fails on a lost field', async () => {
  const call = async () => ({ ok: true, status: 200, j: { fields: { embedModel: {}, embeddingGemma: {} } } });
  const r = await verifyKept('passages-v2/p1', ['text', 'pid'], call);
  assert.equal(r.ok, false);
  assert.deepEqual(r.missing, ['pid', 'text']);
  assert.match(guardLine(r), /WRITE CHECK FAILED/);
});

test('verifyKept passes when the write only added fields', async () => {
  const call = async () => ({ ok: true, status: 200, j: { fields: { text: {}, pid: {}, embedModel: {} } } });
  const r = await verifyKept('passages-v2/p1', ['text', 'pid'], call);
  assert.equal(r.ok, true);
  assert.deepEqual(r.missing, []);
  assert.match(guardLine(r), /write check: .* still has 3 fields/);
});

test('a read that fails is a failed check, not a pass', async () => {
  const call = async () => ({ ok: false, status: 403, j: {}, msg: 'PERMISSION_DENIED' });
  const r = await verifyKept('passages-v2/p1', ['text'], call);
  assert.equal(r.ok, false);
  assert.match(r.why, /403/);
});
