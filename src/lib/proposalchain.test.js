import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  after, aimsPage, blanksIn, builtOn, chainState, confirmStep, consentForm, dataForm, followSteps, fullProposal, needs, newProposal, openPoints,
  openStep, ownSections, papersOf, readSuggestion, redraft, sectionsFrom, setFields, settle, stepPrompt, stepsOf, suggestDesign, withChain, staleWords,
} from './proposalchain.js';
import { blocksOf } from './docPdf.js';
import { markdownToDocx, withTables } from './docx.js';
import { unzipSync, strFromU8 } from 'fflate';

// A timeline never starts before today, so these studies of 2027 are read in December 2026.
mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 24, 12) });

const papers = [1, 2, 3].map((i) => ({ id: `r${i}`, projectId: 'p1', title: `Paper ${i}`, authors: [{ family: `A${i}` }], year: 2020 + i, abstract: 'x' }));
const start = (templateId = 'thesis') => openStep(withChain(newProposal({ id: 'q', templateId, projectId: 'p1', now: Date.UTC(2027, 0, 4) })), 'idea');
const zinc = { P: 'Children under five with acute diarrhoea', I: 'Zinc', C: 'no zinc', O: 'duration of diarrhoea' };

/** Walks the whole chain the way a person does, giving only what the app cannot know. */
function walk(p, own = {}) {
  let x = p;
  const seen = [];
  for (const step of stepsOf(x)) {
    if (step.id === 'document') break;
    x = openStep(x, step.id, papers);
    if (own[step.id]) x = setFields(x, own[step.id], papers);
    if (step.id === 'sample') x = settle({ ...x, sampleSizeText: 'Sample size: 294 per group, 588 total.' }, papers);
    assert.deepEqual(needs(step.id, x, papers), [], `${step.id} has what it needs`);
    x = confirmStep(x, step.id, papers);
    seen.push(step.id);
  }
  return { x, seen };
}
const OWN = {
  idea: { idea: 'Does zinc help children with diarrhoea?', why: 'Diarrhoea is common here.' }, question: zinc, known: { known: 'Zinc shortens diarrhoea in some trials [1].' },
  gap: { gap: 'No trial has been done in Kassala.' }, design: { setting: 'Kassala Teaching Hospital', given: 'Zinc 20 mg once a day for 10 days.' }, aims: { benefit: 'Clinicians will know whether to give it.' },
};

test('Each step starts from the one before it, and the last one is a full document', () => {
  const { x } = walk(start(), OWN);
  const f = x.chain.f;
  assert.equal(f.question, 'Among children under five with acute diarrhoea, does zinc, compared with no zinc, change duration of diarrhoea?');
  assert.equal(f.title, 'Zinc and duration of diarrhoea among children under five with acute diarrhoea');
  assert.equal(f.search, 'Zinc AND diarrhoea', 'two short concepts, not the whole question');
  assert.match(f.general, /^To find out whether zinc, compared with no zinc, changes duration of diarrhoea/);
  assert.equal(f.design, 'rct');
  assert.match(f.sampling, /at random/);
  assert.equal(f.vars[0].type, 'number');
  assert.match(f.analysis, /t test/);
  assert.match(f.analysis, /intention to treat/);
  assert.match(f.ethics, /guardian/);
  const st = chainState(x, papers);
  assert.deepEqual([st.all, st.next, st.done, st.total], [true, 'document', 9, 9]);
  const doc = fullProposal(x, ['Ref one', 'Ref two'], { now: Date.UTC(2027, 0, 4) });
  for (const want of ['Summary', 'Research gap', 'Literature review', 'Methodology', 'Ethical considerations', 'Timeline', 'References', 'Appendix A', 'Appendix B', 'Kassala Teaching Hospital', '588 total', 'Zinc 20 mg']) assert.ok(doc.includes(want), want);
  assert.equal(doc.match(/588 total/g).length, 2, 'the sample size is in the summary and the methods, not a third time');
  // The only thing left is what nobody but the researcher knows.
  assert.deepEqual(openPoints(x, papers).map((o) => o.en), [
    'Fill in [name of the ethics committee] in “Ethical considerations”', 'Fill in [name] in the consent form', 'Fill in [list the known side effects] in the consent form', 'Fill in [telephone number] in the consent form',
  ]);
  const y = setFields({ ...x, cover: { author: 'Dr A', phone: '0100' } }, { harms: 'Vomiting in a few children.' }, papers);
  assert.deepEqual(openPoints(y, papers).length, 2, 'the newly edited harms field reopens the reviewed design');
  assert.match(consentForm(y), /The possible harms are: Vomiting in a few children\./);
  assert.equal(x.variables.split('\n')[0], 'Duration of diarrhoea', 'the data form reads the same variables');
});

