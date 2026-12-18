import test from 'node:test';
import assert from 'node:assert/strict';
import { allowedFrom, checkNumbers, enforcedCall, numbersIn, offendingNumbers } from './numberGuard.js';
import { extractStudyNumbers, sentencesWithOffsets, studyNumberList } from './studyNumbers.js';
import { MIN_WORDS, repeatedPhrases, shouldRephrase } from './rephraseGate.js';

const ABSTRACT = 'We enrolled 210 infants aged 3 to 6 months. The mean age was 4.8 months and the study ran for 12 weeks. Improvement was 45.2% (95% CI 1.2 to 3.4) with p < 0.05.';

test('the study numbers are read by rules, each with its sentence and its offset', () => {
  const found = extractStudyNumbers(ABSTRACT);
  const kinds = found.map((f) => f.kind);
  assert.ok(kinds.includes('sampleSize'));
  assert.ok(kinds.includes('age'));
  assert.ok(kinds.includes('duration'));
  assert.ok(kinds.includes('proportion'));
  assert.ok(kinds.includes('ci'));
  assert.ok(kinds.includes('pValue'));
  const n = found.find((f) => f.kind === 'sampleSize');
  assert.equal(n.raw, '210 infants');
  assert.equal(n.value, 210);
  assert.match(n.sentence, /^We enrolled 210 infants/);
  // the offset points at the number itself, and the sentence offset at its sentence
  assert.equal(ABSTRACT.slice(n.offset).startsWith('210'), true);
  assert.equal(ABSTRACT.slice(n.sentenceOffset).startsWith('We enrolled'), true);
  // no number is read twice, and a range is not re-read as a duration
  assert.equal(found.filter((f) => f.raw === '6 months').length, 0);
  assert.deepEqual(studyNumberList('n = 30').map((x) => x.split(':')[0]), ['sampleSize']);
});

test('sentences carry the offsets the screen needs to highlight a number', () => {
  const sentences = sentencesWithOffsets(ABSTRACT);
  assert.ok(sentences.length >= 3);
  assert.equal(ABSTRACT.slice(sentences[0].offset, sentences[0].offset + 6), 'We enr');
  for (const s of sentences) assert.ok(s.end > s.offset);
});

test('a number that is not in the study is caught, and the whole answer is rejected', () => {
  const allowed = allowedFrom(ABSTRACT, extractStudyNumbers(ABSTRACT));
  assert.equal(checkNumbers('We enrolled 210 infants and improvement was 45.2%.', allowed).ok, true);
  const bad = checkNumbers('We enrolled 260 infants and improvement was 45.2%.', allowed);
  assert.equal(bad.ok, false, 'a changed number must not pass');
  assert.deepEqual(bad.offending, ['260']);
  const invented = checkNumbers('We enrolled 210 infants, a rise of 12.5%.', allowed);
  assert.equal(invented.ok, false, 'an invented number must not pass');
  // written differently, same value: 1,200 and 1200 are one number
  assert.equal(checkNumbers('There were 1,200 visits.', new Set(['1200'])).ok, true);
  assert.deepEqual(offendingNumbers('x 3 y', new Set(['3'])), []);
  assert.equal(numbersIn('a 1,200 b 45.2% c').has('1200'), true);
});

test('the rejection path retries, and refuses rather than showing a changed number', async () => {
  const allowed = allowedFrom(ABSTRACT, extractStudyNumbers(ABSTRACT));
  const seen = [];
  const good = await enforcedCall({
    allowed,
    call: async (attempt, why) => { seen.push({ attempt, why }); return attempt === 0 ? 'We enrolled 260 infants.' : 'We enrolled 210 infants.'; },
  });
  assert.equal(good.text, 'We enrolled 210 infants.');
  assert.equal(good.attempts, 2);
  assert.match(seen[1].why, /260/, 'the retry names the numbers that were wrong');

  await assert.rejects(
    () => enforcedCall({ allowed, call: async () => 'We enrolled 260 infants and 310 more.' }),
    (e) => e.code === 'numbers-not-in-source' && e.offending.includes('260') && e.offending.includes('310'),
    'after the last attempt it throws, so a changed number is never shown',
  );
});

test('a passage with nothing repeated is left as it is, with the reason', () => {
  const unique = 'Counting is arithmetic and the same text was counted once by one counter.';
  const gate = shouldRephrase(unique);
  assert.equal(gate.call, false);
  assert.equal(gate.why, 'no-repetition');
  assert.match(gate.reason, /left exactly as you wrote it/);
  assert.equal(shouldRephrase('too short').call, false);
});

test('a passage with a repeated phrase is the one that goes to a model', () => {
  const repeated = 'The number did not move between runs. The number did not move again in the second run.';
  const gate = shouldRephrase(repeated);
  assert.equal(gate.call, true);
  assert.ok(gate.repeated.length >= 1);
  assert.ok(gate.repeated[0].split(' ').length >= MIN_WORDS);
  assert.deepEqual(repeatedPhrases(''), []);
});
