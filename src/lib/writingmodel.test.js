// The writing model (Dr Qusay, 27 Dec 2026): what the library's papers do, as rules, findings and a last test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { blocksOfText, journalTest, reverseOutline, withoutMissing, modelBlocks, modelBrief, paragraphShape, sectionId, writingModelFindings, NORMS, PRINCIPLES } from './writingModel.js';
import { headingIn, lensPrompt, rewriteThrough, LENSES } from './textEngine.js';
import { MOVES, LEXICON_VERSION } from './writingLexicon.js';
import { oneCheck } from './onecheck.js';
import { submitReport } from './submitCheck.js';

const DESCRIBE = 'Of the 70 infants, 45 (64.3%) had failure to thrive. Among them, 30 (66.7%) were boys and 15 (33.3%) were girls. The mean age was 3.3 months and 12 infants (17.1%) were born preterm.';
const INTERPRET = 'Failure to thrive was common in this orphanage. Of the 70 infants, 45 (64.3%) had failure to thrive, higher than the 37% reported in 2014 [38]. This may reflect the fixed feeding schedule, which does not follow each infant\'s hunger cues. These findings highlight the need for responsive feeding in institutional care.';
const LIST = 'Gender did not affect the prevalence of failure to thrive (p = 0.37), similar to other studies of orphans [49]. The same was reported in India, where more than half of the children in orphanages were undernourished [49,50]. In contrast, a study from Cameroon found nutritional problems more often among girls than boys [66].';

const paper = (intro, disc) => `Title of the study

Introduction

${intro.join('\n\n')}

Methods

A cross-sectional study was done among 70 infants in one orphanage in Khartoum, Sudan, from January to February 2023, and every infant present was included.

Results

${DESCRIBE}

Discussion

${disc.join('\n\n')}

References

1. Author A. A paper about growth. J Pediatr. 2020;1:1-2.`;

const INTRO_OK = [
  'Failure to thrive remains a major public health problem among infants in institutional care, and it is a leading cause of poor growth in low-income countries.',
  'Children in orphanages face limited resources, unstable staffing and few caregiver interactions, all of which slow growth in the first months of life [5].',
  'However, little is known about the prevalence and risk factors of failure to thrive among abandoned infants in Sudan, and no recent data exist for this centre.',
  'This study aimed to determine the prevalence of failure to thrive among infants at the Mygoma orphanage in Khartoum and to identify the factors associated with it in this setting.',
];

test('the lexicon is versioned and every move pattern compiles', () => {
  assert.equal(LEXICON_VERSION, 2);
  for (const re of Object.values(MOVES)) assert.equal(typeof re.test('x'), 'boolean');
  assert.ok(MOVES.gap.test('there remains a lack of recent data on the prevalence'));
  assert.ok(MOVES.compare.test('this is slightly lower than study Suk'));
  assert.ok(MOVES.explain.test('this may be due to the small sample'));
});

test('a paragraph is read for its point, evidence, interpretation and link', () => {
  const d = paragraphShape(DESCRIBE);
  assert.equal(d.describeOnly, true);
  assert.equal(d.interprets, false);
  const i = paragraphShape(INTERPRET);
  assert.equal(i.describeOnly, false);
  assert.ok(i.moves.explain && i.moves.compare && i.moves.imply);
  assert.equal(i.links, true);
  assert.equal(paragraphShape('45 (64.3%) infants had failure to thrive. This is high.').dataFirst, true);
});

test('sentences of a PDF, one a line, are read together under their heading', () => {
  const paras = [
    { id: 'a', text: 'Gender did not affect the prevalence (p = 0.37).', line: 'discussion', node: 'g' },
    { id: 'b', text: 'The same was reported in India [49].', line: 'discussion', node: 'g' },
    { id: 'c', text: 'Age was not associated with it.', line: 'discussion', node: 'h' },
    { id: 'd', text: INTERPRET, line: 'discussion', node: 'h' },
  ];
  const b = modelBlocks(paras);
  assert.deepEqual(b.map((x) => x.ids), [['a', 'b'], ['c'], ['d']]);
  assert.match(b[0].text, /prevalence .* India/);
});

test('a discussion that only describes, or only lists other studies, is found; one that interprets is not', () => {
  const p = (id, text, line) => ({ id, text, line, node: id });
  const found = writingModelFindings([p('i1', INTRO_OK[0], 'introduction'), p('i2', INTRO_OK[2], 'introduction'), p('i3', INTRO_OK[3], 'introduction'), p('d1', INTERPRET, 'discussion'), p('d2', DESCRIBE, 'discussion'), p('d3', LIST, 'discussion')]);
  const ids = found.map((f) => f.id);
  assert.ok(ids.includes('model:disc-describe:d2'), ids.join(' '));
  assert.ok(ids.includes('model:disc-list:d3'), ids.join(' '));
  assert.ok(!ids.some((x) => x.endsWith(':d1')));
  assert.ok(!ids.includes('model:intro-gap'));
  for (const f of found) {
    assert.equal(f.level, 'look');
    assert.ok(f.quote && f.paraId && f.whyEn && f.whyAr && f.en && f.ar);
  }
});

