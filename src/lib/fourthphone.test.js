// The fourth list of the phone test (26 Dec 2026): a result written as not significant is not called
// significant, what was finished stays finished, a missing result comes with its table, its weight and its
// place in the discussion, and what the data file holds is not asked of the author. All texts are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { agreeWith, statCheck } from './publishing2.js';
import { crossTab } from './analysisplus.js';
import { runAll } from './analysisplus.js';
import { correctionFor, pValueFlags, significanceCorrections } from './resultscheck.js';
import { missingResults, names, nextTable, reportsTest } from './missingresults.js';
import { alreadyWritten, itemDraft, mainEstimate, participants } from './itemdrafts.js';
import { applyFix, docText, newDoc } from './tracked.js';
import { keepCitations } from './citekeep.js';
import { citationAudit, citeKey } from './verifier.js';
import { settleClaims } from './settled.js';
import { oneCheck } from './onecheck.js';
import { analyseManuscript } from './manuscript.js';
import { lookFirst, readyToAdd } from './addfinding.js';
import { nextTask } from './homefacts.js';
import { lastPlace } from './lastplace.js';
import { chapterChecks } from './chapters.js';
import { writeItems } from './itemwrite.js';
import { chiSquare } from './stats.js';

test('a result said not to be significant is never read as significant, whatever stands between the words', () => {
  for (const s of [
    'This association was not statistically significant (p = 0.23).',
    'There was no clear or statistically significant difference between the groups (p = 0.37).',
    'The difference did not reach statistical significance (p = 0.08).',
    'The change was statistically insignificant (p = 0.61).',
    'The groups were similar, without any significant difference (p = 0.44).',
    "Sex wasn't significantly linked to growth (p = 0.5).",
    'Vaccination was significant (p = 0.01) while sex was not significant (p = 0.4).',
  ]) assert.deepEqual(statCheck(s), [], s);
});
test('real contradictions are still found, each with wording that agrees with the p value', () => {
  const [a] = statCheck('The difference in weight was statistically significant (p = 0.23).');
  assert.match(a.problem, /Called significant but p = 0\.23/);
  assert.equal(agreeWith(a.sentence, a.says), 'The difference in weight was not statistically significant (p = 0.23).');
  const [b] = statCheck('The difference was not significant (p = 0.003).');
  assert.match(b.problem, /Called not significant/);
  assert.equal(agreeWith(b.sentence, b.says), 'The difference was significant (p = 0.003).');
  assert.equal(agreeWith('There was a significant rise (p = 0.3).', 'significant'), 'There was no significant rise (p = 0.3).');
  assert.equal(statCheck('Tea was linked to anaemia (p = 0.000).').length, 1);
});

// 60 children, anaemia the outcome, two columns that share all their words but the month.
const child = (i) => {
  const ill = i < 24;
  return { id: `c${i}`, values: {
    anaemia: ill ? 'anaemia' : 'no anaemia',
    teajan: i % 12 === 0 ? 'low tea' : 'high tea', teafeb: i % 12 === 0 || i === 5 ? 'low tea' : 'high tea',
    sex: i % 2 ? 'male' : 'female', age: 10 + (i % 20), iron: ill ? 5 + (i % 5) / 10 : 8 + (i % 5) / 10,
    zinc: 60 + (i * 7) % 13,
  } };
};
const field = (name, label, type, options = []) => ({ name, label, type, options });
const DATA = { id: 'd', name: 'd', fields: [
  field('anaemia', 'diagnosis of anaemia', 'choice', ['no anaemia', 'anaemia']),
  field('teajan', 'adequacy of tea on 1 january', 'choice', ['low tea', 'high tea']), field('teafeb', 'adequacy of tea on 1 february', 'choice', ['low tea', 'high tea']),
  field('sex', 'sex', 'choice', ['female', 'male']), field('age', 'age in months', 'number'), field('iron', 'iron intake', 'number'), field('zinc', 'zinc level', 'number'),
], records: Array.from({ length: 60 }, (_, i) => child(i)) };

