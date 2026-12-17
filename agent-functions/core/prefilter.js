// v2: the metadata prefilter that goes before the vector step.
//
// A vector search over the whole passage collection reads the whole index, and
// that cost grows with the corpus. Two fields are written on every passage and
// used to narrow the search before it starts:
//
//   servable  true while the library is in its personal phase; flipped to the
//             open-licence rule by one command before any public or paid release.
//   topic     the library topic the paper was harvested under.
//
// A question that clearly belongs to one topic searches that topic only; a
// question that fits none or several searches every servable passage (no topic
// filter), so the prefilter can never hide a fitting paper. The topic guess is
// metadata from the question, never a model call.
import { questionFacts } from './fit.js';
import { keywordTerms } from './query.js';

/** Which library topics a condition belongs to. */
export const CONDITION_TOPICS = {
  pneumonia: ['pneumonia-ari'],
  bronchiolitis: ['pneumonia-ari'],
  croup: ['pneumonia-ari'],
  pertussis: ['pneumonia-ari'],
  otitis: ['pneumonia-ari'],
  pharyngitis: ['pneumonia-ari'],
  empyema: ['pneumonia-ari'],
  influenza: ['pneumonia-ari'],
  covid: ['pneumonia-ari'],
  cpap: ['pneumonia-ari'],
  oxygen: ['pneumonia-ari'],
  asthma: ['pneumonia-ari'],
  tuberculosis: ['pneumonia-ari'],
  hiv: ['pneumonia-ari'],
  malnutrition: ['nutrition-growth'],
  growth: ['nutrition-growth'],
  anaemia: ['nutrition-growth'],
  iron: ['nutrition-growth'],
  vitaminA: ['nutrition-growth'],
  zinc: ['nutrition-growth'],
  breastfeeding: ['nutrition-growth'],
  imci: ['imnci'],
  sepsis: ['imnci'],
  preterm: ['imnci'],
};

/** Topic words the condition list does not carry (the question names the programme, not an illness). */
const TOPIC_WORDS = {
  imnci: /\bimci\b|\bimnci\b|\biccm\b|integrated management|integrated community case management|community health worker|mentor|supportive supervision/i,
  'nutrition-growth': /malnutrition|undernutrition|wasting|stunting|failure to thrive|growth faltering|rutf|therapeutic food|muap?c|mid-upper arm/i,
  'pneumonia-ari': /pneumonia|bronchiolitis|croup|pertussis|otitis|pharyngitis|empyema|\brsv\b|respiratory syncytial|acute respiratory/i,
};

/** Every library topic this question could belong to. */
export function topicsFor(question) {
  const q = String(question || '');
  const facts = questionFacts(q);
  const terms = `${q} ${keywordTerms(q).join(' ')}`;
  const found = new Set();
  for (const c of facts.conditions) for (const t of CONDITION_TOPICS[c] || []) found.add(t);
  for (const [t, re] of Object.entries(TOPIC_WORDS)) if (re.test(terms)) found.add(t);
  return [...found].sort();
}

/**
 * What to narrow the vector search to: always servable, and one topic when the
 * question names exactly one. -> { servable: true, topic: string|null }
 */
export function prefilter(question) {
  const topics = topicsFor(question);
  return { servable: true, topic: topics.length === 1 ? topics[0] : null, topics };
}
