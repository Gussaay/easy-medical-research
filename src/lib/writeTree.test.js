// The manuscript tree, the citation chips and the passage behind a chip.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  blocksOf, chapterRow, citeMarkers, citeTokens, highlightPieces, manuscriptRows, passageFor,
  referenceFor, replaceBlock, rowState, sectionsOf, wordsIn,
} from './writeTree.js';

test('blocks keep their place in the body, so an edit moves nothing else', () => {
  const body = 'Opening words here.\n\n## Design\n\nA paragraph.\n\n- one\n- two\n\n## Setting\n\nMore text.';
  const blocks = blocksOf(body);
  assert.deepEqual(blocks.map((b) => b.kind), ['para', 'heading', 'para', 'list', 'heading', 'para']);
  assert.equal(blocks[2].text, 'A paragraph.');
  const next = replaceBlock(body, blocks[2], 'A longer paragraph now.');
  assert.equal(next, 'Opening words here.\n\n## Design\n\nA longer paragraph now.\n\n- one\n- two\n\n## Setting\n\nMore text.');
});

test('a chapter splits into its opening text and one section per heading', () => {
  const chapter = { id: 'c1', title: 'Chapter 3: Methods', body: 'Intro line.\n\n## Study design\n\nA cross-sectional study was done.\n\n## Setting\n\nKhartoum hospitals.' };
  const sections = sectionsOf(chapter);
  assert.equal(sections.length, 3);
  assert.equal(sections[0].title, '');
  assert.equal(sections[1].title, 'Study design');
  assert.equal(sections[1].words, 5);
  assert.deepEqual(sections.map((s) => s.level), [0, 2, 2]);
});

test('an empty chapter has no sections, so its row is the empty one', () => {
  assert.deepEqual(sectionsOf({ id: 'c2', title: 'Chapter 4', body: '' }), []);
  assert.equal(chapterRow({ id: 'c2', title: 'Chapter 4', body: '' }).state, 'empty');
});

test('every form of citation the thesis uses is read', () => {
  const text = 'Growth faltered [3]. Others agree [2, 4] and more [5–7]. Smith (2019) found it; (Jones et al., 2021) too; Brown et al. (2018) as well.';
  const marks = citeMarkers(text);
  assert.deepEqual(marks.map((m) => m.marker), ['[3]', '[2, 4]', '[5–7]', 'Smith (2019)', '(Jones et al., 2021)', 'Brown et al. (2018)']);
  assert.deepEqual(marks[1].numbers, [2, 4]);
  assert.deepEqual(marks[2].numbers, [5, 6, 7]);
  assert.deepEqual(marks[3].keys, ['Smith 2019']);
  assert.deepEqual(marks[4].keys, ['Jones 2021']);
});

test('text between chips is kept exactly, spaces included', () => {
  const tokens = citeTokens('Growth faltered [3]. That is clear.');
  assert.deepEqual(tokens.map((t) => t.type), ['text', 'cite', 'text']);
  assert.equal(tokens[0].text, 'Growth faltered ');
  assert.equal(tokens[2].text, '. That is clear.');
});

test('a chip finds its reference by number, then by author and year', () => {
  const refs = [{ number: 3, key: 'Smith 2019', raw: 'Smith J. 2019.' }, { number: 4, key: 'Jones 2021', raw: 'Jones K. 2021.' }];
  assert.equal(referenceFor({ numbers: [3] }, refs).key, 'Smith 2019');
  assert.equal(referenceFor({ keys: ['Jones 2021'] }, refs).key, 'Jones 2021');
  assert.equal(referenceFor({ numbers: [9] }, refs), null);
});

test('a chapter that came back with comments is not called done', () => {
  const written = { words: 300, citations: 4, title: 'Discussion' };
  assert.equal(rowState({ ...written, approval: { state: 'returned' } }), 'returned');
  assert.equal(rowState({ ...written, approval: { state: 'awaiting' } }), 'awaiting');
  assert.equal(rowState({ ...written }), 'done');
  assert.equal(rowState({ ...written, approval: { state: 'approved' } }), 'done');
});

test('words without a citation are started, not finished', () => {
  assert.equal(rowState({ words: 0, citations: 0, title: 'Results' }), 'empty');
  assert.equal(rowState({ words: 12, citations: 1, title: 'Results' }), 'progress');
  assert.equal(rowState({ words: 200, citations: 0, title: 'Results' }), 'progress');
  // The abstract carries no citations, so it is judged on its own length.
  assert.equal(rowState({ words: 150, citations: 0, title: 'Abstract', abstract: true }), 'done');
  assert.equal(rowState({ words: 60, citations: 0, title: 'Abstract', abstract: true }), 'progress');
});

test('the outline counts what is finished across the chapters', () => {
  const chapters = [
    { id: 'c1', title: 'Introduction', body: `## Background\n\n${'word '.repeat(60)}[1].` },
    { id: 'c2', title: 'Methods', body: '## Design\n\nShort.' },
    { id: 'c3', title: 'Results', body: '' },
  ];
  const tree = manuscriptRows({ abstract: 'x', chapters, references: [{ number: 1 }], approvals: { c2: { state: 'awaiting' } } });
  assert.equal(tree.rows.length, 5);
  assert.equal(tree.rows[1].state, 'done');
  assert.equal(tree.rows[2].state, 'awaiting');
  assert.equal(tree.rows[3].state, 'empty');
  assert.equal(tree.rows[4].state, 'done');
  assert.equal(tree.total, 3);
  assert.equal(tree.done, 1);
});

test('the passage marks the words the sentence and the paper share', () => {
  const pieces = highlightPieces('Growth faltered in orphanages in Khartoum.', 'Growth faltering among orphanage children');
  assert.equal(pieces.filter((p) => p.hit).map((p) => p.text.trim().toLowerCase()).join('|'), 'growth|faltered|orphanages');
});

test('a chip opens the passage kept with the citation before searching again', () => {
  const paper = { title: 'P', abstract: 'Children in orphanages showed growth faltering in a 2019 survey.' };
  const saved = { claim: 'Growth faltered.', passages: ['Children in orphanages showed growth faltering.'], note: '' };
  const kept = passageFor({ claim: 'Growth faltered.', paper, saved });
  assert.equal(kept.from, 'saved');
  assert.equal(kept.passages.length, 1);
  const found = passageFor({ claim: 'Children in orphanages showed growth faltering in Khartoum', paper });
  assert.equal(found.from, 'abstract');
  assert.ok(found.passages[0].includes('orphanages'));
});

test('a chip with nothing behind it says so instead of showing the paper', () => {
  const none = passageFor({ claim: 'Something.', paper: null });
  assert.equal(none.passages.length, 0);
  assert.match(none.note, /no paper in your Library/);
  const bare = passageFor({ claim: 'Something.', paper: { title: 'P', abstract: '' } });
  assert.equal(bare.passages.length, 0);
  assert.match(bare.note, /without an abstract/);
  const unrelated = passageFor({ claim: 'Rabies kills nearly every child it infects', paper: { title: 'P', abstract: 'The survey covered 400 households in Gezira state.' } });
  assert.equal(unrelated.passages.length, 0);
  assert.match(unrelated.note, /No sentence/);
});

test('word counting is the app one', () => {
  assert.equal(wordsIn('  one two\nthree '), 3);
  assert.equal(wordsIn(''), 0);
});