test('A change at the start travels to the end, and your own words are never overwritten', () => {
  let { x } = walk(start(), { ...OWN, aims: { general: 'To test zinc in our ward.' } });
  x = setFields(x, { O: 'weight gain' }, papers);
  // The confirmed question stays put (v1.0.211 report, E8); the step says it is older than its parts.
  assert.match(x.chain.f.question, /change duration of diarrhoea/);
  assert.match(staleWords(x).question, /change weight gain/);
  assert.match(openPoints(x, papers).map((o) => o.en).join(), /The question was written before you changed its parts/);
  assert.equal(x.chain.f.vars[0].name, 'Weight gain');
  assert.match(x.chain.f.analysis, /weight gain/);
  assert.equal(x.chain.f.general, 'To test zinc in our ward.');
  const st = chainState(x, papers);
  assert.ok(st.check.includes('aims') && st.check.includes('sample') && st.check.includes('gap'), 'steps with your words ask for a second look');
  assert.ok(!st.check.includes('measures'), 'a step with nothing of yours follows by itself');
  assert.match(x.sections.methods, /weight gain/);
  assert.match(redraft(x, 'aims', papers).chain.f.general, /weight gain/);
  assert.ok(!chainState(confirmStep(x, 'aims', papers), papers).check.includes('aims'), 'it still fits');
});

test('A section rewritten in the editor stays yours until you give it back', () => {
  let { x } = walk(start(), OWN);
  x = settle({ ...x, sections: { ...x.sections, gap: 'My own gap.' } }, papers);
  x = setFields(x, { gap: 'Another gap.' }, papers);
  assert.equal(x.sections.gap, 'My own gap.');
  assert.deepEqual(ownSections(x), ['gap']);
  assert.equal(followSteps(x, 'gap', papers).sections.gap, 'Another gap.');
});

test('Clearing a field does not bring the draft back while you type, and an emptied step empties its section', () => {
  let { x } = walk(start(), OWN);
  x = setFields(x, { hypothesis: '', gap: '' }, papers);
  assert.equal(x.chain.f.hypothesis, '');
  assert.equal(x.sections.gap, undefined);
  assert.equal(chainState(x, papers).next, 'gap');
});

test('A review has its own steps and no sample size', () => {
  const { x, seen } = walk(start('sr'), OWN);
  assert.deepEqual(seen.slice(5), ['criteria', 'search', 'synth', 'plan']);
  assert.equal(openPoints(x, papers).length, 0);
  const doc = fullProposal(x, ['a']);
  assert.match(doc, /PRISMA/); assert.match(doc, /PROSPERO/); assert.ok(!/consent form/i.test(doc));
  assert.equal(after(x, 'plan').id, 'document');
});

test('Every template is filled from the steps', () => {
  for (const id of ['thesis', 'clinical', 'grant']) {
    const { x } = walk(start(id), { ...OWN, plan: { team: 'Two paediatricians.' } });
    assert.deepEqual(openPoints(x, papers).filter((o) => !o.blank), [], id);
  }
});

test('The design follows the question', () => {
  assert.equal(suggestDesign({ P: 'x', O: 'prevalence of anaemia' }).id, 'cross');
  assert.equal(suggestDesign({ I: 'zinc', question: 'does zinc reduce diarrhoea' }).id, 'rct');
  assert.equal(suggestDesign({ I: 'poverty', question: 'risk factors associated with stunting' }).id, 'cross');
  assert.equal(suggestDesign({ I: 'MUAC', question: 'sensitivity of MUAC' }).id, 'diagnostic');
  assert.equal(suggestDesign({ question: 'mothers perceptions of vaccines' }).id, 'qualitative');
});

