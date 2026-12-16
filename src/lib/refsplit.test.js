import test from 'node:test';
import assert from 'node:assert/strict';
import { extractFields, parseReferenceList } from './verifier.js';

// A numbered list whose references wrap onto lines that begin with a capital and hold a year,
// the shape that read 16 references as 19 (Dr Qusay's retest, 2026-12-16).
const NUMBERED = `References
1. Ahmed A, Musa B, Osman C. Trends in under-five pneumonia admissions in Sudan,
2014-2022: a retrospective review. Sudan J Paediatr. 2024;24(1):33-41.
2. Smith J, Brown K. Zinc for acute diarrhoea in children. Lancet Glob Health.
2019;7(4):e512-e520. doi:10.1016/S2214-109X(19)30061-4
3. World Health Organization. Pocket book of hospital care for children. 2nd ed.
Geneva: WHO; 2013.`;

test('in a numbered list, a wrapped line stays with its reference', () => {
  const refs = parseReferenceList(NUMBERED);
  assert.equal(refs.length, 3);
  assert.deepEqual(refs.map((r) => r.number), [1, 2, 3]);
});

test('the year comes from where the citation puts it, not from a range in the title', () => {
  const [first] = parseReferenceList(NUMBERED);
  assert.equal(first.year, 2024);
  assert.equal(first.pages, '33-41');
  assert.equal(extractFields('Ali M. Malnutrition in 2014-2022 in Darfur. J Trop Pediatr. 2021 Mar;67(2):fmab012.').year, 2021);
  assert.equal(extractFields('Ali, M. (2018). Growth of infants. Pediatrics, 141(2), 100–108.').year, 2018);
});

test('pages are never read from the DOI', () => {
  const refs = parseReferenceList(NUMBERED);
  assert.equal(refs[1].pages, 'e512-e520');
  assert.equal(refs[1].doi, '10.1016/s2214-109x(19)30061-4');
  assert.equal(extractFields('Khan R. Oxygen for pneumonia. BMJ Glob Health. 2020. doi:10.1136/bmjgh-2019-002104').pages, '');
  assert.equal(extractFields('Khan R. Oxygen. BMJ. 2020. https://doi.org/10.1136/bmj.m1234-5678').pages, '');
});

test('an unnumbered list starts a new reference only after one has ended and a line opens with authors', () => {
  const list = `Ali M, Hassan S. Feeding practices of infants under six months in Khartoum
State. Sudan Med J. 2020;56(2):88-95.
Brown K, Lee T, Grant P, Osman A,
Jones D, et al. Amoxicillin dose in chest-indrawing pneumonia. N Engl J Med. 2021;384:1234-45.
Nur F. A third paper about growth. Arch Dis Child. 2018;103(5):410-6. doi:10.1136/archdischild-2017-313000`;
  const refs = parseReferenceList(list);
  assert.equal(refs.length, 3);
  assert.match(refs[1].raw, /^Brown K.*Jones D, et al\. Amoxicillin/);
  assert.equal(refs[1].year, 2021);
  assert.equal(refs[1].pages, '1234-45');
});
