// The second set of the report on 1.0.224: N6, B1, B2, B5, E4, N8, N10, P3, P5, P7. Made-up text only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { asDone, gapOnce, standAlone } from './asdone.js';
import { consentForm, freeTool, keepAnalysis, nearestFirst, newProposal, openStep, setFields, staleAnalysis, withChain } from './proposalchain.js';
import { ruleFlags } from './proposalclaims.js';
import { innerNote } from './analysisplus.js';
import { seedPaper } from './paperseed.js';
import { suggestPlan } from './quality.js';

const start = (extra = {}) => {
  let p = withChain(newProposal({ id: 'p', projectId: 'x', title: 't' }));
  p = setFields(p, { P: 'school pupils', I: 'a breakfast', C: 'no breakfast', O: 'attention score', design: 'cross', setting: 'One town, 2025', ...extra }, []);
  for (const s of ['design', 'sample', 'measures', 'plan']) p = openStep(p, s, []);
  return p;
};

test('N6: words written before a role changed are noticed, and the new ones are ready', () => {
  let p = start();
  const vars = [{ name: 'Attention score', role: 'outcome', type: 'number' }, { name: 'Breakfast', role: 'exposure', type: 'yesno' }, { name: 'Age', role: 'confounder', type: 'number' }, { name: 'Sleep hours', role: 'background', type: 'number' }];
  p = setFields(p, { vars, analysis: 'My own model, adjusted for age.', weak: 'My own limits: age.' }, []);
  assert.deepEqual(staleAnalysis(p), {});
  p = setFields(p, { vars: vars.map((x) => (x.name === 'Sleep hours' ? { ...x, role: 'confounder' } : x)) }, []);
  assert.equal(p.chain.f.analysis, 'My own model, adjusted for age.');
  const s = staleAnalysis(p);
  assert.match(s.analysis, /sleep hours/i); assert.match(s.weak, /sleep hours/i);
  assert.deepEqual(staleAnalysis(setFields(p, s, [])), {});
  const kept = keepAnalysis(p, []);
  assert.deepEqual(staleAnalysis(kept), {});
  assert.equal(kept.chain.f.analysis, 'My own model, adjusted for age.');
  // Another change asks again.
  assert.ok(staleAnalysis(setFields(kept, { vars: kept.chain.f.vars.map((x) => (x.name === 'Age' ? { ...x, role: 'background' } : x)) }, [])).analysis);
});
test('N6: a text the app wrote follows by itself, with nothing to ask', () => {
  let p = start();
  p = setFields(p, { vars: [...p.chain.f.vars, { name: 'Family income', role: 'confounder', type: 'number' }] }, []);
  assert.deepEqual(staleAnalysis(p), {});
  assert.match(p.chain.f.analysis, /family income/i);
});
test('B1: what the papers leave open is said once, in the gap', () => {
  const [why, known, gap] = gapOnce(['Pupils often miss breakfast. None of these papers measured attention in small towns.', 'Two trials found a gain. None of these papers measured attention in small towns.', 'None of these papers measured attention in small towns (Hale, 2020).']);
  assert.equal(why, 'Pupils often miss breakfast.'); assert.equal(known, 'Two trials found a gain.'); assert.match(gap, /^None of these papers/);
  assert.equal(standAlone('None of these papers measured it.'), 'None of the studies we found measured it.');
});
test('B2: a plan is told as done only by its tense', () => {
  assert.equal(asDone('Trained observers will watch each visit and fill in a checklist.'), 'Trained observers watched each visit and filled in a checklist.');
  assert.equal(asDone('The main outcome, attention, will be compared.'), 'The main outcome, attention, was compared.');
  assert.equal(asDone('Refusals will be counted, and age will not be asked.'), 'Refusals were counted, and age was not asked.');
  assert.equal(asDone('## Who will take part\n[Say who will do it]'), '## Who will take part\n[Say who will do it]');
});
test('B5: a country is not its neighbour, and enough papers on every subject leave out the rest', () => {
  const t = (title) => ({ title, abstract: '' });
  const names = [['malaria'], ['Sudan']];
  const got = nearestFirst([t('Malaria in South Sudan'), t('Malaria nets in Sudan'), t('Sudan malaria survey'), t('Floods in Sudan'), t('Severe malaria, eastern Sudan')], names).map((x) => x.title);
  assert.equal(got.length, 5); assert.ok(got.indexOf('Malaria in South Sudan') > 1);
  assert.deepEqual(nearestFirst([t('Malaria in South Sudan'), t('Malaria in Kenya')], [['South Sudan']]).map((x) => x.title)[0], 'Malaria in South Sudan');
});
test('E4: a gap that is claimed with no source is flagged', () => {
  const kinds = (t) => ruleFlags(t, { papers: [] }).map((x) => x.kind);
  assert.deepEqual(kinds('There is a critical gap in school feeding research.'), ['nostudy']);
  assert.deepEqual(kinds('How long the gain lasts remains unclear.'), ['nostudy']);
  assert.deepEqual(kinds('There was a clear gap between the two schools.'), []);
});
test('N8: the consent form speaks to the reader, not to the committee', () => {
  const p = setFields(start({ P: 'health workers in clinics' }), { collect: 'Two trained observers will use a structured IMNCI checklist adapted from the DHS service provision assessment while observing consultations.' }, []);
  const text = JSON.stringify(consentForm(p, 'worker'));
  assert.doesNotMatch(text, /structured IMNCI|service provision/); assert.match(text, /A trained person will watch/);
});
test('N10: free software needs no licence in the budget', () => {
  assert.equal(freeTool({ analysis: 'The analysis will be done in R.' }), true);
  assert.equal(freeTool({ analysis: 'The analysis will be done in Stata.' }), false);
  assert.equal(freeTool({ analysis: 'The groups will be compared.' }), false);
});
const data = () => ({ id: 'd', fields: [{ name: 'centre_id', label: 'Centre ID', type: 'text' }, { name: 'worker_id', label: 'Worker ID', type: 'text' }, { name: 'ok', label: 'Correct', type: 'text' }],
  records: Array.from({ length: 80 }, (_, i) => ({ id: `r${i}`, values: { centre_id: `C${i % 10}`, worker_id: `W${i % 20}`, ok: i % 3 ? 'yes' : 'no' } })) });
