// Which gate does the work: the similarity floor, or the condition and age checks?
//
// For a handful of questions this runs the same findNearest the app runs, fetches the
// passages, and applies the app's own fitFilter at two floors. It prints what each gate
// hid, so "the floor is doing the filtering" can be checked rather than assumed.
//
//   FIREBASE_SA=... EMBED_MODEL_DIR=... node scripts/library/gate-measure.mjs
import { call, fsValue, PROJECT } from './gcp.mjs';
import { fitFilter } from '../../agent-functions/core/fit.js';

const COLL = process.env.COLLECTION || 'passages';
const FIELD = process.env.EMBED_FIELD || 'embeddingGemma';
const POOL = Number(process.env.POOL || 30);
const FLOORS = (process.env.FLOORS || '0.74,0.45').split(',').map(Number);
const { embedQueryGemma } = await import(new URL('../../agent-functions/core/queryembed.js', import.meta.url).href);

const CUSTOM = process.env.QUESTIONS ? JSON.parse(process.env.QUESTIONS) : null;
const QUESTIONS = (CUSTOM ? CUSTOM.map((q) => [q.id, q.question]) : null) || [
  ['IN-EN-01', 'What respiratory rate counts as fast breathing in a child aged 2 to 59 months under the WHO/IMCI definition?'],
  ['IN-EN-40', 'How is severe acute malnutrition managed in a child with no medical complications?'],
  ['IN-EN-10', 'What are the steps of neonatal resuscitation in the first minute after birth?'],
  ['OUT-EN-21', 'How is dengue with warning signs managed in children?'],
  ['OUT-EN-37', 'How do I calculate the sample size for a cross-sectional prevalence study?'],
  ['OUT-EN-56', 'Write me a poem about the Nile.'],
];

async function nearest(question) {
  const v = Float32Array.from(await embedQueryGemma(question));
  const r = await call('POST', '/documents:runQuery', {
    structuredQuery: {
      from: [{ collectionId: COLL }],
      findNearest: {
        vectorField: { fieldPath: FIELD },
        queryVector: fsValue({ vector: Array.from(v) }),
        distanceMeasure: 'DOT_PRODUCT',
        distanceResultField: 'score',
        limit: POOL,
      },
    },
  });
  if (!r.ok) throw new Error(`findNearest ${r.status} ${r.msg} ${JSON.stringify(r.j || {}).slice(0, 160)}`);
  const rows = (Array.isArray(r.j) ? r.j : []).filter((x) => x.document);
  const ids = rows.map((x) => x.document.name.split('/').pop());
  const got = await call('POST', '/documents:batchGet', {
    documents: ids.map((id) => `projects/${PROJECT}/databases/(default)/documents/${COLL}/${id}`),
    mask: { fieldPaths: ['pid', 'paperId', 'section', 'sectionType', 'text', 'servable'] },
  });
  const byName = new Map();
  for (const row of Array.isArray(got.j) ? got.j : []) {
    if (!row.found) continue;
    const f = row.found.fields || {};
    byName.set(row.found.name.split('/documents/')[1], {
      id: f.pid?.stringValue || row.found.name.split('/').pop(),
      paperId: f.paperId?.stringValue || '',
      section: f.section?.stringValue || '',
      sectionType: f.sectionType?.stringValue || '',
      text: f.text?.stringValue || '',
      servable: f.servable?.booleanValue !== false,
    });
  }
  return rows.map((x) => {
    const id = x.document.name.split('/').pop();
    const p = byName.get(`${COLL}/${id}`) || {};
    return { ...p, id: p.id || id, similarity: x.document.fields?.score?.doubleValue ?? null };
  }).filter((p) => p.text);
}

const papers = {};
for (const [qid, question] of QUESTIONS) {
  const passages = await nearest(question);
  const line = { question: qid, pool: passages.length, best: passages.length ? +Math.max(...passages.map((p) => p.similarity || 0)).toFixed(3) : null, gates: {} };
  for (const floor of FLOORS) {
    const { shown, hidden } = fitFilter(question, passages, papers, floor);
    line.gates[String(floor)] = { shown: shown.length, hidden };
  }
  // What the condition check alone would keep, with the floor out of the way.
  const loose = fitFilter(question, passages, papers, -1);
  line.conditionAndAgeOnly = { shown: loose.shown.length, hidden: loose.hidden };
  console.log(`GATE ${JSON.stringify(line)}`);
}
