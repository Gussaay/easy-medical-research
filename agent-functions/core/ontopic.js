// Is a result about the question at all? (QA 2026-12-15, Ghassan and Musa)
// A severe-pneumonia antibiotic question listed sepsis, pancreatitis, TB
// meningitis and rib fractures under "strongest first", and "What is the
// capital of Australia?" got child-health passages back from library search.
//
// This only REMOVES results that are off the question. It never reorders what
// is left, so the model and the ranking stay as they are (owner, 2026-12-15:
// testing closed, do not touch model or ranking). When nothing is left the
// app says plainly that there are no suitable results.
//
// The rule: when the question names a condition or topic from the list below,
// a result must name at least one of those conditions (or a synonym) in its
// title or text. When the question names none, a result must carry at least
// one of the question's own subject words. A question with no health subject
// at all gets no results.
import { hasHealthSubject } from './scope.js';
import { keywordTerms, isArabic } from './query.js';
import { terms } from './text.js';

// Conditions and topics, each with the spellings and synonyms that count as
// the same thing. Matched on lower-case English text.
export const CONDITIONS = [
  ['pneumonia', /pneumon|lower respiratory (tract )?infection|\balri\b|chest indrawing/],
  ['bronchiolitis', /bronchiolit/],
  ['croup', /\bcroup\b|laryngotracheo/],
  ['asthma', /asthma|wheez/],
  ['diarrhoea', /diarrh|gastroenterit|\bors\b|oral rehydration/],
  ['cholera', /cholera/],
  ['malaria', /malaria|plasmodium|artesunate|artemether/],
  ['sepsis', /\bsepsis\b|septic|septicaemi|septicemi/],
  ['meningitis', /mening/],
  ['tuberculosis', /tubercul|\btb\b/],
  ['measles', /measles/],
  ['dengue', /dengue/],
  ['typhoid', /typhoid|enteric fever/],
  ['hiv', /\bhiv\b|antiretroviral/],
  ['hepatitis', /hepatitis|\bhbv\b|\bhbsag\b/],
  ['jaundice', /jaundice|bilirubin|phototherap/],
  ['hypoglycaemia', /hypoglyc/],
  ['diabetes', /diabet|ketoacidosis|\bdka\b|insulin/],
  ['epilepsy', /epilep|seizure|convuls|status epilepticus/],
  ['anaemia', /an(a)?emi|haemoglobin|hemoglobin/],
  ['sickle cell', /sickle/],
  ['malnutrition', /malnutrition|undernutrition|wasting|stunting|stunted|\bsam\b|\bmam\b|rutf|muac|kwashiorkor|marasm/],
  ['growth', /growth|weight[- ]for|height[- ]for|z-score|failure to thrive/],
  ['breastfeeding', /breast[- ]?feed|breast milk|lactation/],
  ['newborn care', /kangaroo|skin[- ]to[- ]skin|cord care|thermal care/],
  ['prematurity', /prematur|preterm|low birth ?weight|\blbw\b/],
  ['asphyxia', /asphyx|neonatal resuscitat|helping babies breathe/],
  ['hypothermia', /hypotherm/],
  ['rabies', /rabies|post-?exposure prophylaxis|dog bite/],
  ['snakebite', /snake|venom|envenom/],
  ['scorpion sting', /scorpion/],
  ['burns', /\bburns?\b|scald/],
  ['poisoning', /poison|ingestion|overdose|toxic/],
  ['polio', /polio/],
  ['pertussis', /pertussis|whooping/],
  ['diphtheria', /diphther/],
  ['tetanus', /tetanus/],
  ['leishmaniasis', /leishman|kala-?azar/],
  ['mycetoma', /mycetoma/],
  ['schistosomiasis', /schistosom|bilharz|praziquantel/],
  ['worms', /helminth|deworm|albendazole|mebendazole|ascari|hookworm/],
  ['otitis', /otitis|ear infection/],
  ['tonsillitis', /tonsil|pharyngit|sore throat|strep/],
  ['urinary infection', /urinary tract infection|\buti\b|pyelonephrit/],
  ['vaccination', /vaccin|immuni[sz]|\bepi\b/],
  ['vitamin a', /vitamin a\b|retinol/],
  ['vitamin d', /vitamin d\b|rickets/],
  ['zinc', /\bzinc\b/],
  ['oxygen', /oxygen|hypox|pulse oximet|\bspo2\b/],
  ['fever', /\bfever|febrile|pyrex/],
  ['cough', /\bcough/],
  ['autism', /autis/],
  ['adhd', /\badhd\b|attention deficit/],
  ['cancer', /cancer|leuk(a)?emi|lymphoma|tumou?r|neoplas/],
  ['heart disease', /cardiac|heart|rheumatic/],
  ['kidney disease', /renal|kidney|nephr/],
];

