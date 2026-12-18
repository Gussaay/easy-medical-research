import test from 'node:test';
import assert from 'node:assert/strict';
import { extractRequirements, requirementSplit, guidelinePrompt, guidelineMerge, guidelineLine } from './guidelinepass.js';

const GUIDELINES = `Author guidelines
- Abstract: structured, 250 words maximum, with background, methods, results and conclusions.
- Ethics: state the approving committee and the reference number.
- Funding: declare all sources of funding.
- Data availability: state where the data can be obtained.
* References: Vancouver style, numbered in order of appearance.`;

const MANUSCRIPT = `Abstract
Background: malnutrition is common. Methods: we measured 210 infants. Results: weight rose. Conclusions: feeding matters.

Ethics
The study was approved by the ethics committee of the University of Khartoum.

Funding
None.`;

test('requirement lines are read from the guidelines by rule', () => {
  const reqs = extractRequirements(GUIDELINES);
  assert.ok(reqs.length >= 4, `found ${reqs.length} requirements`);
  assert.ok(reqs.some((r) => /Abstract/.test(r.text)));
  assert.ok(reqs.every((r) => r.n && r.text.length > 10));
});

test('presence is decided by rule, and absence is not a pass', () => {
  const split = requirementSplit(extractRequirements(GUIDELINES), MANUSCRIPT);
  const ethics = split.find((r) => /Ethics/.test(r.text));
  const data = split.find((r) => /Data availability/.test(r.text));
  assert.equal(ethics.found, true);
  assert.equal(data.found, false);
  assert.equal(data.verdict, 'missing');
});

test('the model can say a requirement is mentioned but not met', () => {
  const split = requirementSplit(extractRequirements(GUIDELINES), MANUSCRIPT);
  const ethics = split.find((r) => /Ethics/.test(r.text));
  const merged = guidelineMerge(split, `${ethics.n}. partial — "approved by the ethics committee" — missing: the reference number`, 'gemini-2.5-pro');
  const line = merged.find((r) => r.n === ethics.n);
  assert.equal(line.verdict, 'partial');
  assert.equal(line.model, 'gemini-2.5-pro');
  const text = guidelineLine(line);
  assert.ok(text.startsWith('~'));
  assert.match(text, /does not meet the requirement/);
});

test('the prompt puts every requirement to the model once', () => {
  const split = requirementSplit(extractRequirements(GUIDELINES), MANUSCRIPT);
  const prompt = guidelinePrompt(split, split);
  for (const r of split) assert.ok(prompt.includes(r.text), `requirement ${r.n} is in the prompt`);
  assert.match(prompt, /adequate — "the words in the manuscript"/);
});
