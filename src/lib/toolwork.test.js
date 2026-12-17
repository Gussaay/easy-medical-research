import test from 'node:test';
import assert from 'node:assert/strict';
import { fingerprint, withWork, workFor } from './toolwork.js';

test('a result is kept once per tool, newest first, and short or empty text is not kept', () => {
  let list = withWork([], { tool: '/studio', title: 'Writing studio', text: 'A clear abstract of about thirty words for the study.' }, 1);
  assert.equal(list.length, 1);
  list = withWork(list, { tool: '/studio', text: 'A clear abstract of about  thirty words for the study.' }, 2);
  assert.equal(list.length, 1, 'the same text (spacing aside) is not saved twice');
  assert.equal(list[0].updatedAt, 2);
  list = withWork(list, { tool: '/studio', text: 'Another result that is different from the first one.' }, 3);
  assert.equal(list.length, 2);
  list = withWork(list, { tool: '/verify', text: 'A clear abstract of about thirty words for the study.' }, 4);
  assert.equal(list.length, 3, 'the same text in another tool is its own result');
  assert.equal(withWork(list, { tool: '/studio', text: 'short' }).length, 3);
  assert.deepEqual(workFor(list, '/studio').map((x) => x.updatedAt), [3, 2]);
  assert.notEqual(fingerprint('a b'), fingerprint('a c'));
});

test('a result keeps the project it was made for', () => {
  const list = withWork([], { tool: '/studio', text: 'A result made for the thesis project, long enough.', projectId: 'p1' }, 1);
  assert.equal(list[0].projectId, 'p1');
  assert.equal(workFor(list, '/studio', 'p2').length, 0);
  assert.equal(workFor(list, '/studio', 'p1').length, 1);
});
