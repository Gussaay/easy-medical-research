// Modular review, paper brief, checks across parts and the one text engine (23 Dec 2026).
// Made-up text only: this repository is public.
import test from 'node:test';
import assert from 'node:assert/strict';
import { briefOf, briefLines, crossPartChecks, definedAbbreviations } from './paperBrief.js';
import { orderUnits, pickNext, PRIORITIES } from './reviewPlan.js';
import { pieces, rewriteThrough, safeRewrite, lensPrompt } from './textEngine.js';

const intro = 'Iron deficiency anaemia (IDA) is common in school children. IDA was seen in many schools. The centre ran a clinic.';
const results = 'Of 80 children, 24 (30.0%) had IDA. HB was low. HB was measured at the center.';

test('the brief reads the abbreviations the paper defines and its spelling', () => {
  const b = briefOf(`${intro}\n${results}`);
  assert.deepEqual(b.abbreviations.map((a) => a.abbr), ['IDA']);
  assert.equal(b.spelling, 'UK');
  assert.match(briefLines(b), /IDA = Iron deficiency anaemia/);
  assert.equal(definedAbbreviations('no brackets here').length, 0);
});

test('checks across parts find an undefined abbreviation, mixed spelling, abstract numbers and citations past the list', () => {
  const parts = [
    { name: 'Abstract', kind: 'abstract', text: 'Of 90 children, 24 had IDA [12].' },
    { name: 'Introduction', kind: 'introduction', text: intro },
    { name: 'Results', kind: 'results', text: results },
  ];
  const issues = crossPartChecks(parts, { references: 10 });
  const kinds = issues.map((i) => i.kind);
  assert.ok(issues.some((i) => i.kind === 'abbreviation' && i.detail === 'HB'), 'HB used twice, never defined');
  assert.ok(issues.some((i) => i.kind === 'abbreviation' && i.detail === 'IDA' && /before/.test(i.text)), 'IDA used in the abstract before its definition');
  assert.ok(kinds.includes('spelling'));
  assert.ok(issues.some((i) => i.kind === 'abstract' && i.detail.split(',').includes('90')), '90 is in the abstract only');
  assert.ok(issues.some((i) => i.kind === 'citation' && i.detail === '12'));
  assert.ok(issues.every((i) => i.ar), 'every check has its Arabic words');
});

test('the review reads results first by default, and the student can choose another order', () => {
  const units = [
    { key: 'a', kind: 'abstract', state: 'waiting' },
    { key: 'i', kind: 'introduction', state: 'waiting' },
    { key: 'm', kind: 'methods', state: 'waiting' },
    { key: 'r', kind: 'results', state: 'waiting' },
    { key: 'x', kind: '', state: 'waiting' },
  ];
  assert.deepEqual(orderUnits(units), ['r', 'm', 'i', 'a', 'x']);
  assert.equal(orderUnits(units, 'journal')[0], 'a');
  assert.equal(pickNext(units).key, 'r');
  assert.equal(pickNext(units.map((u) => (u.key === 'r' ? { ...u, state: 'done' } : u))).key, 'm');
  assert.equal(pickNext(units.map((u) => ({ ...u, state: 'done' }))), null);
  assert.ok(Object.values(PRIORITIES).every((p) => p.en && p.ar && p.kinds.length === 7));
});

test('the text engine reads the whole text in pieces, with nothing dropped', () => {
  const para = 'The children were weighed and measured at school by trained staff. '.repeat(30);
  const text = Array.from({ length: 12 }, () => para).join('\n\n');
  const ps = pieces(text, 6000);
  assert.ok(ps.length > 1);
  assert.equal(ps.join(''), text);
});

test('a rewrite that changes a number or a citation is not taken', () => {
  assert.equal(safeRewrite('Of 80 children, 24 had it [3].', 'Among 80 children, 24 had it [3].'), true);
  assert.equal(safeRewrite('Of 80 children, 24 had it [3].', 'Of 80 children, 42 had it [3].'), false);
  assert.equal(safeRewrite('Of 80 children, 24 had it [3].', 'Of 80 children, 24 had it.'), false);
  assert.equal(safeRewrite('A long sentence about the study and its methods here.', 'Short.'), false);
});

test('one engine serves every lens and keeps a piece whose numbers changed', async () => {
  const text = 'Of 80 children studied in the four schools, 24 had anaemia, which is common in this setting.\n\nThe second paragraph is written in a wordy manner that could be shorter for readers.';
  let n = 0;
  const call = async (prompt) => { n += 1; return prompt.includes('Of 80') ? 'Of 80 children studied in four schools, 25 had anaemia, a common finding here.' : 'The second paragraph is wordy and could be shorter for its readers today.'; };
  const out = await rewriteThrough(text, 'language', { call, size: 100 });
  assert.equal(n, 2);
  assert.equal(out.kept, 1, 'the piece whose 24 became 25 is kept as written');
  assert.match(out.text, /24 had anaemia/);
  assert.match(out.text, /is wordy and could be shorter/);
  assert.match(lensPrompt('x', 'voice', { tone: 'formal' }), /Tone: formal/);
  assert.match(lensPrompt('x', 'nope'), /Correct grammar/);
});

