import test from 'node:test';
import assert from 'node:assert/strict';
import { compress, orderNeeded, renumberDoc, renumberPasted, renumberText } from './renumber.js';
import { docText, newDoc } from './tracked.js';

test('compress writes runs of three or more as ranges', () => {
  assert.equal(compress([5, 1, 2, 3, 7]), '1-3, 5, 7');
  assert.equal(compress([2, 1]), '1, 2');
});

test('renumberText maps each group and keeps counts alone', () => {
  const map = new Map([[10, 1], [11, 2], [3, 3], [12, 4]]);
  assert.equal(renumberText('As shown [10, 11] and [3] (n = (12)) [12].', map), 'As shown [1, 2] and [3] (n = (12)) [4].');
  assert.equal(renumberText('Many [10-12].', new Map([[10, 1], [11, 2], [12, 3]])), 'Many [1-3].');
});

test('renumberPasted orders the list by first citation and puts the uncited last', () => {
  const body = 'Growth falters [3]. Weight is low [2, 3]. Feeding matters [4].';
  const list = '1. Alpha 2001.\n2. Beta 2002.\n3. Gamma 2003.\n4. Delta 2004.';
  const out = renumberPasted(body, list);
  assert.ok(out.ok);
  assert.equal(out.text, 'Growth falters [1]. Weight is low [1, 2]. Feeding matters [3].');
  assert.equal(out.list, '1. Gamma 2003.\n2. Beta 2002.\n3. Delta 2004.\n4. Alpha 2001.');
  const dropped = renumberPasted(body, list, { dropUncited: true });
  assert.equal(dropped.list.split('\n').length, 3);
});

test('renumberDoc changes the paper as tracked changes', () => {
  const doc = newDoc('Introduction\nGrowth falters [2].\nIt is common [1, 2].\nReferences\n1. Alpha 2001.\n2. Beta 2002.', { lines: true });
  const out = renumberDoc(doc);
  assert.ok(out.ok);
  assert.equal(out.paragraphs, 1); // [1, 2] reads the same after the swap
  assert.equal(docText(out.doc), 'Introduction\nGrowth falters [1].\nIt is common [1, 2].\nReferences\n1. Beta 2002.\n2. Alpha 2001.');
  assert.ok(out.doc.paras.some((p) => p.t !== undefined && p.why.includes('renumbered')));
});

const after = (text) => docText(renumberDoc(newDoc(text, { lines: true })).doc);

test('a number used twice, a number skipped and a second number inside an entry are all put right in one step', () => {
  assert.equal(after('Introduction\nText [3] and [1].\nReferences\n1. Alpha 2001.\n1. Beta 2002.\n3. [5. Gamma 2003.'), 'Introduction\nText [1] and [2].\nReferences\n1. Gamma 2003.\n2. Alpha 2001.\n3. Beta 2002.');
  assert.deepEqual(renumberDoc(newDoc('Introduction\nText [1].\nReferences\n1. Alpha 2001.\n1. Beta 2002.', { lines: true })).twins, [1]);
});

test('a citation with no entry never lands on another paper when the list is counted again', () => {
  // [2] has no entry; the three entries become 1, 2, 3, so the lost one moves past the end.
  assert.equal(after('Introduction\nOne [1]. Two [2]. Four [4]. Five [5].\nReferences\n1. Alpha 2001.\n4. Delta 2004.\n5. Echo 2005.'), 'Introduction\nOne [1]. Two [4]. Four [2]. Five [3].\nReferences\n1. Alpha 2001.\n2. Delta 2004.\n3. Echo 2005.');
});

test('a list already in order asks for nothing', () => {
  assert.equal(orderNeeded(newDoc('Introduction\nOne [1]. Two [2].\nReferences\n1. Alpha 2001.\n2. Beta 2002.', { lines: true })), false);
  assert.equal(orderNeeded(newDoc('Introduction\nOne [2]. Two [1].\nReferences\n1. Alpha 2001.\n2. Beta 2002.', { lines: true })), true);
  assert.equal(orderNeeded(newDoc('Introduction\nNo list here.', { lines: true })), null);
});
