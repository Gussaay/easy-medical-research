import test from 'node:test';
import assert from 'node:assert/strict';
import { lastFew, perDoc } from './lastfew.js';
import { splitSections } from './manuscript.js';
import { outline } from './outline.js';
import { docText, editPara, newDoc } from './tracked.js';

test('the same question is worked out once, and only the last few answers are kept', () => {
  let n = 0;
  const f = lastFew((a, b) => { n += 1; return a + b; }, 2);
  f(1, 2); f(1, 2); assert.equal(n, 1);
  f(3, 4); f(1, 2); assert.equal(n, 2);
  f(5, 6); f(3, 4); assert.equal(n, 4);
});

test('a caller that changes what it was given does not change what the next one gets', () => {
  const text = 'Methods\nWe asked parents.\nResults\nMany came.';
  splitSections(text).methods = 'spoiled';
  assert.equal(splitSections(text).methods, 'We asked parents.');
});

test('a changed document is read anew', () => {
  const doc = newDoc('Methods\nWe asked parents.');
  outline(doc);
  const p = doc.paras.find((x) => /asked/.test(x.o));
  const next = editPara(doc, p.id, 'We asked teachers.', {});
  assert.match(docText(next), /teachers/);
  assert.match(docText(doc), /parents/);
  let n = 0;
  const f = perDoc(() => { n += 1; return n; });
  f(doc); f(doc); f(next);
  assert.equal(n, 2);
});