test('an introduction with no gap, and one with the aim before the gap, are found', () => {
  const p = (id, text) => ({ id, text, line: 'introduction', node: id });
  const noGap = writingModelFindings([p('a', INTRO_OK[0]), p('b', INTRO_OK[1]), p('c', INTRO_OK[3])]);
  assert.ok(noGap.some((f) => f.id === 'model:intro-gap'));
  const late = writingModelFindings([p('a', INTRO_OK[0]), p('b', INTRO_OK[3]), p('c', INTRO_OK[2])]);
  const order = late.find((f) => f.id === 'model:intro-order');
  assert.ok(order);
  assert.match(order.quote, /aimed to determine/);
});

test('Check my document carries the model findings on the chapter lines', () => {
  const text = paper(INTRO_OK, [INTERPRET, DESCRIBE, LIST]);
  const c = oneCheck({ text });
  const m = c.findings.filter((f) => f.kind === 'model');
  assert.ok(m.length >= 2, m.map((f) => f.id).join(' '));
  for (const f of m) assert.ok(['introduction', 'discussion', 'results'].includes(f.line), `${f.id} on ${f.line}`);
});

test('the journal reader\'s test answers the four questions from the text', () => {
  const good = journalTest(paper(INTRO_OK, [`This study found that 45 of 70 infants (64.3%) had failure to thrive. ${INTERPRET}`, 'This study has limitations. Its cross-sectional design cannot establish causality, and the sample came from one centre, so the findings should be interpreted with caution.']));
  assert.equal(good.questions.length, 4);
  assert.equal(good.state, 'good', good.value);
  const thin = journalTest(paper([INTRO_OK[0], INTRO_OK[1]], [DESCRIBE, `${DESCRIBE} ${DESCRIBE}`]));
  assert.notEqual(thin.state, 'good');
  assert.ok(thin.fix.length > 20);
  assert.equal(journalTest('Just a short note with no discussion at all.').state, 'unchecked');
  const r = submitReport({ body: paper(INTRO_OK, [INTERPRET]), referencesText: '1. Author A. A paper. J. 2020;1:1.' });
  assert.ok(r.items.some((i) => i.id === 'journal-test'));
});

test('the journal lens carries a short brief, and never asks the model to add a reason', () => {
  assert.ok(LENSES.journal);
  const prompt = lensPrompt('Some paragraph of text that is long enough to rewrite here.', 'journal', { section: 'Discussion' });
  assert.match(prompt, /first sentence states/);
  assert.match(prompt, /never add a reason, comparison or source/);
  assert.ok(modelBrief('Discussion').length < 1200, `${modelBrief('Discussion').length} characters`);
  assert.doesNotMatch(lensPrompt('x y z', 'language'), /research articles in the app/);
  assert.equal(sectionId('5.1 DISCUSSION'), 'discussion');
  assert.equal(headingIn('Discussion\nThe study found...'), 'Discussion');
  assert.equal(headingIn('A\nResults\nx\nDiscussion\ny', { last: true }), 'Discussion');
});

test('each piece is rewritten with the brief of the part it stands in', async () => {
  const seen = [];
  const text = `Introduction\n\n${INTRO_OK.join(' ')}\n\nDiscussion\n\n${INTERPRET}`;
  await rewriteThrough(text, 'journal', { size: 700, call: async (p) => { seen.push(p); return p.split('---\n').pop(); } });
  assert.ok(seen.some((p) => /In this part: Mostly present tense. Move from the problem/.test(p)));
  assert.ok(seen.some((p) => /In this part: Past tense for findings, present for what they mean. Open with the main finding/.test(p)));
});

test('the five keys are kept, and with no library numbers in the build the advice stands without them', () => {
  assert.equal(PRINCIPLES.length, 5);
  assert.equal(withoutMissing('Open with it (\u0001 of papers do). Good. \u0001 of them name one. Next; \u0001 here.'), 'Open with it. Good. Next.');
  if (NORMS.source?.papers) {
    for (const k of ['gap', 'aim', 'inOrderOfThoseWithAll']) assert.equal(typeof NORMS.introduction[k], 'number');
    for (const k of ['describeOnlyPassages', 'comparePassages', 'explainPassages', 'opensWithMainFinding']) assert.equal(typeof NORMS.discussion[k], 'number');
  }
  const p = (id, text, line) => ({ id, text, line, node: id });
  const all = writingModelFindings([p('i1', INTRO_OK[0], 'introduction'), p('i2', INTRO_OK[1], 'introduction'), p('d1', DESCRIBE, 'discussion'), p('d2', LIST, 'discussion')]);
  assert.ok(all.length >= 3);
  for (const f of all) assert.ok(!/\u0001/.test(f.whyEn + f.whyAr) && f.whyEn.length > 20, f.id);
  for (const s of ['Introduction', 'Results', 'Discussion', 'Conclusion']) assert.ok(!/\u0001/.test(modelBrief(s)));
});

