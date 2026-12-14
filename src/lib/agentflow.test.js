import test from 'node:test';
import assert from 'node:assert/strict';
import { answer, retrieve } from '../../agent-functions/core/agent.js';
import { buildIndex } from '../../agent-functions/core/bm25.js';

const passages = [
  { id: 'A#1', paperId: 'A', section: 'Results', text: 'Children aged 2 to 59 months with fast breathing pneumonia treated with oral amoxicillin 40 mg/kg twice daily for three days had treatment failure rates similar to five days.' },
  { id: 'B#1', paperId: 'B', section: 'Discussion', text: 'Pulse oximetry identified hypoxaemia in children with severe pneumonia and improved referral decisions in primary care settings across several countries.' },
  { id: 'C#1', paperId: 'C', section: 'Background', text: 'Respiratory syncytial virus is the leading viral cause of lower respiratory infection in infants worldwide each year.' },
];
const papers = {
  A: { title: 'Three versus five days of amoxicillin', journal: 'J1', year: 2020, doi: '10.1/a', translate: true, type: 'research-article' },
  B: { title: 'Pulse oximetry in primary care', journal: 'J2', year: 2019, doi: '10.1/b', translate: true, type: 'research-article' },
  C: { title: 'RSV burden', journal: 'J3', year: 2021, doi: '10.1/c', translate: false, type: 'research-article' },
};
const index = buildIndex(passages);
const byId = new Map(passages.map((p) => [p.id, p]));
const deps = (reply) => ({
  index,
  papers,
  vectorSearch: async () => [{ ...passages[1], similarity: 0.7 }, { ...passages[2], similarity: 0.6 }],
  getPassages: async (ids) => new Map(ids.map((id) => [id, byId.get(id)])),
  llm: async (_p, purpose) => (purpose === 'onpoint' ? { text: '{"on_point":"yes"}' } : { text: JSON.stringify(reply), inTokens: 10, outTokens: 10 }),
});

test('retrieval fuses vector and keyword lists and keeps the dose passage', async () => {
  const r = await retrieve('amoxicillin 40 mg/kg for 3 days in pneumonia?', deps({}), { rerank: false });
  assert.equal(r.passages[0].id, 'A#1');
  assert.deepEqual(r.missing, []);
});

test('answer keeps cited, quoted sentences and drops an invented quote', async () => {
  const reply = {
    no_evidence: false,
    answer: [
      { text: 'Three days of amoxicillin worked as well as five.', cites: ['P1'], quote: 'treated with oral amoxicillin 40 mg/kg twice daily for three days had treatment failure rates similar to five days', quote_translation: '' },
      { text: 'Amoxicillin cures all pneumonia.', cites: ['P1'], quote: 'amoxicillin cures every case of pneumonia in all children', quote_translation: '' },
    ],
    gaps: '',
  };
  const a = await answer('amoxicillin 40 mg/kg for 3 days in pneumonia?', deps(reply), { rerank: false });
  assert.equal(a.sentences.length, 1);
  assert.equal(a.dropped.length, 1);
  assert.equal(a.references.length, 1);
  assert.equal(a.references[0].doi, '10.1/a');
});

test('guideline lane: a guideline passage crowded out by studies still reaches the kept passages', async () => {
  const studies = [1, 2, 3, 4, 5].map((n) => ({ id: `S${n}#1`, paperId: `S${n}`, section: 'Results', text: `Fast breathing and respiratory rate counts in children with pneumonia: fast breathing by respiratory rate was common in study ${n}, and respiratory rate cut-offs for fast breathing from the WHO guideline varied in infants of 6 months and older.` }));
  const g = { id: 'G#1', paperId: 'G', section: 'Recommendation (programme summary)', text: 'WHO, Revised classification of pneumonia (2014): fast breathing is 50 breaths a minute or more in infants aged 2 to 11 months.' };
  const all = [...studies, g];
  const ps = Object.fromEntries(studies.map((s) => [s.paperId, { title: `Study ${s.paperId}`, year: 2022, type: 'research-article', sourceClass: 'PRIMARY_STUDY' }]));
  ps.G = { title: 'Revised classification of pneumonia', year: 2014, sourceClass: 'GUIDELINE', inForceOverride: true };
  const map = new Map(all.map((p) => [p.id, p]));
  const d = { index: buildIndex(all), papers: ps, vectorSearch: async () => studies.slice(0, 2).map((s) => ({ ...s, similarity: 0.8 })), getPassages: async (ids) => new Map(ids.map((id) => [id, map.get(id)])) };
  const q = 'What respiratory rate counts as fast breathing in the WHO guideline for an infant of 6 months?';
  const without = await retrieve(q, d, { rerank: false, pool: 2, k: 3, keep: 2, lane: 0 });
  assert.ok(!without.passages.some((p) => p.id === 'G#1'));
  const r = await retrieve(q, d, { rerank: false, pool: 2, k: 3, keep: 2 });
  assert.ok(r.passages.some((p) => p.id === 'G#1'));
  assert.equal(r.debug.guidelineLane, 1);
});

