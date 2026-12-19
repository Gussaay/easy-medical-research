// The honesty gate of the paper's review: a reading that stopped early may never
// be shown as an analysis (tester, 18 Dec 2026, build 1.0.108: the same paper and
// the same PDF gave 13 AI calls and 52.6 KB of readings in one profile and 1 AI
// call and 1.5 KB in the other, and both screens said "Your research is analysed").
import test from 'node:test';
import assert from 'node:assert/strict';
import { chapterWaits, reviewCoverage, waitsForPerson } from './reviewcoverage.js';
import { analysisCounts } from './enhance.js';
import { paperWords, textWords } from './manuscript.js';
import { docText, newDoc } from './tracked.js';

const unit = (state, extra = {}) => ({ key: `${state}-${Math.random().toString(36).slice(2)}`, title: extra.title || 'A chapter', state, items: [], ...extra });

// Run B: 10 parts of the paper, none read, 68 of 69 references checked, originality done.
const runB = {
  refsTotal: 69, refsDone: 68, originality: 'done', hasKey: true,
  units: ['Abstract', 'Arabic abstract', 'Introduction', 'Literature review', 'Objectives and methodology', 'Result', 'Discussion and recommendation', 'Recommendations', 'Conclusion', 'References']
    .map((title) => unit('waiting', { title })),
};

test('a reading that stopped at the first part is not an analysis', () => {
  const c = reviewCoverage(runB);
  assert.equal(c.complete, false);
  assert.equal(c.read, 0);
  assert.equal(c.parts, 10);
  assert.equal(c.unreadTitles.length, 10);
  assert.equal(c.suggestions, 0);
  assert.equal(c.waiting, 0);
  assert.equal(c.why, 'unread');
});

test('every part read is an analysis, and its suggestions are counted once', () => {
  const items = [{ id: 'a', status: 'open' }, { id: 'b' }, { id: 'c', status: 'in' }, { id: 'd', status: 'unplaced' }, { id: 'e', status: 'gone' }, { id: 'f', status: 'skipped' }];
  const c = reviewCoverage({ refsTotal: 69, refsDone: 69, originality: 'done', units: [
    unit('done', { title: 'Introduction', items: items.slice(0, 3) }),
    unit('done', { title: 'Results', items: items.slice(3) }),
    unit('skipped', { title: 'Cover' }),
  ] });
  assert.equal(c.complete, true);
  assert.equal(c.why, '');
  assert.equal(c.parts, 2);
  assert.equal(c.read, 2);
  assert.equal(c.suggestions, 6);
  assert.equal(c.waiting, 4); // open, no status, unplaced, gone: all still wait for the person
  assert.equal(c.inDocument, 1);
});

test('nothing read and nothing found are different facts', () => {
  const nothingRead = reviewCoverage(runB);
  const readButNothingFound = reviewCoverage({ refsTotal: 1, refsDone: 1, units: [unit('done'), unit('done')] });
  assert.equal(nothingRead.complete, false);
  assert.equal(nothingRead.suggestions, 0);
  assert.equal(readButNothingFound.complete, true);
  assert.equal(readButNothingFound.suggestions, 0);
});

test('a part the AI gave up on is not a read part, and the counter never hides it', () => {
  const units = [unit('done'), unit('failed', { rounds: 3 })];
  const c = reviewCoverage({ refsTotal: 0, refsDone: 0, units });
  assert.equal(c.complete, false);
  assert.equal(c.failed, 1);
  assert.deepEqual(c.unreadTitles, ['A chapter']);
  // The progress bar may still reach its total (1.0.55); the card decides on coverage, not on the bar.
  const counts = analysisCounts({ refsTotal: 0, refsDone: 0, units, originality: 'done' });
  assert.equal(counts.finished, true);
});

test('without an AI key the parts stay in the total, unread', () => {
  const c = reviewCoverage({ refsTotal: 2, refsDone: 2, originality: 'done', hasKey: false, units: [unit('waiting'), unit('waiting')] });
  assert.equal(c.complete, false);
  assert.equal(c.why, 'no-key');
  const counts = analysisCounts({ refsTotal: 2, refsDone: 2, units: [unit('waiting'), unit('waiting')], hasKey: false, originality: 'done' });
  assert.equal(counts.total, 2 + 2 + 1);
  assert.equal(counts.finished, false);
});

test('a paper with no review at all is never complete', () => {
  const c = reviewCoverage({ refsTotal: 69, refsDone: 69, originality: 'done', units: [] });
  assert.equal(c.complete, false);
  assert.equal(c.why, 'no-review');
});

