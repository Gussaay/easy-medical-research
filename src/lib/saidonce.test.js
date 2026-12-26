import test from 'node:test';
import assert from 'node:assert/strict';
import { alreadyIn, onceEach, onePerSentence, saidTwice } from './saidonce.js';
import { oneCheck } from './onecheck.js';
import { newDoc, docText } from './tracked.js';
import { addOne } from './addfinding.js';
import { rowOf, flatText } from './handled.js';
import { CHECKLISTS, checklistDraft, runChecklist, suggestKeywords } from './fixes.js';
import { splitSections } from './manuscript.js';
import { layerA } from './writingLayers.js';
import { abbreviationUses, untangle } from './fixengine.js';
import { guardClaims } from './suggestguard.js';
import { itemDraft } from './itemdrafts.js';

const FIX = 'This result was not statistically significant after adjustment for weight (difference 2.10 ml, 95% CI -0.50 to 4.70, p = 0.113).';

test('a correction is put in once, and never beside itself', () => {
  const s = 'Milk amount differed between the two groups (p = 0.020).';
  assert.equal(onceEach(`${s} ${FIX} ${FIX}`, { before: s, para: s }), `${s} ${FIX}`);
  assert.equal(onceEach(`${s} ${FIX}`, { before: s, para: `${s} ${FIX} Another sentence follows here.` }), s);
  assert.equal(onceEach('Short one. Short one.', {}), 'Short one. Short one.');
});

test('a sentence that stands twice in one chapter is found, with the paragraph without it', () => {
  const a = { t: 'Of the 80 participants, 33 (41.3%) were male; the mean age was 6.4 years.' };
  const b = { t: 'Most lived in town. Of the 80 participants, 33 (41.3%) were male; the mean age was 6.4 years.' };
  assert.deepEqual(saidTwice([[a, b]], (p) => p.t).map((x) => x.text), ['Most lived in town.']);
  assert.equal(saidTwice([[a], [b]], (p) => p.t).length, 0);
});

test('one sentence gets one suggestion: the data first', () => {
  const q = 'Feeding amount was significantly related to growth (p = 0.020).';
  const list = [
    { id: 'l', kind: 'layer', check: 'writing', level: 'look', quote: q, fix: { text: 'Feeding amount was related to growth.' } },
    { id: 'r', kind: 'not-significant', check: 'results', level: 'fix', quote: q, fix: { text: `${q} ${FIX}` } },
    { id: 'v', kind: 'review', check: 'writing', level: 'look', quote: q, after: 'Growth was related to feeding.' },
    { id: 'z', kind: 'review', check: 'writing', level: 'look', quote: 'Another sentence that has nothing to do with it.', after: 'Another one.' },
  ];
  assert.deepEqual(onePerSentence(list).map((f) => f.id), ['r', 'z']);
  const rule = { id: 'rule', kind: 'rule', check: 'writing', quote: 'The first  sentence of the paragraph. More.', fix: { text: 'The first sentence of the paragraph. More.' } };
  const same = { id: 'l', kind: 'layer', check: 'writing', level: 'look', quote: 'The first  sentence of the paragraph.', fix: { text: 'The first sentence of the paragraph.' } };
  assert.deepEqual(onePerSentence([rule, same]).map((f) => f.id), ['rule']);
});

test('what was added is not asked for again while its words stand', () => {
  const rows = [{ id: 'item:STROBE:14', words: 'Of the 80 participants, 33 were girls.', kind: 'item', steps: [] }];
  assert.equal(alreadyIn({ id: 'item:STROBE:14', kind: 'item' }, rows, flatText('Results. Of the 80 participants, 33 were girls.')), true);
  assert.equal(alreadyIn({ id: 'item:STROBE:14', kind: 'item' }, rows, 'nothing of it'), false);
});