test('kept place: fires only when the question asks for a guideline, policy or dose and none is kept', async () => {
  const { keepOneFitting } = await import('../../agent-functions/core/agent.js');
  const ps = { S1: { sourceClass: 'PRIMARY_STUDY' }, S2: { sourceClass: 'PRIMARY_STUDY' }, S3: { sourceClass: 'PRIMARY_STUDY' }, G: { sourceClass: 'GUIDELINE' } };
  const list = ['S1', 'S2', 'S3', 'G'].map((id) => ({ id: `${id}#1`, paperId: id }));
  const bg = keepOneFitting('How common is pneumonia in Sudanese children?', list, {}, 2, ps);
  assert.equal(bg.fired, false);
  assert.deepEqual(bg.list.map((c) => c.id), list.map((c) => c.id));
  const g = keepOneFitting('What does the WHO guideline recommend for fast breathing pneumonia?', list, {}, 2, ps);
  assert.equal(g.fired, true);
  assert.equal(g.need, 'GUIDELINE_RECOMMENDATION');
  assert.deepEqual(g.list.slice(0, 2).map((c) => c.id), ['S1#1', 'G#1']);
  const already = keepOneFitting('What does the WHO guideline recommend?', [list[3], ...list.slice(0, 3)], {}, 2, ps);
  assert.equal(already.fired, false);
});

test('one study: a how-is-it-managed question answered only from one primary study is refused as off point; a guideline keeps it (run 32, set A)', async () => {
  const { offPointCheck, asksWhatToDo } = await import('../../agent-functions/core/agent.js');
  const papers = { S: { id: 'S', sourceClass: 'PRIMARY_STUDY', title: 'IgA vasculitis cohort' }, G: { id: 'G', sourceClass: 'GUIDELINE', title: 'Guideline' } };
  const passages = [{ id: 'S#1', paperId: 'S', text: 'Corticosteroids were given to 25 children (78.1%).' }, { id: 'G#1', paperId: 'G', text: 'Give corticosteroids for severe abdominal pain.' }];
  const s1 = { text: 'Corticosteroids were given to most children.', type: 'EFFECT_SIZE', quote: { passageId: 'S#1', text: 'Corticosteroids were given to 25 children (78.1%).' } };
  const g1 = { text: 'Corticosteroids are recommended for severe abdominal pain.', type: 'GUIDELINE_RECOMMENDATION', quote: { passageId: 'G#1', text: 'Give corticosteroids for severe abdominal pain.' } };
  for (const q of ['How is IgA vasculitis managed in children?', 'What medicines are used for juvenile idiopathic arthritis?', 'ما دواعي استئصال اللوزتين عند الأطفال؟', 'كيف يتم التعامل مع مغص الرضع؟']) assert.ok(asksWhatToDo(q), q);
  assert.equal(offPointCheck('How is IgA vasculitis managed in children?', [s1], passages, papers)?.rule, 'off_point_one_study');
  assert.equal(offPointCheck('How is IgA vasculitis managed in children?', [s1, g1], passages, papers), null);
  // an effect question about one treatment is not a what-to-do question (set E, IN-AR-03)
  assert.equal(asksWhatToDo('هل يمكن علاج الالتهاب الرئوي المصحوب بانسحاب أسفل الصدر في المنزل بالأموكسيسيلين عن طريق الفم؟'), false);
  assert.equal(offPointCheck('Does zinc reduce pneumonia deaths?', [s1], passages, papers), null);
});
