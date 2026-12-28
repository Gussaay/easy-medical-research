import test from 'node:test';
import assert from 'node:assert/strict';
import { factsOf, markedGuide, proposalState, reopenStep, submissionTask, workSigns } from './worksigns.js';
import { pathwayById, positionIn, routeFor } from './pathways.js';
import { nextTask, standing } from './homefacts.js';
import { stageProgress } from './enhance.js';

const words = (k) => Array.from({ length: k }, () => 'word').join(' ');
const project = (more = {}, guide = {}) => ({ id: 'p1', name: 'P', pathway: 'develop', guide: { start: 'topic', log: [], ...guide }, ...more });
const route = (x) => standing(x).route;
const mark = (x, stores = {}) => {
  const f = factsOf(x, stores);
  const g = markedGuide(x.guide, route(x), workSigns(f), 5);
  return g ? { ...x, guide: g } : x;
};
const doneOf = (x) => x.guide.log.map((l) => l.step);

test('A project with no work gets no mark, and nothing is written', () => {
  const x = project();
  assert.equal(markedGuide(x.guide, route(x), workSigns(factsOf(x, {}))), null);
  // Not started: nothing to mark.
  assert.equal(markedGuide({ start: null, log: [] }, [], {}), null);
});

test('A saved question and three saved papers complete the question and literature stages', () => {
  const paper = (id) => ({ id, projectId: 'p1' });
  const x = mark(project({ question: 'Does zinc shorten diarrhoea?' }), { library: [paper('a'), paper('b')] });
  assert.deepEqual(doneOf(x), ['question']);
  const y = mark(x, { library: [paper('a'), paper('b'), paper('c'), { id: 'd', projectId: 'other' }] });
  assert.deepEqual(doneOf(y), ['question', 'known']);
  assert.equal(stageProgress(route(x), x.guide.log).find(s=>s.id==='question').state, 'done');
  assert.equal(stageProgress(route(x), x.guide.log).find(s=>s.id==='literature').state, 'now');
  assert.equal(stageProgress(route(y), y.guide.log).find(s=>s.id==='literature').state, 'done');
});

test('A proposal is done when every section is written, or when the supervisor approves the one you sent', () => {
  const half = { id: 'q', projectId: 'p1', templateId: 'thesis', title: 'T', sections: { background: words(300) } };
  assert.deepEqual([proposalState(half).written, proposalState(half).total], [1, 7]);
  const x = mark(project(), { proposals: [half] });
  assert.ok(!doneOf(x).includes('proposal'));
  assert.equal(standing(x).step.id, 'proposal', 'the work begun is carried on');
  const full = { ...half, sections: Object.fromEntries(['background', 'gap', 'question', 'litreview', 'methods', 'ethics', 'significance'].map((k) => [k, words(500)])) };
  assert.ok(doneOf(mark(project(), { proposals: [full] })).includes('proposal'));
  const feedback = [{ packId: 'k', decision: 'approve', supervisor: 'Dr A' }];
  assert.ok(doneOf(mark(project(), { proposals: [half], supervisorFeedback: feedback, reviewPacks: { k: { projectId: 'p1', proposal: true } } })).includes('proposal'));
  // An approval of another project, or of a pack with no proposal in it, marks nothing.
  for (const pack of [{ projectId: 'p2', proposal: true }, { projectId: 'p1', proposal: false }]) {
    assert.ok(!doneOf(mark(project(), { proposals: [half], supervisorFeedback: feedback, reviewPacks: { k: pack } })).includes('proposal'));
  }
});

test('Data: the form, then results made from it; serious faults keep cleaning open', () => {
  const fields = [{ name: 'age', label: 'Age', type: 'number' }];
  const records = [{ id: '1', values: { age: 3 } }, { id: '2', values: { age: 4 } }];
  const d = { id: 'd', name: 'D', fields, records };
  const x = mark(project({ dataId: 'd' }), { datasets: [d] });
  assert.deepEqual(doneOf(x), ['form']);
  assert.equal(standing(x).step.id, 'collect');
  assert.deepEqual(doneOf(mark(x, { datasets: [d], analysisHistory: { d: [{ id: 'r' }] } })), ['form', 'collect', 'analyse']);
  const twice = { ...d, records: [...records, { id: '3', values: { age: 4 } }] };
  const s = workSigns(factsOf(project({ dataId: 'd' }), { datasets: [twice] }));
  assert.equal(s.clean.done, false);
});

test('Writing is finished only when the check covered everything and no important finding is left', () => {
  const x = { ...project({ pathway: 'enhance', manuscript: { analysis: {}, at: 7 } }), guide: { start: 'draft', log: [] } };
  const at = (count) => doneOf(mark(x, { checkCounts: { p1: { paperAt: 7, ...count } } }));
  assert.deepEqual(at({ fix: 2, open: 9, complete: true }), []);
  assert.deepEqual(at({ fix: 0, open: 3, complete: false }), [], 'a check that did not run is never a pass');
  assert.ok(at({ fix: 0, open: 3, complete: true }).includes('originality'));
  assert.deepEqual(at({ fix: 0, open: 0, complete: true, paperAt: 1 }), [], 'a count of an older upload says nothing');
});