test('blocksOfText leaves the reference list and the front matter out', () => {
  const b = blocksOfText(paper(INTRO_OK, [INTERPRET]));
  assert.ok(b.length >= 3);
  assert.ok(!b.some((x) => /A paper about growth/.test(x.text)));
});

test('ideas from the writing guide: sentence flow, reverse outline, a literature review by topic, claims against evidence', async () => {
  assert.match(modelBrief('Results'), /a cause, a contrast, a consequence/);
  assert.equal(sectionId('Chapter 2 Literature Review'), 'literature');
  assert.match(modelBrief('Literature review'), /Group the studies by topic/);
  const outline = reverseOutline(paper(INTRO_OK, [INTERPRET, LIST]));
  const disc = outline.find((x) => x.line === 'discussion');
  assert.equal(disc.items.length, 2);
  assert.match(disc.items[0].first, /^Failure to thrive was common/);
  assert.match(disc.items[0].last, /responsive feeding/);
  const p = (id, text) => ({ id, text, line: 'literature', node: id });
  const study = (where) => `A study in ${where} found that 40% of orphans under five years were underweight and that stunting rose with the time spent in the institution [12]. The children were weighed monthly for one year.`;
  const lit = writingModelFindings(['Kenya', 'Ghana', 'Nigeria', 'India'].map((w, k) => p(`l${k}`, study(w))));
  const f = lit.find((x) => x.id === 'model:lit-by-study');
  assert.ok(f);
  assert.equal(f.line, 'literature');
  const { wholePrompt, notesPrompt } = await import('./editorreview.js');
  assert.match(wholePrompt('text'), /\*\*Claims and their evidence\*\*/);
  assert.match(notesPrompt('notes', { parts: 2, chars: 10 }), /\*\*Claims and their evidence\*\*/);
});

test('ideas from the scientific writing lectures: table pointers, a conclusion with no new source, long paragraphs, the title, short twins', async () => {
  const r = (id, text, line) => ({ id, text, line, node: id });
  const f = writingModelFindings([
    r('r1', 'Table 2 shows the sociodemographic characteristics of the infants and their caregivers in the orphanage during the study period.', 'results'),
    r('c1', 'Failure to thrive was common among the infants, and the fixed feeding schedule needs review, as others have found in similar settings [12].', 'conclusion'),
    r('d1', `${INTERPRET} ${INTERPRET} ${INTERPRET} ${INTERPRET} ${INTERPRET} ${INTERPRET}`, 'discussion'),
  ], { title: 'A study of novel FTT risk factors in orphans' });
  const ids = f.map((x) => x.id);
  assert.ok(ids.includes('model:results-pointer:r1'), ids.join(' '));
  assert.ok(ids.includes('model:conclusion-cites'));
  assert.ok(ids.some((x) => x.startsWith('model:long:')));
  const t = f.find((x) => x.id === 'model:title');
  assert.ok(t && t.line === 'front');
  assert.match(t.whyEn, /A study of/);
  assert.match(t.whyEn, /FTT/);
  // A results sentence that gives its finding and then the table is fine.
  assert.equal(writingModelFindings([r('r2', 'Table 2 shows that 45 of 70 infants (64.3%) had failure to thrive, most of them aged three to four months.', 'results')]).length, 0);
  const { layerA } = await import('./writingLayers.js');
  assert.equal(layerA('This was due to the fact that feeds were fixed.').text, 'This was because feeds were fixed.');
  assert.equal(layerA('Despite the fact that feeds were fixed, weight rose.').text, 'Although feeds were fixed, weight rose.');
  assert.match(modelBrief('Results'), /Past tense/);
  assert.match(lensPrompt('x y z', 'journal'), /decide, not make a decision/);
});

test('the reverse outline drops a citation left at the start of a sentence', () => {
  const body = `Introduction\n\n${INTRO_OK[0]} It is defined by weight gain over time. [2].The terms failure to thrive and faltering growth are used interchangeably in most of the papers we read.\n\nDiscussion\n\n${INTERPRET}`;
  const intro = reverseOutline(body).find((x) => x.line === 'introduction');
  assert.ok(intro.items[0].last.startsWith('The terms'), intro.items[0].last);
});

test('stillToWrite lists the discussion paragraphs that compare without explaining', async () => {
  const { stillToWrite } = await import('./writingModel.js');
  const text = `Discussion\n\nGender did not affect the prevalence of failure to thrive in this study, as both genders showed the same prevalence. This result aligns with previous studies showing that an orphan's gender does not affect undernutrition [49]. Similarly, research in India reported that more than half of children in orphanages were undernourished, irrespective of age and gender [50]. Conversely, a study from Cameroon found that nutritional problems were more prevalent among girls than boys [66].\n\nReferences\n49. A. B. C. 2019.`;
  const left = stillToWrite(text);
  assert.ok(left.some((f) => f.id.startsWith('model:disc-list')), JSON.stringify(left.map((f) => f.id)));
  assert.ok(left.every((f) => !f.id.startsWith('model:title')));
});
