import test from 'node:test';
import assert from 'node:assert/strict';
import { plainText } from './plainText.js';

test('removes italic tags from a species name', () => {
  assert.equal(plainText('<i>Mycoplasma pneumoniae</i> pneumonia in children'), 'Mycoplasma pneumoniae pneumonia in children');
});

test('removes tags that arrive already escaped', () => {
  assert.equal(plainText('A Bacillus clausii Preparation (Enterogermina&lt;sup&gt;®&lt;/sup&gt;)'), 'A Bacillus clausii Preparation (Enterogermina®)');
  assert.equal(plainText('&amp;lt;i&amp;gt;Shigella&amp;lt;/i&amp;gt; in Sudan'), 'Shigella in Sudan');
});

test('keeps ordinary text and real symbols', () => {
  assert.equal(plainText('Zinc &amp; ORS: n &gt; 100 children'), 'Zinc & ORS: n > 100 children');
  assert.equal(plainText('Children <5 years'), 'Children <5 years');
  assert.equal(plainText(null), '');
});