test('a table is judged by the test of its own two variables, not of two that share their words', () => {
  const p = chiSquare(crossTab(DATA, 'teajan', 'teafeb').table).p;
  assert.ok(p < 0.001);
  const text = `The association between adequacy of tea and anaemia is shown in Table 3 (p = ${Math.max(p, 0.001).toFixed(3)}).`;
  const plan = [{ step: 'January x February', run: { test: 'categorical', a: 'teajan', b: 'teafeb' } }];
  assert.deepEqual(pValueFlags(text, DATA.fields, DATA.records, plan), []);
});
test('a correction belongs to the same variable and the same outcome', () => {
  const list = [{ vars: ['teajan'], outcome: 'anaemia', sentence: 'x' }];
  assert.equal(correctionFor(list, ['teajan', 'teafeb']), undefined);
  assert.equal(correctionFor(list, ['teajan', 'anaemia']), list[0]);
  const rows = [{ field: { name: 'teajan', label: 'tea' }, p: 0.4, holmP: 1, spec: {} }];
  assert.deepEqual(significanceCorrections(rows, [{ vars: ['teajan', 'teafeb'], chiP: 0.001, written: '0.001' }], null, 'anaemia'), []);
});

const LONG = (s, n) => Array.from({ length: n }, () => s).join(' ');
const PAPER = `Anaemia among infants in a children's home

Abstract
${LONG('Anaemia is common among infants in institutions and its causes are seldom measured with care.', 8)}

Introduction
${LONG('Anaemia is common among infants in institutions and its causes are seldom measured with care.', 12)}

Objectives
To determine the factors associated with anaemia among infants.

Methods
This was a cross-sectional study done at one home.

Results
The association between sex and anaemia was not statistically significant (p = 1.000).
Table 1: Zinc level and anaemia
| Zinc | mean | P value |
| all | 66 | 0.900 |

Discussion
Anaemia was frequent in this home. Iron intake was low in many infants.

Conclusion
Anaemia was frequent.

References
1. Alder B. Tea and iron. J Tea. 2015;1:1-9.
`;
const all = runAll(DATA, 'anaemia', {});
const tests = { outcome: 'anaemia', rows: all.rows, skipped: all.skipped.map((s) => s.field.name) };

test('only results that are really missing are listed, with their weight for this paper', () => {
  const results = PAPER.split('Results\n')[1].split('\nDiscussion')[0];
  const list = missingResults({ dataset: DATA, rows: all.rows, skipped: tests.skipped, outcome: 'anaemia', text: PAPER, results, sections: { objectives: 'To determine the factors associated with anaemia among infants.', discussion: 'Iron intake was low in many infants.' } });
  const ids = list.flatMap((x) => x.fields);
  assert.ok(!ids.includes('sex') && !ids.includes('zinc'), ids.join()); // one is in a sentence, one in a table
  const age = list.find((x) => x.fields.includes('age'));
  assert.ok(age.asked);
  assert.match(age.why[0], /^Important/);
  assert.match(age.sentence, /mean age in months|median age in months/);
  assert.match(age.sentence, /p [=<] /);
  assert.match(age.discuss, /no clear association between age in months and diagnosis of anaemia/);
  assert.match(age.advise[0], /Do not base a recommendation/);
  assert.ok(age.rows[0].startsWith('| Variable |') && age.rows.length === 2);
  assert.match(age.caption, /^Table 2: /);
});
test('a paper that names the variable another way is not told it is missing', () => {
  const b = field('d', 'diagnosis of FTT', 'choice');
  assert.ok(names('Table 4: gender and failure to thrive', field('s', 'sex', 'choice')));
  assert.ok(reportsTest('Table 4: gender and failure to thrive\n| sex | n | P value |\n| male | 3 | 0.4 |', field('s', 'sex', 'choice'), b));
  assert.ok(!reportsTest('Failure to thrive was found in 40%.', field('w', 'weight', 'number'), b));
  assert.ok(!names('weight on 2 February', field('w', 'weight at 15 january', 'number')));
  assert.equal(nextTable('see Table 3 and table (12).'), 13);
});
test('a result goes in as its sentence, its table and its line in the discussion, numbered after the last table', () => {
  const doc = newDoc(PAPER.replace('Table 1:', 'Table 4:'));
  const fix = { kind: 'result', section: 'results', table: 2, text: 'Age did not differ. The figures are shown in Table 2.', caption: 'Table 2: Age and anaemia', rows: ['| Variable | a | b |', '| Age | 1 | 2 |'], note: '', discuss: 'Age did not differ (Table 2).' };
  const text = docText(applyFix(doc, fix).doc);
  const [res, dis] = [text.split('Discussion')[0], text.split('Discussion')[1]];
  assert.ok(res.includes('shown in Table 5.') && /Table 5: Age and anaemia\s+\| Variable \| a \| b \|\s+\| Age \| 1 \| 2 \|/.test(res), res.slice(-300));
  assert.ok(dis.split('Conclusion')[0].includes('Age did not differ (Table 5).'));
  assert.ok(!docText(applyFix(doc, { ...fix, discuss: '' }).doc).split('Discussion')[1].includes('Age did not differ'));
});
test('results that no objective asks for are offered and never counted as left', () => {
  const c = oneCheck({ text: PAPER.replace('To determine the factors associated with anaemia among infants.', 'To describe the prevalence of anaemia among infants.'), dataset: DATA, tests });
  const line = c.lines.find((l) => l.id === 'results');
  const more = line.findings.filter((f) => f.kind === 'add-result' && f.optional);
  assert.ok(more.length > 0);
  assert.equal(line.open, line.findings.filter((f) => !f.left && !f.optional).length);
  assert.ok(more.every((f) => f.fix && !readyToAdd(f) && !lookFirst(f)));
});
test('every finding about the results has words ready, or a sentence to edit', () => {
  const c = oneCheck({ text: PAPER.replace('was not statistically significant (p = 1.000)', 'was statistically significant (p = 1.000)').replace('(p = 1.000)', '(p = 0.900)'), dataset: DATA, tests });
  const said = c.findings.find((f) => f.kind === 'p-wording');
  assert.match(said.fix.text, /was not statistically significant/);
  for (const f of c.lines.find((l) => l.id === 'results').findings) assert.ok(f.fix || f.options || f.quote || f.tool, f.id);
});