import { toSuper, toSub, replaceAll, countMatches, insertCitation, citationAlerts, readiness } from './editorTools.js';

const docOf = (lines) => ({ paras: lines.map((o, i) => ({ id: `p${i}`, o })) });

test('superscript and subscript turn digits and signs into their raised and lowered forms', () => {
  assert.equal(toSuper('2'), '²');
  assert.equal(`10${toSuper('9')}/L`, '10⁹/L');
  assert.equal(`CO${toSub('2')}`, 'CO₂');
  assert.equal(toSuper('ab'), 'ab');
});

test('replace makes one tracked change per paragraph and leaves table rows whole', () => {
  const doc = docOf(['The centre and the Centre.', 'No match here.', '| centre | 12 |']);
  assert.equal(countMatches(doc, 'centre'), 3);
  const out = replaceAll(doc, 'centre', 'center');
  assert.equal(out.count, 3);
  assert.equal(out.paras, 2);
  assert.equal(out.doc.paras[0].t, 'The center and the center.');
  assert.equal(out.doc.paras[1].t, undefined);
  assert.equal(out.doc.paras[2].t, '| center | 12 |');
  assert.equal(replaceAll(doc, 'centre', 'a | b').doc.paras[2].t, undefined, 'a replacement with | would break the row');
});

test('a citation joins the one just before the cursor', () => {
  assert.deepEqual(insertCitation('Common in Africa.', 16, 3), { text: 'Common in Africa [3].', at: 20 });
  assert.equal(insertCitation('Common [3]', 10, 4).text, 'Common [3,4]');
  assert.equal(insertCitation('Common [3]', 10, 3).text, 'Common [3]');
});

test('citation alerts name a marker past the list and a finding with no source', () => {
  const a = citationAlerts('Previous studies reported a high prevalence of stunting. It was 30% [14].', 10);
  assert.ok(a.some((x) => x.kind === 'past' && /14/.test(x.en)));
  assert.ok(a.some((x) => x.kind === 'uncited'));
  assert.equal(citationAlerts('In this study we found 30% [2].', 10).length, 0);
});

test('the readiness list shows only what still needs him', () => {
  const doc = { paras: [{ id: 'a', o: 'x', t: 'y' }, { id: 'b', o: 'Rates were [number] [citation needed].' }] };
  const r = readiness(doc, { across: 2 });
  assert.deepEqual(r.map((x) => [x.key, x.n]), [['changes', 1], ['holes', 2], ['across', 2]]);
  assert.equal(readiness({ paras: [{ id: 'a', o: 'clean' }] }).length, 0);
});

test('a repeated definition is one finding, and the reference list and capital headings are left out', () => {
  const parts = [
    { name: 'Introduction', kind: 'introduction', text: 'ABSTRACT AND METHODS\nWeight for age (WFA) was low. Weight for age (WFA) again.' },
    { name: 'Results', kind: 'results', text: 'WFA was measured.\nReferences\n1. Smith DA, Jones DA. A paper. 2020.' },
  ];
  const issues = crossPartChecks(parts);
  assert.deepEqual(issues.map((i) => i.text), ['WFA is defined 2 times; define it once, at first use.']);
});


test('rewrite rejects changed signs, units, statistical comparison, and scientific status', () => {
  assert.equal(safeRewrite('The effect was -2.0 mg and p < 0.05 [3].', 'The effect was +2.0 mg and p > 0.05 [3].'), false);
  assert.equal(safeRewrite('The effect was 2.0 mg [3].', 'The effect was 2.0 g [3].'), false);
  assert.equal(safeRewrite('Ethical approval had not been obtained for this study.', 'Ethical approval had been obtained for this study.'), false);
  assert.equal(safeRewrite('The findings were simulated and the association was uncertain.', 'The findings were simulated and the exposure caused the outcome.'), false);
});

test('long rewrites retain all original text, including oversized paragraphs and final sections', async () => {
  const oversized = 'Oversized document paragraph '.repeat(600);
  const text = ['An ordinary paragraph describes the synthetic study and the intended methods.', oversized, 'The final section describes future work and contains the final citation [99].'].join('\n\n');
  let n = 0;
  const out = await rewriteThrough(text, 'voice', { size: 1000, call: async (prompt) => { n++; return prompt.split('\n---\n').at(-1); } });
  assert.equal(out.text, text);
  assert.equal(n, 2);
  assert.equal(out.kept, 1);
});
