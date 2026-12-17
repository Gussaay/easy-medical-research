import test from 'node:test';
import assert from 'node:assert/strict';
import { ONE_GO_LIMIT, coverageOf, endsAt, notesPrompt, partPrompt, readLine, wholePrompt } from './editorreview.js';

// A thesis far longer than one request carries: 4,000 short sentences, about 116,000 characters.
const thesis = Array.from({ length: 4000 }, (_, i) => `Sentence ${i + 1} of the thesis.`).join(' ');

test('a whole read is stated in plain words, with the size and the number of parts', () => {
  const line = readLine(thesis, { parts: 14 });
  assert.match(line, /read the whole manuscript/);
  assert.match(line, /in 14 parts/);
  assert.ok(line.includes(`${coverageOf(thesis).chars.toLocaleString('en-US')} characters`));
  assert.equal(coverageOf(thesis, { parts: 14 }).whole, true);
});

test('a partial read says which part it read and that the verdict covers only that', () => {
  const line = readLine(thesis, { read: 30000 });
  assert.match(line, /only the first 30,000 of/);
  assert.match(line, /verdict covers that portion only/);
  assert.match(line, /ending at “Sentence \d+ of the thesis\./);
  assert.equal(coverageOf(thesis, { read: 30000 }).whole, false);
  assert.equal(coverageOf(thesis, { read: 30000 }).percent, 26);
  assert.equal(endsAt(thesis, 30000).startsWith('Sentence'), true);
});

test('the one-go review is told it has the complete manuscript and the end of it', () => {
  const prompt = wholePrompt(thesis);
  assert.match(prompt, /complete manuscript below/);
  assert.match(prompt, /Never call the text cut off/);
  assert.ok(prompt.includes('Sentence 4000 of the thesis.'));
  assert.ok(ONE_GO_LIMIT >= 30000);
});

test('a part of a long manuscript is never reported as a missing section', () => {
  const prompt = partPrompt('Chapter 2. Objectives and methodology.', 2, 14);
  assert.match(prompt, /part 2 of 14/);
  assert.match(prompt, /never say a section is missing/);
});

test('the report built from notes says every part was read', () => {
  const prompt = notesPrompt('Notes on chapter 1 … notes on chapter 8', coverageOf(thesis, { parts: 14 }));
  assert.match(prompt, /all 14 parts/);
  assert.match(prompt, /NOTES ON EVERY PART/);
  assert.match(prompt, /read in 14 parts/);
});