test('who took part is filled from the data file; only what it cannot tell stays in brackets', () => {
  const who = participants(DATA);
  assert.deepEqual([who.n, who.sex], [60, '30 (50%) were male']);
  assert.match(who.age, /^the mean age was 19\.5 months \(SD /);
  const as = (n) => itemDraft({ n, en: 'x', section: 'results' }, { dataset: DATA, outcome: 'anaemia' });
  assert.equal(as('14').text, `Of the 60 participants, ${who.sex}; ${who.age}.`);
  assert.match(as('13').text, /60 were included/);
  assert.equal(mainEstimate(DATA, 'anaemia'), 'Anaemia was found in 24 of 60 participants (40%; 95% CI 28.6% to 52.6%).');
  assert.equal(as('17').options.length, 2);
  assert.match(itemDraft({ n: '14', en: 'x', section: 'results' }, {}).text, /\[/);
});
test('an abstract or a background that is written is not asked for again', () => {
  assert.ok(alreadyWritten({ n: '1b' }, { abstract: LONG('word', 90) }));
  assert.ok(!alreadyWritten({ n: '1b' }, { abstract: 'Short.' }));
  assert.ok(alreadyWritten({ n: 2 }, { introduction: LONG('word', 130) }));
  const ch = chapterChecks('introduction', `Introduction\n${LONG('Anaemia is a common problem in institutions.', 40)}\n\nRationale\n${LONG('Local figures are needed by the ministry.', 5)}\n\nMethods\nA study.`);
  assert.ok(ch.items.find((i) => i.id === 'background').ok && ch.items.find((i) => i.id === 'rationale').ok);
});
test('each reporting item is a finding of its own with words to add', () => {
  const c = oneCheck({ text: PAPER, dataset: DATA, tests });
  const items = c.findings.filter((f) => f.kind === 'item');
  assert.ok(items.length > 2 && items.every((f) => f.fix?.text || f.options));
  assert.ok(!c.findings.some((f) => f.id.startsWith('checklist:')));
  assert.ok(!items.some((f) => /STROBE (1b|2)\)/.test(f.en)));
});
test('items written from the paper keep what it does not say in brackets, and only the items asked for', async () => {
  const out = await writeItems([{ key: 'a', en: 'Bias', section: 'methods' }], PAPER, 'STROBE', undefined, async () => '{"items":[{"n":"a","text":"Two people measured [what]."},{"n":"z","text":"No."}]}');
  assert.deepEqual(Object.keys(out), ['a']);
});

test('a suggestion never shortens a source named by its authors, or drops it', () => {
  const now = 'Growth was stable (Brook, Stone, Committee on Growth & Hill, 2005).';
  assert.equal(keepCitations(now, 'Growth remained stable (Brook et al., 2005).'), 'Growth remained stable (Brook, Stone, Committee on Growth & Hill, 2005).');
  assert.equal(keepCitations(now, 'Growth remained stable.'), null);
  assert.equal(keepCitations('Growth was stable.', 'Growth remained stable (Brook et al., 2005).'), null);
});
test('a long list of authors is a citation from the start, and its entry counts as cited', () => {
  const list = '1. Alder B. Tea. J Tea. 2015;1:1-9.\n2. Brook C, Stone D. Growth. J Grow. 2005;2:1-9.';
  const kinds = (t) => citationAudit(t, list).findings.map((f) => `${f.kind}:${f.n ?? f.detail}`);
  assert.deepEqual(kinds('Tea is common [1]. Growth was stable (Brook, Stone & Hill, 2005).'), []);
  assert.equal(kinds('Tea is common [1]. Growth was stable (Reed, Stone & Hill, 2005).').length, 2);
  assert.deepEqual(kinds('Tea is common [1] (Table 3, 2005). Growth [2].'), []);
});
test('one citation problem can be left, and stays left when its number changes', () => {
  const f = { kind: 'listed-not-cited', n: 4, detail: 'Reference 4 is never cited in the text' };
  assert.equal(citeKey(f, '4. Alder B. Tea.'), citeKey({ ...f, n: 9 }, '9. Alder B. Tea.'));
  const text = PAPER;
  const before = oneCheck({ text }).findings.find((x) => x.id === 'gap:cite-audit');
  assert.ok(before);
  const keys = Object.fromEntries(citationAudit(text.split('References')[0], '1. Alder B. Tea and iron. J Tea. 2015;1:1-9.').findings.map((x) => [citeKey(x, '1. Alder B. Tea and iron. J Tea. 2015;1:1-9.'), 1]));
  assert.ok(Object.keys(keys).length);
});

test('a sentence that was left, or never needed a source, does not come back with a new wording', () => {
  const keyOf = (s) => `claim:${s.length}`;
  const p = { id: 'p', o: 'Many infants in homes are said to be anaemic in the first year.', t: 'Many infants in homes are reported to be anaemic during the first year.' };
  const f = { id: 'claim:x', quote: p.t };
  const go = (left, needed) => settleClaims([f], { doc: { paras: [p] }, left, keyOf, neededBefore: () => needed });
  assert.equal(go({}, []).length, 0); // it needed none as it came in
  assert.ok(!go({}, [p.o])[0].settled); // it did, and still does
  assert.ok(go({ [keyOf(p.o)]: 1 }, [p.o])[0].settled); // it was left under its old wording
  assert.ok(go({ 'claim:z': { at: 1, words: 'Many infants in homes are reported to be anaemic in the first year.' } }, [p.o])[0].settled);
  const lost = { ...p, o: 'Many infants in homes are said to be anaemic in the first year [3].' };
  assert.equal(settleClaims([f], { doc: { paras: [lost] }, keyOf, neededBefore: () => [] }).length, 1); // a citation was taken out: it is needed now
});

test('"Carry on" opens the page that was open last', () => {
  const x = { id: 7, name: 'Tea', pathway: 'enhance', study: '', guide: { start: 'draft', log: [] }, manuscript: { analysis: { design: null } } };
  const plain = nextTask(x, null, null, null);
  const at = plain.to.match(/stage=(\w+)/)?.[1];
  assert.ok(at, plain.to);
  const back = nextTask(x, null, null, { stage: at, page: 'writing', at: 1 });
  assert.equal(back.to, `/project/7?stage=${at}&page=writing`);
  assert.equal(back.en, 'Writing');
  assert.equal(lastPlace({ 7: { stage: 'write', at: 0 } }, 7, 90 * 86400000), null);
});

test('text copied from a PDF is joined into sentences; one paragraph a line stays', async () => {
  const { printedLines } = await import('./tracked.js');
  const pdf = Array.from({ length: 15 }, () => 'The children were asked about the lessons that they had in\nthe last term, and the teachers wrote down the answers on a\nform that was read again later.').join('\n');
  assert.equal(printedLines(pdf), true);
  assert.equal(printedLines(Array.from({ length: 30 }, () => 'The children were asked about the lessons of the last term.').join('\n')), false);
});

test('the outcome is what the objective asks the factors of, not the first name in the title', async () => {
  const { guessOutcome } = await import('./analysissuggest.js');
  const field = (name, label, options) => ({ name, label, options, type: 'choice' });
  const ds = { fields: [field('lessons', 'hand washing lessons', ['no lessons', 'weekly lessons']), field('absent', 'long absence from school', ['long absence', 'short absence'])], records: Array.from({ length: 8 }, (_, i) => ({ values: { lessons: i % 2 ? 'no lessons' : 'weekly lessons', absent: i % 3 ? 'long absence' : 'short absence' } })) };
  assert.equal(guessOutcome(ds, 'Hand washing lessons and school absence\nAbstract\nChildren miss school.\n\nIntroduction\nLessons are given weekly. The objective of this study was to determine the factors associated with absence from school among children.'), 'absent');
});
