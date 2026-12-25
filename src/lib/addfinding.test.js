import test from 'node:test';
import assert from 'node:assert/strict';
import { addAll, addAllThrough, addOne, newBlanks, readyToAdd, wordsOf, writeOut } from './addfinding.js';
import { blanksOf, fillBlanks, quickFix } from './quickfix.js';
import { closestPassage } from './closest.js';
import { applyFix, docText, mergeWords, newDoc } from './tracked.js';
import { sureTerm } from './fixengine.js';

const TEXT = 'Introduction\nMalaria are common in the district. Nets are used by most families.\nMethods\nA cross-sectional study was done in one clinic. We asked 120 mothers.\nDiscussion\nThe coverage was good.';
const doc = () => newDoc(TEXT, { lines: true });
const rule = (find, text, more = {}) => ({ id: `r:${find}`, kind: 'rule', en: 'Usage', quote: find, fix: { kind: 'replace', find, text, why: 'Usage' }, ...more });
const review = (find, replace, item = {}) => ({ id: `review:${find}`, kind: 'review', en: 'Language', quote: find, after: replace, unitIds: [], item: { kind: 'replace', find, replace, ...item } });

test('"Add all" takes every suggestion with its own words and leaves what only the author can know', () => {
  assert.equal(readyToAdd(rule('Malaria are', 'Malaria is')), true);
  assert.equal(readyToAdd(review('Malaria are', 'Malaria is')), true);
  assert.equal(readyToAdd({ ...rule('a', 'b'), left: true }), false);
  assert.equal(readyToAdd({ kind: 'gap', fix: { kind: 'append', section: 'methods', text: 'Approved by [committee].' } }), false);
  assert.equal(readyToAdd({ kind: 'gap', options: [{ label: 'x', fix: {} }] }), false);
  assert.equal(readyToAdd({ kind: 'gap', quote: 'A sentence.' }), false);
  for (const item of [{ flag: 'numbers' }, { flag: 'name' }, { ifTrue: ['x'] }, { renumbers: 'Table 2' }]) assert.equal(readyToAdd(review('a', 'b', item)), false, JSON.stringify(item));
  assert.equal(readyToAdd({ ...review('a', 'b'), care: true }), false);
});

test('all of them go in together, and one that no longer fits is counted, never thrown', () => {
  const out = addAll(doc(), [
    rule('Malaria are common', 'Malaria is common'), review('Nets are used by most families.', 'Most families use nets.'),
    { id: 'g', kind: 'gap', en: 'Direction', fix: { kind: 'append', section: 'discussion', text: 'This study was done at one site.' } },
    rule('words that are nowhere in it at all', 'x'),
  ]);
  const text = docText(out.doc);
  assert.match(text, /Malaria is common in the district\. Most families use nets\./);
  assert.match(text, /The coverage was good\.\s+This study was done at one site\./);
  assert.equal(out.done.length, 3);
  assert.deepEqual(out.failed.map((f) => f.id), ['r:words that are nowhere in it at all']);
});

test('the author\'s own edited words go in instead, also where the suggestion had none', () => {
  assert.match(docText(addOne(doc(), rule('Malaria are common', 'Malaria is common'), { words: 'Malaria is frequent' }).doc), /Malaria is frequent in the district/);
  assert.match(docText(addOne(doc(), { id: 'q', kind: 'gap', en: 'Sample', quote: 'We asked 120 mothers.' }, { words: 'We asked 118 mothers.' }).doc), /We asked 118 mothers\./);
});

test('an abbreviation is written out where it first stands, once', () => {
  const f = { quote: 'The FTT group had FTT for long.', blank: { abbr: 'FTT', ids: [] } };
  assert.equal(writeOut(f, ' failure  to thrive ').text, 'The failure to thrive (FTT) group had FTT for long.');
});

test('blanks are found, filled, and counted only when the sentence did not have them already', () => {
  const t = 'Approved by [name of committee], number [number]. See [3].';
  assert.deepEqual(blanksOf(t), ['name of committee', 'number']);
  assert.equal(fillBlanks(t, { number: '12' }), 'Approved by [name of committee], number 12. See [3].');
  assert.deepEqual(newBlanks('A [sic] b [new]', 'A [sic]'), ['new']);
  assert.equal(wordsOf({ kind: 'gap', quote: 'x' }), null);
});

test('each gap in the methods brings its own words, and never a guessed fact', () => {
  assert.equal(quickFix({ id: 'method-single-site', en: '' }).fix.kind, 'append');
  assert.ok(blanksOf(quickFix({ id: 'method-p', en: '' }).fix.text).length > 0);
  const q = quickFix({ id: 'conflicts', en: '' });
  assert.ok(q.options?.length || blanksOf(q.fix.text).length, 'a claim about the study is the author\'s to pick');
});

test('a suggestion fits a sentence that was changed a little, and refuses one that was rewritten', () => {
  const p = 'Nets were used by most of the families in this area. Something else.';
  assert.equal(closestPassage(p, 'Nets were used by most of families in this area.', 0.75), 'Nets were used by most of the families in this area.');
  assert.ok(!closestPassage('A wholly different matter is told here now.', 'Nets were used by most of families in this area.', 0.75));
  const d = newDoc('Nets were used by most of the families in this area.', { lines: true });
  assert.equal(docText(applyFix(d, { kind: 'replace', find: 'Nets were used by most of families in this area.', text: 'Most families in this area used nets.' }).doc), 'Most families in this area used nets.');
});

test('two changes to one paragraph both stay, unless they touch the same words', () => {
  assert.equal(mergeWords('a b c d', 'a X c d', 'a b c Y'), 'a X c Y');
  assert.equal(mergeWords('a b c d', 'a X c d', 'a Y c d'), null);
});

test('an abbreviation is only written out from words standing right beside it', () => {
  assert.equal(sureTerm('The frequency of failure to thrive was high. FTT was common in FTT clinics.', 'FTT') || null, null);
  assert.equal(sureTerm('Cases of failure to thrive (FTT) were counted.', 'FTT'), 'failure to thrive');
});

test('"Add all" goes to the end: what shows once others are in goes in too, and it always stops', () => {
  let asked = 0;
  const out = addAllThrough(doc(), [rule('Malaria are common', 'Malaria is common')], () => { asked += 1; return asked === 1 ? [rule('Nets are used by most families.', 'Most families use nets.')] : []; });
  assert.match(docText(out.doc), /Malaria is common in the district\. Most families use nets\./);
  assert.equal(out.done.length, 2);
  let n = 0;
  addAllThrough(doc(), [rule('Malaria are common', 'Malaria is common')], () => { n += 1; return [rule('Nets', 'Nets')]; });
  assert.ok(n <= 2, 'never more than three rounds');
});

test('a caption that also stands in the list of figures is put right where the check read it, not twice in the list', () => {
  const d = newDoc('List of figures\nFigure 2 : ages of the children ........ 33\nResults\nFigure 2 : ages of the children', { lines: true });
  const fix = (x) => rule('Figure 2 : ages of the children', 'Figure 2: ages of the children', { fix: { kind: 'replace', find: 'Figure 2 : ages of the children', text: 'Figure 2: ages of the children', whole: true }, ...x });
  let out = addOne(d, fix());
  assert.match(docText(out.doc), /\nFigure 2: ages of the children$/);
  out = addOne(out.doc, { ...fix(), fix: { kind: 'replace', find: 'Figure 2 : ages of the children ........ 33', text: 'Figure 2: ages of the children ........ 33', whole: true } });
  assert.doesNotMatch(docText(out.doc), /2 :/);
});