test('the chapters add up to the number above them', () => {
  const items = [
    { id: 'a', status: 'open' }, { id: 'b', status: 'unplaced' }, { id: 'c', status: 'gone' },
    { id: 'd', status: 'in' }, { id: 'e' }, { id: 'f', status: 'skipped' },
  ];
  const units = [unit('done', { title: 'Introduction', items: items.slice(0, 4) }), unit('done', { title: 'Results', items: items.slice(4) })];
  const c = reviewCoverage({ units });
  // What the chapter cards show, chapter by chapter.
  const chapters = [
    items.slice(0, 4).map((item) => ({ item })),
    items.slice(4).map((item) => ({ item })),
  ];
  assert.equal(chapters.reduce((n, rows) => n + chapterWaits(rows), 0), c.waiting);
  assert.equal(waitsForPerson({ status: 'skipped' }), false);
  assert.equal(waitsForPerson({}), true);
});

test('one word count for the same text, with or without the editable copy', () => {
  // The tester saw 9,206 and 9,214 for the same text key: the card counted the uploaded
  // text in one profile and the rebuilt document in the other.
  const raw = [
    'CHAPTER ONE: INTRODUCTION',
    'Childhood pneumonia is a leading cause of death among young children in low-',
    'income countries, and the burden falls on the youngest infants admitted to hospi-',
    'tals in the region.',
    'CHAPTER TWO: METHODS',
    'We enrolled 120 children aged two to fifty-nine months in a cross-sectional study.',
    'References',
    '1. Alpha A. A title. J. 2019.',
  ].join('\n');
  const fromText = textWords(raw, 'paper.pdf');
  const fromDoc = paperWords(docText(newDoc(raw)));
  assert.equal(fromText, fromDoc);
  assert.equal(textWords(raw, 'paper.pdf'), textWords(raw, 'paper.pdf'));
  // The rebuilt document joins a hyphenated line break into one word, which is why it can
  // be smaller than the raw upload's own count: that is the number the editor shows.
  assert.equal(paperWords(raw), fromText + 2);
});

// One review, one model; and a kept reading that comes back empty is no reading.
import { replayStillWhole, sameModelAsReview } from './fullreview.js';

test('a part answered by another model does not join a review already read by one', () => {
  const pin = { model: 'gemini-3.5-flash' };
  assert.equal(sameModelAsReview(pin, { model: 'gemini-3.5-flash' }), true);
  assert.equal(sameModelAsReview(pin, { model: 'openai/gpt-oss-120b' }), false);
  // Before the first reading there is nothing to keep to, and a server that names no model is not a change.
  assert.equal(sameModelAsReview(null, { model: 'anything' }), true);
  assert.equal(sameModelAsReview(pin, {}), true);
});

test('the app’s free AI is pinned by provider, and the model that answered is adopted', () => {
  // Its pool picks the model per request, so the plan carries 'shared' as its model and
  // no answer can match that word. 19 Dec 2026: every answer was rejected as a change of
  // model, the reading stopped at 7 of 10 parts, and the panel called it a refusal.
  const pinned = { provider: 'gemini', model: 'gemini-3.5-flash-lite', serverPicked: true };
  assert.equal(sameModelAsReview(pinned, { provider: 'gemini', model: 'gemini-3.5-flash-lite' }), true);
  assert.equal(sameModelAsReview(pinned, { provider: 'gemini', model: 'gemini-3.5-flash' }), true,
    'another model from the same provider joins the review the provider is pinned to');
  // The pool decides per request and can serve a model from another family: the tester's
  // 1.0.164 project came back servedBy groq from the app's own AI (19 Dec 2026).
  assert.equal(sameModelAsReview(pinned, { provider: 'groq', model: 'openai/gpt-oss-120b' }), true,
    'whatever the pool serves is that provider answering');
  // The literal the plan carries is not a model name, and never matches one.
  assert.equal(sameModelAsReview({ provider: 'shared', model: 'shared', serverPicked: true }, { provider: 'gemini', model: 'gemini-3.5-flash-lite' }), true);
  // A personal-key provider keeps the old behaviour: one model, matched by name.
  assert.equal(sameModelAsReview({ provider: 'gemini', model: 'gemini-3.5-flash' }, { provider: 'gemini', model: 'gemini-3.5-flash-lite' }), false);
});

test('a kept reading that comes back with fewer suggestions is not that reading', () => {
  assert.equal(replayStillWhole(7, 7), true);
  assert.equal(replayStillWhole(7, 8), true);
  assert.equal(replayStillWhole(7, 0), false);
  // A record kept before the count was stored cannot be judged, and is taken as it was.
  assert.equal(replayStillWhole(undefined, 0), true);
});