test('A mark is taken back only by the work itself, and a mark you made is never touched', () => {
  const x = { ...project({ pathway: 'enhance', manuscript: { analysis: {}, at: 7 } }), guide: { start: 'draft', log: [{ step: 'claims', kind: 'done', at: 1 }] } };
  const good = mark(x, { checkCounts: { p1: { paperAt: 7, fix: 0, open: 0, complete: true } } });
  const unknown = mark(good, {});
  assert.deepEqual(doneOf(unknown), doneOf(good), 'nothing known on this device changes nothing');
  const bad = mark(good, { checkCounts: { p1: { paperAt: 7, fix: 1, open: 1, complete: true } } });
  assert.deepEqual(doneOf(bad), ['claims']);
  assert.equal(markedGuide(good.guide, route(good), workSigns(factsOf(good, { checkCounts: { p1: { paperAt: 7, fix: 0, open: 0, complete: true } } }))), null, 'a second pass writes nothing');
});

test('"Not done yet" keeps a step open until you mark it yourself', () => {
  const x = mark(project({ question: 'Does zinc help?' }));
  const back = { ...x, guide: reopenStep(x.guide, 'question') };
  assert.deepEqual(doneOf(back), []);
  assert.deepEqual(doneOf(mark(back)), []);
});

test('Work that went ahead is carried on, and what was passed over comes after it', () => {
  const r = routeFor(pathwayById('develop'), 'topic');
  assert.equal(r[positionIn(r, [], '')].id, 'question');
  assert.equal(r[positionIn(r, [], 'collect')].id, 'collect');
  const rest = r.slice(r.findIndex((s) => s.id === 'collect')).map((s) => ({ step: s.id, kind: 'done' }));
  assert.equal(r[positionIn(r, rest, 'collect')].id, 'question');
});

test('A review marks its four steps, and Home says how far the screening is', () => {
  const review = { id: 'r', projectId: 'p1', topic: 'Zinc', state: 'harvested', identified: 3, duplicates: 0, bySource: {}, oa: {}, records: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], screen: { a: { decision: 'include' } } };
  const stores = { pipelines: [review] };
  const x = mark({ ...project({ study: 'review' }), guide: { start: 'review', log: [] } }, stores);
  assert.deepEqual(doneOf(x), ['question', 'gather']);
  const s = workSigns(factsOf(x, stores));
  const t = nextTask(x, null, { steps: s });
  assert.equal(t.en, 'Screen them: 2 to screen, 1 included');
  assert.equal(t.stageEn, 'Stage 4, Data & analysis (studies)');
});

test('A submission marks the Publish steps, and Home waits for the journal or asks for the reply', () => {
  const x = { ...project({ pathway: 'publish' }), guide: { start: 'choose', log: [] } };
  const f = (status) => factsOf(x, { submissions: [{ id: 's', projectId: 'p1', journal: 'BMJ', status }] });
  assert.deepEqual(doneOf(mark(x, { submissions: [{ projectId: 'p1', journal: 'BMJ', status: 'Considering' }] })), ['journal']);
  assert.deepEqual(doneOf(mark(x, { submissions: [{ projectId: 'p1', journal: 'BMJ', status: 'Submitted' }] })), ['journal', 'checks', 'track']);
  assert.equal(submissionTask(f('Considering')), null);
  assert.equal(nextTask(x, null, { journal: submissionTask(f('Under review')) }).en, 'Waiting for BMJ');
  assert.equal(nextTask(x, null, { journal: submissionTask(f('Revision requested')) }).to, '/comments?part=reviewers&project=p1');
  // Rejected: the journal step opens again.
  const sent = mark(x, { submissions: [{ projectId: 'p1', journal: 'BMJ', status: 'Submitted' }] });
  assert.deepEqual(doneOf(mark(sent, { submissions: [{ projectId: 'p1', journal: 'BMJ', status: 'Rejected' }] })), ['checks']);
});

test('On the steps, each stage is marked when its own steps are confirmed, not when a draft appears', async () => {
  const { newProposal, withChain, openStep, setFields, confirmStep, settle, stepsOf } = await import('./proposalchain.js');
  const library = [1, 2, 3].map((i) => ({ id: `r${i}`, projectId: 'p1', title: `T${i}` }));
  let q = openStep(withChain(newProposal({ id: 'q', projectId: 'p1' })), 'idea', library);
  q = confirmStep(setFields(q, { idea: 'Does zinc help?' }, library), 'idea', library);
  q = setFields(openStep(q, 'question', library), { P: 'Children', I: 'Zinc', O: 'duration of diarrhoea in days' }, library);
  assert.equal(workSigns(factsOf(project(), { proposals: [q], library })).question, undefined, 'a drafted question is not yet yours');
  const own = { known: { known: 'k' }, gap: { gap: 'g' }, design: { setting: 'Kassala' } };
  for (const s of stepsOf(q).slice(1, -1)) {
    q = openStep(q, s.id, library);
    if (own[s.id]) q = setFields(q, own[s.id], library);
    if (s.id === 'sample') q = settle({ ...q, sampleSizeText: 'n = 10' }, library);
    q = confirmStep(q, s.id, library);
    if (s.id === 'known') assert.equal(workSigns(factsOf(project(), { proposals: [q], library })).known.done, null, 'the gap is still to be named');
  }
  const signs = workSigns(factsOf({ ...project(), question: q.chain.f.question }, { proposals: [q], library }));
  assert.deepEqual([signs.question.done, signs.known.done, signs.proposal.done], [true, true, true]);
});
