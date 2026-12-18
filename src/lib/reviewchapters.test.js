// The number above the chapters and the number on each chapter's badge come from
// one pass over the same rows (tester, 18 Dec 2026: chapters summed to 83 against
// a stated 80, and a live check showed 15 above against 5+4+3+1+2+7 = 22 below).
import test from 'node:test';
import assert from 'node:assert/strict';
import { chapterTally, chapterWaitsOf, placeReview } from './reviewchapters.js';
import { outline } from './outline.js';
import { newDoc } from './tracked.js';

const TEXT = [
  'Introduction',
  'Childhood pneumonia is a leading cause of death in young children. It is worse in the youngest infants.',
  'Literature Review',
  'Several studies describe the clinical profile. Most were retrospective and from one centre.',
  'Methods',
  'This was a cross-sectional study in the paediatric wards. All children with severe pneumonia were included.',
  'Results',
  'A total of 120 children were enrolled. Twenty-eight children died during admission.',
  'Discussion',
  'The case fatality rate here was high compared with other studies from the region.',
  'Conclusion and Recommendations',
  'Severe pneumonia here carries a high mortality. We recommend early nutritional assessment.',
].join('\n');

const doc = newDoc(TEXT);
const tree = outline(doc);
const chapter = (title) => tree.find((n) => n.title === title);

const unitFor = (title, items) => ({
  key: `${chapter(title).key}:0`, top: chapter(title).key, title, state: 'done', ids: chapter(title).ids, items,
});
const item = (id, extra = {}) => ({ id, kind: 'add', text: `A suggested sentence number ${id}.`, status: 'open', ...extra });

test('the badges add up to the sentence above them', () => {
  const units = [
    unitFor('Introduction', [item('a'), item('b', { status: 'in' }), item('c', { status: 'unplaced' })]),
    unitFor('Literature Review', [item('d'), item('e', { status: 'gone' })]),
    unitFor('Methods', [item('f')]),
    unitFor('Results', []),
    unitFor('Discussion', [item('g', { status: 'skipped' })]),
    unitFor('Conclusion and Recommendations', [item('h'), item('i')]),
  ];
  const placed = placeReview(doc, units, tree);
  const { total, byChapter } = chapterTally(placed, tree);
  assert.equal(total, [...byChapter.values()].reduce((a, b) => a + b, 0));
  // open + unplaced + gone wait; in and skipped do not.
  assert.equal(total, 2 + 2 + 1 + 0 + 2);
  assert.equal(byChapter.get(chapter('Introduction').key), 2);
  assert.equal(byChapter.get(chapter('Discussion').key), 0);
});

test('a suggestion claimed by two chapters is counted once', () => {
  // The live case: a row keyed to a section that sits inside a chapter, and the same
  // row reachable from the chapter card too. It must appear once in the sentence.
  const units = [unitFor('Conclusion and Recommendations', [item('a'), item('b'), item('c')])];
  const placed = placeReview(doc, units, tree);
  const node = chapter('Conclusion and Recommendations');
  const doubled = new Map(placed);
  // A stale key pointing at a subsection of the same chapter, holding the same rows.
  doubled.set('stale-subsection', placed.get(node.key));
  const { total, byChapter } = chapterTally(doubled, tree);
  assert.equal(total, [...byChapter.values()].reduce((a, b) => a + b, 0));
  assert.equal(total, 3);
});

test('a suggestion is counted once, even when it sits in a subsection', () => {
  const units = [unitFor('Introduction', [item('a'), item('b')])];
  const placed = placeReview(doc, units, tree);
  const { total } = chapterTally(placed, tree);
  const node = chapter('Introduction');
  assert.equal(chapterWaitsOf(placed, node), total);
  // Counting the node twice must not double the total: the tally walks the list once.
  assert.equal(chapterTally(placed, [node], null).total, total);
});

test('a suggestion whose section is no longer in the tree is not lost', () => {
  const units = [unitFor('Introduction', [item('a')]), {
    key: 'gone:0', top: 'gone', title: 'A chapter that was deleted', state: 'done', ids: ['nope'], items: [item('b')],
  }];
  const placed = placeReview(doc, units, tree);
  const { total } = chapterTally(placed, tree);
  // It has no chapter card to sit under, so it is not counted in the sentence either:
  // the sentence is the number of suggestions shown below it.
  assert.equal(total, 1);
  assert.equal(chapterTally(placed, [], null).total, 2);
});

test('without an editable copy every waiting suggestion still counts', () => {
  const units = [unitFor('Introduction', [item('a'), item('b')]), unitFor('Results', [item('c', { status: 'in' })])];
  const placed = placeReview(null, units, []);
  assert.equal(chapterTally(placed, [], null).total, 2);
});