test('A proposal written before the steps keeps its text and starts the steps', () => {
  const old = { ...newProposal({ id: 'o', projectId: 'p1' }), title: 'Old title', sections: { gap: 'Old gap', methods: 'My methods' }, pico: { population: 'Mothers', intervention: '', comparator: '', outcome: 'Anaemia' }, variables: 'age\nhb' };
  const x = openStep(withChain(old, { question: 'How common is anaemia?' }), 'design');
  assert.equal(x.title, 'Old title'); assert.equal(x.sections.methods, 'My methods'); assert.equal(x.chain.f.gap, 'Old gap');
  assert.equal(x.chain.f.vars.length, 2); assert.equal(x.chain.f.question, 'How common is anaemia?'); assert.equal(x.variables, 'age\nhb');
  assert.deepEqual(builtOn('gap', x, papers).map((b) => b.id), ['question', 'known']);
});

test('Papers are those of the project and those ticked, never the whole library', () => {
  const lib = [...papers, { id: 'z', projectId: 'p2' }, { id: 'y', projectId: null }];
  assert.deepEqual(papersOf({ projectId: 'p1', chain: { papers: ['y'] } }, lib).map((p) => p.id), ['r1', 'r2', 'r3', 'y']);
  assert.deepEqual(papersOf({ projectId: null, chain: {} }, lib), []);
});

test('The AI answer is held to the step it was asked for', () => {
  assert.equal(readSuggestion('gap', { options: [{ text: 'A gap', papers: [9] }, { text: 'No paper behind it' }] }, papers), null);
  assert.equal(readSuggestion('gap', { options: [{ text: 'A gap', papers: [2] }] }, papers).options.length, 1);
  assert.deepEqual(readSuggestion('design', { design: 'magic', setting: 'Kassala', why: 'x' }), { setting: 'Kassala' });
  assert.deepEqual(readSuggestion('measures', { vars: [{ name: 'Age', type: 'odd', role: 'odd' }] }).vars[0], { name: 'Age', role: 'background', type: 'text', how: '' });
  assert.equal(readSuggestion('aims', 'text'), null);
  assert.match(stepPrompt('gap', openStep(start(), 'gap'), papers), /\[3\] A3, 2023/);
});

test('Tables come out as tables in Word and in the PDF, and a citation is not a blank', async () => {
  const { x } = walk(start(), OWN);
  const doc = fullProposal(x, []);
  assert.ok(withTables(doc).filter((b) => b.rows).length >= 4);
  assert.ok(blocksOf(doc).some((b) => b.kind === 'table') && blocksOf(doc).some((b) => b.kind === 'break'));
  const xml = strFromU8(unzipSync(new Uint8Array(await markdownToDocx(doc, 't').arrayBuffer()))['word/document.xml']);
  assert.ok(xml.includes('<w:tbl>') && !xml.includes('|---'));
  assert.deepEqual(withTables('| not a table |\nnext').filter((b) => b.rows), []);
  assert.deepEqual(blanksIn('Seen before [3], [1, 2] at [name of site].'), ['[name of site]']);
  assert.match(consentForm(x), /parent or guardian/); assert.match(consentForm(x), /Zinc 20 mg/); assert.match(dataForm(x), /Duration of diarrhoea/);
  assert.equal(aimsPage(x).aims.length, 3); assert.equal(sectionsFrom({}).background, undefined);
});

test('a formula is not a blank, and the calculator follows the main outcome', async () => {
  const { blanksIn, calcFor, consentForm, dataForm } = await import('./proposalchain.js');
  assert.deepEqual(blanksIn('per group = [Zα/2√(2p̄q̄) + Zβ√(p₁q₁+p₂q₂)]²/(p₁−p₂)², sent to [name of the committee] [3]'), ['[name of the committee]']);
  assert.equal(calcFor({ design: 'rct', O: 'Duration of diarrhoea' }), 'means');
  assert.equal(calcFor({ design: 'rct', O: 'Cure' }), 'proportions');
  assert.equal(calcFor({ design: 'cross', O: 'Weight' }), 'prevalence');
  const p = { title: 'T', chain: { f: { design: 'cross', vars: [{ name: 'Age', type: 'number', role: 'background' }] } } };
  assert.doesNotMatch(consentForm(p, { heading: false }) + dataForm(p, { heading: false }), /false/);
});
