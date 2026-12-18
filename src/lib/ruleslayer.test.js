import test from 'node:test';
import assert from 'node:assert/strict';
import { settle, settleCounts, settleQuote, settleReference, settleSections } from './rulesLayer.js';
import { paperCounts } from './wordcount.js';

const PAPER = `Word count drift in a test manuscript

Abstract
Background: counting must not go through a model.
Methods: we counted the same text three times.
Results: the number did not move.
Conclusions: rules settle it.

Introduction
Counting is arithmetic.

Methods
We counted the same text three times, in three runs.

Results
The number did not move between runs.

Discussion
A model restating a count is how three numbers appeared.

References
1. Smith J. Counting words. J Test Methods. 2026;12(3):45-50.
2. Doe A, et al. Rules first. J Test Methods. 2025;11(1):1-9.
`;

test('the same document yields the same counts every time, byte-identical, with no provider call', () => {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = (...args) => { calls.push(args); throw new Error('the rules layer must not call a provider'); };
  try {
    const runs = [settleCounts(PAPER), settleCounts(PAPER), settleCounts(PAPER)];
    assert.deepEqual(runs[0].value, runs[1].value);
    assert.deepEqual(runs[1].value, runs[2].value);
    assert.equal(JSON.stringify(runs[0].value), JSON.stringify(runs[2].value), 'byte-identical');
    assert.equal(calls.length, 0, 'nothing was fetched');
    assert.equal(runs[0].answeredBy, 'rules');
    // and it is the one counter's answer, not a second implementation
    assert.deepEqual(runs[0].value, paperCounts(PAPER));
    assert.ok(runs[0].value.whole > 0);
  } finally {
    globalThis.fetch = original;
  }
});

test('the counts carry their definitions, so two numbers cannot pretend to be one', () => {
  const { value } = settleCounts(PAPER);
  assert.ok(value.whole >= value.withoutReferences, 'whole includes the reference list');
  assert.equal(value.whole, value.withoutReferences + value.references, 'whole = text + references');
  assert.ok(value.mainText <= value.withoutReferences);
});

test('sections are found from the manuscript itself', () => {
  const out = settleSections(PAPER);
  assert.equal(out.settled, true);
  assert.deepEqual(out.value, ['abstract', 'introduction', 'methods', 'results', 'discussion', 'references']);
  assert.equal(settleSections('just a paragraph with no headings').settled, false, 'no headings: a reader is needed');
});

test('a reference is tidied, and one without a year is handed on', () => {
  const ok = settleReference('  Smith J.  Counting   words .  ');
  assert.equal(ok.settled, false, 'no year: not settled');
  const withYear = settleReference('Smith J, et al. Counting words. J Test. 2026');
  assert.equal(withYear.settled, true);
  assert.equal(withYear.value.year, '2026');
  assert.match(withYear.value.text, /^Smith J, et al\. Counting words\. J Test\. 2026\.$/);
  assert.equal(settleReference('   ').settled, false);
});

test('a quotation that is in the source is settled by matching, not by a model', () => {
  const src = 'The number did not move between runs, and the same text was counted three times.';
  assert.equal(settleQuote('the number did not move between runs', src).value.exists, true);
  assert.equal(settleQuote('The number did not move…was counted three times', src).value.exists, true, 'an ellipsis is two parts, both must be there');
  assert.equal(settleQuote('the number moved a lot', src).value.exists, false);
  assert.equal(settleQuote('', src).settled, false);
  assert.equal(settleQuote('anything', '').settled, false);
});

test('the dispatcher hands back what rules could not settle, with the reason', () => {
  assert.equal(settle('counts', PAPER).settled, true);
  const unknown = settle('translate', 'text');
  assert.equal(unknown.settled, false);
  assert.match(unknown.why, /no rule/);
});
