import test from 'node:test';
import assert from 'node:assert/strict';
import { cellValue, comparisons, directionAgainstTables, headedTables } from './direction.js';

const SEX = [
  'Table 3: Stunting by sex',
  '| Sex | Stunted n (%) | Not stunted n (%) | P value |',
  '| --- | --- | --- | --- |',
  '| Male | 30 (25.0) | 90 (75.0) | 0.02 |',
  '| Female | 48 (40.0) | 72 (60.0) | |',
].join('\n');

test('a cell gives its percentage, or its first number', () => {
  assert.equal(cellValue('30 (25.0)'), 25);
  assert.equal(cellValue('30 (25%)'), 25);
  assert.equal(cellValue('12.4 ± 3.1'), 12.4);
  assert.equal(cellValue(''), null);
});

test('the heading row is kept with each table', () => {
  const t = headedTables(SEX);
  assert.equal(t.length, 1);
  assert.equal(t[0].name, 'Table 3');
  assert.deepEqual(t[0].head.slice(0, 2), ['Sex', 'Stunted n (%)']);
  assert.equal(t[0].rows.length, 2);
});

test('the comparisons in a sentence, English and Arabic', () => {
  const c = comparisons('Stunting was higher among boys than girls.');
  assert.equal(c.length, 1);
  assert.equal(c[0].up, true);
  assert.equal(c[0].a, 'boys');
  assert.equal(c[0].b, 'girls');
  const d = comparisons('Mothers with no schooling had lower scores than those with secondary school.');
  assert.equal(d[0].up, false);
  const ar = comparisons('كان التقزم أعلى بين الذكور مقارنة بالإناث.');
  assert.equal(ar.length, 1);
  assert.equal(ar[0].up, true);
});

test('says higher in boys, the table shows it higher in girls: caught', () => {
  const r = directionAgainstTables('Stunting was higher among boys than girls (p = 0.02).', SEX);
  assert.equal(r.checked, 1);
  assert.equal(r.differ.length, 1);
  assert.equal(r.differ[0].aValue, 25);
  assert.equal(r.differ[0].bValue, 40);
  assert.equal(r.differ[0].table, 'Table 3');
});

test('the same sentence, the right way round: passes', () => {
  const r = directionAgainstTables('Stunting was more common in girls than in boys.', SEX);
  assert.equal(r.checked, 1);
  assert.equal(r.differ.length, 0);
});

test('the same check in Arabic', () => {
  const r = directionAgainstTables('كان التقزم أعلى بين الذكور مقارنة بالإناث.', SEX);
  assert.equal(r.differ.length, 1);
});

test('groups in the columns, outcome in the rows', () => {
  const t = [
    '| Outcome | Urban (%) | Rural (%) |',
    '| --- | --- | --- |',
    '| Exclusive breastfeeding | 42 | 61 |',
    '| Early initiation | 55 | 50 |',
  ].join('\n');
  const r = directionAgainstTables('Exclusive breastfeeding was higher in urban than in rural mothers.', t);
  assert.equal(r.differ.length, 1);
  assert.equal(r.differ[0].where, 'Exclusive breastfeeding');
  const ok = directionAgainstTables('Early initiation was higher in urban than rural mothers.', t);
  assert.equal(ok.differ.length, 0);
});

test('age bands: the right band is found for each side', () => {
  const t = [
    '| Age group | Wasted n (%) |',
    '| --- | --- |',
    '| <12 months | 10 (8.0) |',
    '| 12–23 months | 30 (21.0) |',
  ].join('\n');
  const r = directionAgainstTables('Wasting was lower in children aged 12–23 months than in those under 12 months.', t);
  assert.equal(r.differ.length, 1);
});

test('the sentence contradicts its own two figures', () => {
  const r = directionAgainstTables('Anaemia was higher in rural (22%) than urban (35%) children.', '');
  assert.equal(r.differ.length, 1);
  assert.equal(r.differ[0].from, 'sentence');
});

test('a comparison the tables cannot answer is never called wrong', () => {
  const r = directionAgainstTables('Our prevalence was higher than that reported in Ethiopia. Stunting was higher in Darfur than Khartoum.', SEX);
  assert.equal(r.differ.length, 0);
});

test('the review lists it, quoting the sentence and the table', async () => {
  const { methodChecks } = await import('./methodcheck.js');
  const results = `Stunting was higher among boys than girls (p = 0.02).\n${SEX}`;
  const gap = methodChecks(results, { sections: { results }, kind: 'draft' }).find((g) => g.id === 'results-direction');
  assert.ok(gap);
  assert.match(gap.en, /puts "boys" higher than "girls", but Table 3, column "Stunted n \(%\)", gives Male 25 and Female 40/);
  assert.equal(gap.severity, 'high');
});

test('groups named by a cut-off ("more than 2.5 kg") are told apart and checked', () => {
  const t = [
    'Table 1',
    '| birth weight | no sepsis n (%) | sepsis n (%) |',
    '| --- | --- | --- |',
    '| less than 2.5 kg | 10 (40%) | 15 (60%) |',
    '| more than 2.5 kg | 30 (75%) | 10 (25%) |',
  ].join('\n');
  const wrong = directionAgainstTables('Sepsis was more common in the more than 2.5 kg group than in the less than 2.5 kg group.', t);
  assert.equal(wrong.checked, 1);
  assert.equal(wrong.differ.length, 1);
  const right = directionAgainstTables('Sepsis was less common in the more than 2.5 kg group than in the less than 2.5 kg group.', t);
  assert.equal(right.checked, 1);
  assert.equal(right.differ.length, 0);
});

test('when the same groups are in several tables, the table the sentence names answers', () => {
  const tab = (n, v, a, b) => [`Table ${n}`, `| ${v} | no sepsis n (%) | sepsis n (%) |`, '| --- | --- | --- |', `| less than 2.5 kg | ${a} |`, `| more than 2.5 kg | ${b} |`, ''].join('\n');
  const t = tab(1, 'birth weight', '10 (40%) | 15 (60%)', '30 (75%) | 10 (25%)') + tab(2, 'weight at discharge', '30 (75%) | 10 (25%)', '10 (40%) | 15 (60%)');
  const r = directionAgainstTables('For weight at discharge, sepsis was less common in the more than 2.5 kg group than in the less than 2.5 kg group.', t);
  assert.equal(r.checked, 1);
  assert.equal(r.differ.length, 1);
});
