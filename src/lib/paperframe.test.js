import test from 'node:test';
import assert from 'node:assert/strict';
import { checkCondensed, paperChapters, paperPct, paperText, partTargets } from './paperframe.js';
import { editPara, newDoc } from './tracked.js';

const long = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const LINES = [
  'Growth of infants in orphanages',
  'Abstract',
  'Background: Failure to thrive is common. Methods: A survey of 120 infants. Results: It was 34.5%. Conclusion: It is high.',
  'Keywords: growth; infants',
  'Introduction',
  `Failure to thrive is a problem [1]. ${long(700)}.`,
  'Literature review',
  `Earlier studies found high rates [2]. ${long(300)}.`,
  'Methods',
  'This was a cross-sectional study of 120 infants in 2023.',
  '[[figure:1]]',
  'Results',
  'A total of 120 infants were studied.',
  'References',
  '1. Black RE. Lancet. 2013.',
];
const doc = () => newDoc(LINES.join('\n'), { lines: true });

test('partTargets splits the journal limit across the parts of a paper', () => {
  const t = partTargets({ words: 4000, abstractWords: 300 });
  assert.equal(t.abstract, 300);
  assert.equal(t.introduction, 600);
  assert.equal(t.literature, 0);
});

test('paperChapters uses the research as it is where it fits, and asks for a shorter version where it does not', () => {
  const chapters = paperChapters(doc(), {}, { words: 3500 });
  const by = Object.fromEntries(chapters.map((c) => [c.kind, c]));
  assert.equal(by.abstract.state, 'same');
  assert.equal(by.introduction.state, 'long');
  assert.equal(by.literature.state, 'merge');
  assert.equal(by.methods.state, 'same');
  assert.equal(paperPct(chapters), 80);
});

test('a shorter version stays ready until the research changes there', () => {
  const d = doc();
  const intro = paperChapters(d, {}).find((c) => c.kind === 'introduction');
  const paper = { chapters: { [intro.key]: { text: 'Failure to thrive is a problem [1].', from: intro.from } } };
  assert.equal(paperChapters(d, paper).find((c) => c.kind === 'introduction').state, 'ready');
  const para = d.paras.find((p) => p.o.startsWith('Failure to thrive is a problem'));
  const edited = editPara(d, para.id, `Failure to thrive is a common problem [1]. ${long(700)}.`);
  assert.equal(paperChapters(edited, paper).find((c) => c.kind === 'introduction').state, 'changed');
  const text = paperText(d, paper);
  assert.match(text, /Introduction\nFailure to thrive is a problem \[1\]\.\n/);
  assert.doesNotMatch(text, /Literature review/);
  assert.match(text, /\[\[figure:1\]\]/);
  assert.match(text, /References/);
});

test('checkCondensed refuses a number or a citation the research does not have', () => {
  const src = 'Introduction\nOf 120 infants, 41 had it [1].';
  assert.deepEqual(checkCondensed(src, 'Of the 120 infants studied, 41 had failure to thrive, a rate that needs attention in every orphanage [1].').problems, []);
  assert.ok(checkCondensed(src, 'Of 130 infants studied in the orphanages of the city, most had failure to thrive and poor growth [1].').problems[0].startsWith('numbers'));
  assert.ok(checkCondensed(src, 'Of 120 infants studied in the orphanages of the city, 41 had failure to thrive and poor growth [4].').problems.some((p) => p.startsWith('citations')));
});
