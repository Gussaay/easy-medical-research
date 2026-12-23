import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCommand, suggestCommands, cleanRecipe } from './commands.js';
import { itemKey, newItems, isDue, afterCheck, ledgerText } from './alerts.js';
import { aimsGaps, aimsText } from './specificAims.js';
import { splitComments, responseGaps, responseLetter } from './responseBuilder.js';
import { parseEdits, applyEdit } from './editAssist.js';
import { critique } from './team.js';

test('commands open the right page with the words filled in', () => {
  assert.equal(parseCommand('/lit-search zinc diarrhoea').to, '/literature?q=zinc%20diarrhoea');
  assert.equal(parseCommand('/extract').to, '/studies?at=extract&show=extract');
  assert.equal(parseCommand('/ask severe pneumonia').to, '/ask?mode=clinical&q=severe%20pneumonia');
  assert.equal(parseCommand('lit-search zinc'), null);
  assert.equal(parseCommand('/nothing here'), null);
  assert.ok(suggestCommands('/ex').some((c) => c.id === 'extract-data'));
  const r = cleanRecipe('Mine', '/alerts\nhello\n/screen');
  assert.deepEqual(r.steps, ['/alerts', '/screen']);
  assert.deepEqual(r.bad, ['hello']);
});

test('alerts: first check learns, later checks find only what is new', () => {
  const a = { id: 'x', topic: 'zinc' };
  const p1 = { doi: '10.1/A', title: 'A' };
  const p2 = { pmid: '22', title: 'B' };
  const first = afterCheck(a, { papers: [p1], trials: [] }, new Date('2026-12-01'));
  assert.equal(first.first, true);
  assert.equal(first.fresh.papers.length, 0);
  const second = afterCheck(first.alert, { papers: [p1, p2, { doi: 'https://doi.org/10.1/a' }], trials: [{ nctId: 'NCT1' }] }, new Date('2026-12-09'));
  assert.deepEqual(second.fresh.papers.map(itemKey), ['pmid:22']);
  assert.equal(second.fresh.trials.length, 1);
  assert.equal(second.alert.ledger.length, 2);
  assert.equal(second.alert.ledger[0].newPapers, 1);
  assert.ok(isDue(second.alert, new Date('2026-12-17').getTime()));
  assert.ok(!isDue(second.alert, new Date('2026-12-10').getTime()));
  assert.equal(newItems([p1, p1], []).length, 1);
  assert.match(ledgerText(second.alert), /1 new papers, 1 new trials/);
});

test('specific aims: gaps are named, empty parts never filled', () => {
  const gaps = aimsGaps({ problem: 'Pneumonia kills many children.' }, []);
  assert.ok(gaps.some((g) => /no number yet/.test(g)));
  assert.ok(gaps.some((g) => /at least one aim/.test(g)));
  const t = aimsText({ problem: 'P.', gap: 'G.', objective: 'To compare two regimens' }, [{ title: 'Compare cure rates', approach: '' }], 'Zinc');
  assert.match(t, /The objective of this study is to compare two regimens\./);
  assert.match(t, /Aim 1\. Compare cure rates\./);
  assert.ok(!/hypothesise/.test(t));
});

test('response builder splits comments and asks for reasons', () => {
  const pts = splitComments('Reviewer 1\n1. The sample size is small.\n2. Add the ethics number.\n\nReviewer 2:\n- Table 2 is unclear\nand too long.');
  assert.equal(pts.length, 3);
  assert.equal(pts[0].who, 'Reviewer 1');
  assert.equal(pts[2].who, 'Reviewer 2');
  assert.equal(pts[2].text, 'Table 2 is unclear and too long.');
  const gaps = responseGaps(pts, { c1: { state: 'notChanged', reply: 'No.' }, c2: { state: 'changed', reply: 'Added.' } });
  assert.ok(gaps.some((g) => /Point 1 is not changed/.test(g)));
  assert.ok(gaps.some((g) => /Point 2: say where/.test(g)));
  assert.ok(gaps.some((g) => /Point 3 has no decision/.test(g)));
  assert.match(responseLetter(pts, {}), /\[to be written\]/);
});

test('editing assistant keeps only safe edits', () => {
  const text = 'The childrens was treated with zinc 20 mg [3]. Result shows benefit (Ahmed, 2020).';
  const reply = [
    'The childrens was treated with zinc 20 mg [3]. >>> The children were treated with zinc 20 mg [3]. >>> grammar',
    'Result shows benefit (Ahmed, 2020). >>> Results showed a benefit (Ahmed, 2020) in 45% of cases. >>> clarity',
    'Result shows benefit (Ahmed, 2020). >>> Results showed a benefit. >>> clarity',
    'Not in text >>> Something >>> x',
  ].join('\n');
  const { ok, dropped } = parseEdits(reply, text);
  assert.equal(ok.length, 1);
  assert.equal(dropped.length, 2);
  assert.match(applyEdit(text, ok[0]), /^The children were treated/);
});

test('critic flags uncited sentences, unknown papers and loose numbers', () => {
  const papers = [{ title: 'Zinc trial', abstract: 'Zinc reduced diarrhoea duration by 12 hours in 300 children.' }];
  const good = critique('Zinc shortened diarrhoea by 12 hours [P1]. The papers do not answer dosing in newborns.', papers);
  assert.equal(good.ok, true);
  const bad = critique('Zinc cut deaths by 40% [P1]. It is cheap. Another study agrees [P3].', papers);
  assert.equal(bad.badNumbers, 1);
  assert.equal(bad.unsupported, 1);
  assert.equal(bad.unknownCites, 1);
});
