import test from 'node:test';
import assert from 'node:assert/strict';
import { compressNumbers, findCitations, insertAt, restyleText } from './restyle.js';

// stand-in references for the tests, not real papers
const refs = [
  { id: 'a', title: 'Stand-in paper A', authors: [{ family: 'Ahmed', given: 'S' }, { family: 'Omar', given: 'K' }, { family: 'Ali', given: 'M' }], year: 2021, journal: 'Test Journal', volume: '1', issue: '1', pages: '1-2' },
  { id: 'b', title: 'Stand-in paper B', authors: [{ family: 'Babiker', given: 'H' }], year: 2019, journal: 'Test Journal', volume: '2', issue: '1', pages: '3-4' },
  { id: 'c', title: 'Stand-in paper C', authors: [{ family: 'Musa', given: 'A' }, { family: 'Nur', given: 'E' }], year: 2023, journal: 'Test Journal', volume: '3', issue: '1', pages: '5-6' },
];

test('numbers are compressed into ranges', () => {
  assert.equal(compressNumbers([3, 1, 2, 5]), '1–3,5');
  assert.equal(compressNumbers([2, 4]), '2,4');
});

test('author-year text becomes numbered, in order of first citation', () => {
  const text = 'Zinc helps (Musa & Nur, 2023). ORS too (Babiker, 2019; Ahmed et al., 2021). Again (Musa and Nur 2023).';
  const r = restyleText(text, refs, 'vancouver');
  assert.equal(r.text, 'Zinc helps (1). ORS too (2,3). Again (1).');
  assert.deepEqual(r.references.map((x) => x.paper.id), ['c', 'b', 'a']);
  assert.ok(r.references[0].line.startsWith('1. Musa A, Nur E.'));
  assert.equal(r.unmatched.length, 0);
});

test('numbered text becomes author-year, list sorted by surname', () => {
  const r = restyleText('First [2]. Then [1, 3].', refs, 'apa');
  assert.equal(r.text, 'First (Babiker, 2019). Then (Ahmed et al., 2021; Musa & Nur, 2023).');
  assert.deepEqual(r.references.map((x) => x.paper.id), ['a', 'b', 'c']);
});

test('a marker it cannot tie is left as written and listed', () => {
  const r = restyleText('Known (Babiker, 2019). Unknown (Smith, 2010). Out of range [9]. Year only (in 2020 data).', refs, 'vancouver');
  assert.equal(r.text, 'Known (1). Unknown (Smith, 2010). Out of range [9]. Year only (in 2020 data).');
  assert.deepEqual(r.unmatched, ['(Smith, 2010)', '[9]']);
  assert.deepEqual(r.uncited.map((p) => p.id), ['a', 'c']);
});

test('two references with the same surname and year are not guessed', () => {
  const twins = [...refs, { id: 'd', authors: [{ family: 'Babiker', given: 'Z' }], year: 2019, title: 'Stand-in D' }];
  const found = findCitations('See (Babiker, 2019).', twins);
  assert.equal(found[0].targets, null);
});

test('insert at the cursor adds one space when needed', () => {
  assert.deepEqual(insertAt('Zinc helps.', 10, '(1)'), { text: 'Zinc helps (1).', cursor: 14 });
  assert.deepEqual(insertAt('Zinc helps ', 11, '(1)'), { text: 'Zinc helps (1)', cursor: 14 });
});

test('a short text with round-bracket numbers, as Insert at cursor writes them, restyles', () => {
  const r = restyleText('Zinc helps (2). Earlier work agreed (1,2).', refs, 'apa');
  assert.equal(r.changed, 2);
  assert.ok(!/\(\d/.test(r.text));
});

test('round-bracket numbers beside author-year citations are left alone', () => {
  const r = restyleText('Step (1) was done as before (Smith, 2019).', refs, 'vancouver');
  assert.ok(r.text.startsWith('Step (1)'));
});