test('P3: the worker inside the centre is covered by the centre, and the reader is told', () => {
  assert.match(innerNote(data(), 'centre_id'), /centres.*also covers/);
  const crossed = data(); crossed.records.forEach((r, i) => { r.values.worker_id = `W${i % 7}`; });
  assert.equal(innerNote(crossed, 'centre_id'), '');
});
test('P5: what defines the outcome, and its parts among themselves, are not tested', () => {
  const field = (name) => ({ name, label: name.replace(/_/g, ' '), type: 'yesno' });
  const yn = (x) => (x ? 'yes' : 'no');
  const records = Array.from({ length: 120 }, (_, i) => { const a = i % 5 > 0; const b = (i * 7) % 11 > 1; const c = i % 7 > 2; return { id: `r${i}`, values: { correct_assessment: yn(a), correct_treatment: yn(b), all_correct: yn(a && b), same_again: yn(a && b), visited: yn(c) } }; });
  const fields = ['correct_assessment', 'correct_treatment', 'all_correct', 'same_again', 'visited'].map(field);
  const pairs = suggestPlan(fields, records, 'all_correct', { about: 'correct assessment and treatment' }).filter((s) => s.run?.test === 'categorical' || s.run?.test === 'chi').map((s) => [s.run.a, s.run.b].sort().join('+'));
  assert.ok(!pairs.includes('all_correct+same_again') && !pairs.includes('correct_assessment+correct_treatment') && !pairs.includes('all_correct+correct_assessment'), pairs.join(' '));
  assert.ok(pairs.includes('all_correct+visited'), pairs.join(' '));
  assert.equal(suggestPlan(fields, records).filter((s) => s.run?.b).length >= pairs.length, true);
});
test('B2: with data the draft paper has one analysis, in the past, and never claims the ethics approval', () => {
  const ds = { id: 'd', name: 'x', fields: [{ name: 'school_id', label: 'School ID', type: 'text' }, { name: 'attention', label: 'Attention good', type: 'yesno' }, { name: 'breakfast', label: 'Breakfast', type: 'yesno' }],
    records: Array.from({ length: 90 }, (_, i) => ({ id: `r${i}`, values: { school_id: `S${i % 9}`, attention: i % 3 ? 'yes' : 'no', breakfast: i % 2 ? 'yes' : 'no' } })) };
  const p = setFields(start(), { collect: 'Trained observers will watch each class and fill in a checklist.' }, []);
  const body = (s, t) => s.chapters.find((c) => c.title === t).body;
  const done = seedPaper({ proposal: p, dataset: ds, roles: { outcome: 'attention', exposure: 'breakfast', cluster: 'school_id', adjust: [] } });
  const m = body(done, 'Methods');
  assert.equal(m.match(/^## Analysis$/gm).length, 1);
  const [plan, ethics] = m.split('## Ethics');
  assert.doesNotMatch(plan, /\bwill\b/); assert.match(ethics, /will be submitted/); assert.match(ethics, /\[Say what was done/);
  // The limitation says what the analysis allowed for, not what the plan named.
  assert.match(body(done, 'Discussion'), /The main test was not adjusted for other causes\./);
  assert.match(body(seedPaper({ proposal: p }), 'Methods'), /\bwill\b/);
});
test('a thesis draft gives the justification, the question and the objectives their headings in the introduction', () => {
  const p = setFields(start(), { why: 'Pupils miss breakfast.', gap: 'None of these papers looked at small towns.', question: 'Does breakfast help attention?', general: 'To measure attention', aims: ['To compare attention with and without breakfast'] }, []);
  const intro = seedPaper({ proposal: p, layout: 'thesis' }).chapters[0].body;
  assert.deepEqual(intro.match(/^## .+$/gm), ['## Justification', '## Research question', '## Objectives']);
  assert.match(intro, /1\. To compare attention/);
  assert.doesNotMatch(seedPaper({ proposal: p, layout: 'article' }).chapters[0].body, /^## /m);
});
