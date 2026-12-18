// One counter for the app. Every module that counts asks wordcount.js, so the
// same text cannot give two numbers, and a number that differs differs because
// the scope differs - which is a definition, not a disagreement.
import test from 'node:test';
import assert from 'node:assert/strict';
import { countWords, paperCounts } from './wordcount.js';
import { countWords as viaFixes } from './fixes.js';
import { wordCount as viaFixScope } from './fixscope.js';
import { paperFacts } from './journalProfiles.js';

const TEXT = 'The quick brown fox\njumps over\tthe lazy dog.  ';
const ARABIC = 'هذا نص عربي قصير لاختبار العدّ.';

test('every module counts a string the same way', () => {
  assert.equal(viaFixes(TEXT), countWords(TEXT));
  assert.equal(viaFixScope(TEXT), countWords(TEXT));
  assert.equal(countWords(TEXT), 9);
  assert.equal(viaFixes(ARABIC), countWords(ARABIC));
});

test('whitespace is not words', () => {
  assert.equal(countWords('   \n\t '), 0);
  assert.equal(countWords(''), 0);
  assert.equal(viaFixScope('   '), 0);
});

test('the same document counted in two places is the same number', () => {
  const doc = 'Abstract\n\nBackground text here.\n\nMethods\n\nWe did the thing.\n\nReferences\n\nAhmed K. 2021.';
  const a = paperCounts(doc);
  const facts = paperFacts(doc);
  assert.equal(facts.mainWords, a.mainText, 'the profile panel counts what the counter counts');
  // The main text here excludes the abstract, and the counter says so in its
  // definition; the identity is the test, so a definition cannot drift silently.
  assert.equal(a.mainText, a.withoutReferences - a.abstract, 'main text = before the references, minus the abstract');
  assert.match(a.definitions.mainText, /abstract/i, 'the definition states that the abstract is not in it');
});

test('the definition travels with the number', () => {
  const p = paperCounts('Body words here.\n\nReferences\n\nAhmed K. 2021.');
  assert.ok(p.definitions && typeof p.definitions === 'object', 'each number carries its definition');
});
