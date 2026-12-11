import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newDoc } from './tracked.js';
import { checkAssume, checkFollow, checkRef, checkWeak, cites, citingSentences, focusText, keyReferences, panelItems, quoteAt, recordMarkdown, weakPrompt, followPrompt } from './panel.js';

const PAPER = [
  'Danger signs among mothers in Khartoum',
  'Abstract',
  'Mothers often miss newborn danger signs and this delays care for sick newborns in Sudan.',
  'INTRODUCTION',
  'Neonatal deaths remain high in Sudan [1]. Late care seeking is the main driver of these deaths [1,2]. Knowledge of danger signs is low in East Africa [3].',
  'Education alone improves care seeking within weeks [2].',
  'METHODS',
  'This was a descriptive cross-sectional study of 300 mothers in one hospital in Omdurman in 2023.',
  'RESULTS',
  'Of the 300 mothers, 120 (40%) knew three or more danger signs.',
  'DISCUSSION',
  'Our findings show that mothers across Sudan lack knowledge, in line with earlier work [3]. Education programmes will therefore cut neonatal deaths [2].',
  'REFERENCES',
  '1. Ali A, Musa B. Neonatal mortality in Sudan. Lancet. 2020;1:1-5.',
  '2. Omer K. Education and care seeking. BMJ. 2019;2:2-9.',
  '3. Smith J. Danger signs in East Africa. PLoS One. 2018;3:3-4.',
].join('\n');
const doc = () => newDoc(PAPER, { lines: true });
const REFS = [
  { number: 1, raw: 'Ali A, Musa B. Neonatal mortality in Sudan. Lancet. 2020;1:1-5.' },
  { number: 2, raw: 'Omer K. Education and care seeking. BMJ. 2019;2:2-9.' },
  { number: 3, raw: 'Smith J. Danger signs in East Africa. PLoS One. 2018;3:3-4.' },
];

test('citations are found by number, ranges included, but not counts like (40%)', () => {
  assert.equal(cites('Late care seeking drives deaths [1,2].', REFS[1]), true);
  assert.equal(cites('Several studies agree [1-3].', REFS[1]), true);
  assert.equal(cites('Of these, 120 (40%) knew.', { number: 40 }), false);
  assert.equal(cites('As Omer showed in 2019, education helps.', REFS[1], false), true);
});

test('the key papers are the ones the draft cites most, each with its sentences', () => {
  const text = PAPER;
  const key = keyReferences(text, REFS, 5);
  assert.deepEqual(key.map((k) => k.ref.number), [2, 1, 3]);
  assert.ok(cites('Deaths remain high in Sudan [1].', REFS[0]));
  assert.equal(key[0].count, 3);
  assert.ok(citingSentences(text, REFS[2]).every((s) => /\[3\]/.test(s)));
});

test('the panel reads the main parts of the paper, cut to fit, and leaves out the references', () => {
  const text = focusText(doc(), ['abstract', 'introduction', 'methods', 'results', 'discussion'], 100000);
  assert.match(text, /cross-sectional study of 300 mothers/);
  assert.doesNotMatch(text, /PLoS One/);
  const short = focusText(doc(), ['introduction', 'discussion'], 300);
  assert.ok(short.length < 1500);
});

test('weak points keep their question; a quote not in the paper is dropped, one that is points to its paragraph', () => {
  const d = doc();
  const text = focusText(d, ['abstract', 'introduction', 'methods', 'results', 'discussion'], 100000);
  const reply = JSON.stringify({ points: [
    { quote: 'mothers across Sudan lack knowledge', weakness: 'One hospital cannot speak for all of Sudan.', attack: 'The examiner starts with generalisability.', question: 'How can a single Omdurman hospital tell you about mothers across Sudan' },
    { quote: 'words that are not in the paper at all', weakness: 'Causal claim from a survey.', attack: 'x', question: 'What in a cross-sectional design shows that education cuts deaths?' },
    { quote: '', weakness: '', question: 'empty weakness is dropped?' },
  ] });
  const items = checkWeak(`\`\`\`json\n${reply}\n\`\`\``, text, d);
  assert.equal(items.length, 2);
  assert.ok(items[0].paraId);
  assert.match(items[0].thread[0].text, /\?$/);
  assert.equal(items[1].quote, '');
  assert.equal(items[0].state, 'open');
  assert.equal(checkWeak('no json here', text), null);
  assert.match(weakPrompt({ text: 'x', language: 'Arabic' }), /Do NOT rewrite/);
});

test('a paper check keeps quotes only from the sentences that cite it', () => {
  const sentences = citingSentences(PAPER, REFS[1]);
  const out = checkRef({ verdict: 'faithful', summary: 'Overstated.', issues: [
    { quote: 'Education programmes will therefore cut neonatal deaths', problem: 'overstates', paper_says: 'The trial measured care seeking, not deaths.', question: 'Where does Omer report deaths?' },
  ] }, sentences, REFS[1]);
  assert.equal(out.verdict, 'issues');
  assert.equal(out.items[0].kind, 'overstates');
  assert.equal(out.items[0].ref, 2);
  assert.ok(out.items[0].quote);
});

test('assumptions and the methods critic come back as separate kinds; follow-ups never carry an answer', () => {
  const items = checkAssume({ assumptions: [{ quote: '', assumption: 'Hospital mothers are like all mothers.', why: 'Home births are missed.', question: 'Who is missing from your sample?' }], critic: [{ point: 'Knowledge is not behaviour.', question: 'What tells you knowledge leads to care seeking?' }] }, PAPER);
  assert.deepEqual(items.map((i) => i.kind), ['assumption', 'critic']);
  assert.deepEqual(checkFollow({ holds: true, note: 'This holds.', question: 'ignored' }), { holds: true, note: 'This holds.', question: '' });
  assert.equal(checkFollow({ holds: false, note: 'No source yet', question: 'Which source shows it' }).question, 'Which source shows it?');
  const p = followPrompt({ item: { head: 'h', thread: [{ role: 'q', text: 'Why?' }] }, answer: 'Because.' });
  assert.match(p, /do NOT write the answer/i);
});

test('the record has every question and only the author\'s own answers, with their time', () => {
  const panel = {
    at: Date.UTC(2026, 11, 11, 20, 0),
    weak: { items: [{ id: 'weak#0', head: 'One hospital.', detail: '', quote: 'across Sudan', state: 'holds', thread: [
      { role: 'q', text: 'How can one hospital speak for Sudan?' },
      { role: 'a', text: 'I say so in the limitations and changed the claim.', at: Date.UTC(2026, 11, 11, 20, 5) },
      { role: 'n', text: 'This holds.' },
    ] }] },
    refs: { papers: [{ number: 2, title: 'Education and care seeking', state: 'done', verdict: 'faithful', items: [] }] },
    assume: { items: [] },
  };
  assert.equal(panelItems(panel).length, 1);
  const md = recordMarkdown(panel, { title: 'My thesis' });
  assert.match(md, /Author answers \(2026-12-11 20:05\): I say so/);
  assert.match(md, /Panel asks: How can one hospital/);
  assert.match(md, /did not write or suggest any answer/);
  assert.match(md, /reports this paper fairly/);
  assert.match(recordMarkdown(panel, { ar: true }), /سجل لجنة المناقشة/);
});

test('a quote finds its paragraph', () => {
  const d = doc();
  assert.ok(quoteAt(d, 'This was a descriptive cross-sectional study'));
  assert.equal(quoteAt(d, 'short'), '');
});