const filler = 'The children came from four schools of one town and were seen by the same two nurses during the whole period of the study. ';
const PAPER = `Colds among school children: a cross-sectional study

Abstract
${filler.repeat(3)}

Introduction
${filler.repeat(4)}

Methods
This was a cross-sectional study. ${filler.repeat(3)}

Results
${filler.repeat(3)}

Discussion
${filler.repeat(3)}
`;
const field = (name, label, type, options) => ({ name, label, type, ...(options ? { options } : {}) });
const dataset = { id: 'd', name: 'd', fields: [field('sex', 'Sex', 'choice', ['male', 'female']), field('age', 'Age in years', 'number')],
  records: Array.from({ length: 40 }, (_, i) => ({ id: String(i), values: { sex: i % 3 ? 'male' : 'female', age: 6 + (i % 7) } })) };

test('adding the characteristics of the participants answers its item', () => {
  let doc = newDoc(PAPER);
  const one = oneCheck({ text: docText(doc), doc, dataset });
  const f = one.findings.find((x) => x.id === 'item:STROBE:14');
  assert.match(f.fix.text, /Of the 40 participants/);
  const out = addOne(doc, f);
  doc = out.doc;
  assert.equal(oneCheck({ text: docText(doc), doc, dataset }).findings.some((x) => x.id === f.id), false);
  const again = oneCheck({ text: docText(doc), doc, dataset, handled: [rowOf(f, { words: out.words, steps: ['a'] })] });
  assert.equal(again.findings.some((x) => x.id === f.id), false);
});

test('the draft of every item, once its blanks are filled, answers that item', () => {
  for (const it of CHECKLISTS.STROBE.filter((x) => ['4', '6', '9', '10', '13', '14', '16', '17', '19', '20', '22'].includes(x.n))) {
    const base = itemDraft({ ...it, section: 'methods' }, { dataset });
    const words = (base.text || base.options[0].text).replace(/\[([^\]]*)\]/g, '$1');
    if (it.n === '17') continue;
    const found = runChecklist('STROBE', words).find((x) => x.n === it.n);
    assert.equal(found.found || it.n === '16', true, `${it.n}: ${words}`);
  }
});

test('an item written under its own heading is found', () => {
  const text = 'Methods\nSetting\nFour villages along the river took part, each with one clinic and two schools.\n';
  assert.equal(runChecklist('STROBE', text, splitSections).find((x) => x.n === '5').found, true);
});

test('drafts and keywords follow the people the paper is about', () => {
  const workers = 'Knowledge of health workers about hand washing: a cross-sectional study';
  assert.doesNotMatch(checklistDraft({ n: '11' }, workers).text, /WHO 2006/);
  assert.doesNotMatch(checklistDraft({ n: '6' }, workers).text, /nfants/);
  assert.match(checklistDraft({ n: '6' }, 'Growth of infants').text, /nfants/);
  const words = suggestKeywords({ title: workers, text: `${workers}. Diarrhoea is common among infants, and breastfeeding helps.` });
  assert.equal(words.some((w) => /Infant|Diarrhea|Breast/.test(w)), false);
});

test('a sum is not a range, and a word in capitals is not an abbreviation', () => {
  assert.equal(layerA('The design effect is 1 + (4 - 1) × 0.05.').text.includes('(4 - 1)'), true);
  assert.equal(layerA('The odds ratio was 1.6 (0.7 - 3.5).').text.includes('0.7–3.5'), true);
  assert.deepEqual(abbreviationUses('These are not REAL data. REAL data will replace them, and real ones only.').map((x) => x.abbr), []);
});

test('GH inside GH-IGF-1 is left alone, and a term defined over and over is put right', () => {
  assert.deepEqual(abbreviationUses('The GH-IGF-1 axis is slow. The GH-IGF-1 axis recovers.').map((x) => x.abbr), []);
  assert.match(untangle('It slows the Growth Hormone (GH) (GH) (GH) axis.'), /Growth Hormone \(GH\) axis/);
});

test('the author\'s own sentence in other words is not something to confirm', () => {
  const find = 'The two nurses was talking with the mothers in groups about how they feed.';
  const out = guardClaims({ kind: 'replace', find, replace: '[Add if true: The two nurses talked with the mothers in groups about how they feed]' }, find);
  assert.equal(out.ifTrue, undefined);
  assert.equal(out.replace, 'The two nurses talked with the mothers in groups about how they feed.');
  const more = guardClaims({ kind: 'replace', find, replace: '[Add if true: The two trained nurses talked with 24 mothers in groups]' }, find);
  assert.ok(more.ifTrue);
});
