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