// Words that say who or what kind of question it is, not what it is about.
const GENERIC = new Set(terms(`infant infants newborn newborns neonate neonates neonatal baby babies toddler toddlers
  adolescent adolescents paediatric pediatric under five year years age aged old young boy boys girl girls mother mothers
  treatment treat treated therapy manage management first line choice best recommend recommended recommendation
  dose doses dosing drug drugs medicine medicines prevent prevention effect effects effective effectiveness evidence
  guideline guidelines sudan sudanese africa african country countries national health care hospital hospitals clinic
  risk factor factors outcome outcomes cause causes sign signs symptom symptoms diagnosis diagnose start when how long
  duration day days week weeks month months severe mild moderate acute chronic lower reduce reduced increase linked
  link associated association shorten need needs give given what which who rate rates level levels`));

const lower = (s) => String(s || '').toLowerCase();

/** The conditions a question is about, worked out from its words and, for Arabic, their English terms. */
export function questionConditions(question) {
  const text = `${lower(question)} ${isArabic(question) ? keywordTerms(question).join(' ') : ''}`;
  return CONDITIONS.filter(([, re]) => re.test(text));
}

/** The question's own subject words (stemmed English terms), with the generic ones left out. */
export function subjectTerms(question) {
  return keywordTerms(question).filter((t) => !GENERIC.has(t));
}

/**
 * Keep only the items that are about the question. Order is never changed.
 * textOf(item) -> the item's title and text.
 * -> { list, reason: null | 'outOfScope' | 'noSuitable', conditions: [names] }
 */
export function onTopic(question, items, textOf) {
  if (!hasHealthSubject(question)) return { list: [], reason: 'outOfScope', conditions: [] };
  const conds = questionConditions(question);
  let keep;
  if (conds.length) {
    keep = (it) => { const t = lower(textOf(it)); return conds.some(([, re]) => re.test(t)); };
  } else {
    const subj = subjectTerms(question);
    if (!subj.length) return { list: items, reason: items.length ? null : 'noSuitable', conditions: [] };
    keep = (it) => { const have = new Set(terms(textOf(it))); return subj.some((s) => have.has(s)); };
  }
  const list = items.filter(keep);
  return { list, reason: list.length ? null : 'noSuitable', conditions: conds.map(([name]) => name) };
}

/**
 * One sentence from a paper's abstract, word for word, that names what the
 * question is about: shown as the quoted passage on a search-only card.
 * Nothing is rewritten; when no sentence fits, the first sentence is used.
 */
export function quotedSentence(question, abstract, max = 320) {
  const text = String(abstract || '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  const sentences = text.match(/[^.!?]+[.!?]+(\s|$)/g)?.map((s) => s.trim()) || [text];
  const conds = questionConditions(question);
  const subj = subjectTerms(question);
  const score = (s) => {
    const t = lower(s);
    const have = new Set(terms(s));
    return conds.filter(([, re]) => re.test(t)).length * 3 + subj.filter((w) => have.has(w)).length
      + (/\b(conclu|result|found|reduc|increas|recommend)/.test(t) ? 1 : 0);
  };
  let best = sentences[0];
  let bestScore = -1;
  for (const s of sentences) { const sc = score(s); if (sc > bestScore) { best = s; bestScore = sc; } }
  return best.length > max ? `${best.slice(0, max).replace(/\s+\S*$/, '')}…` : best;
}
