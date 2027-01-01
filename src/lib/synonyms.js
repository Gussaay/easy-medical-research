// The other names a subject goes by in the databases, used in two places: a search that finds
// nothing is tried with them before it is made wider, and a cited sentence is not called
// unsupported when the abstract uses another name for the same thing. Pure, tested.

// The first name in each row is the one people type; the next ones are what to search as well.
const ROWS = [
  [/\bEmONC\b|emergency obstetric and (?:newborn|neonatal) care/i, ['EmONC', 'emergency obstetric and newborn care', 'emergency obstetric and neonatal care']],
  [/\bquality of (?:health |healthcare )?care\b|\bquality improvement\b/i, ['quality of care', 'quality improvement', 'quality of healthcare']],
  [/\bIMNCI\b|\bIMCI\b|integrated management of (?:neonatal|newborn|childhood)[^.,;]*illness(?:es)?/i, ['IMNCI', 'IMCI', 'integrated management of childhood illness']],
  [/\bmentor\w*|\bcoach\w*|\bsupportive supervision\b/i, ['mentorship', 'mentoring', 'mentors', 'supportive supervision']],
  [/\bsupervis\w*/i, ['supervision', 'supportive supervision', 'mentoring']],
  [/\brefresher\b|\bin-service training\b/i, ['refresher training', 'in-service training']],
  [/\bhealth\s*(?:care\s*)?(?:workers?|providers?|professionals?|staff)\b/i, ['health workers', 'health personnel', 'healthcare providers']],
  [/\bcommunity health (?:workers?|volunteers?)\b/i, ['community health workers', 'lay health workers']],
  [/\b(?:neonat\w*|newborns?)\b/i, ['newborn', 'neonatal', 'neonate']],
  [/\bbreast-?\s?feeding\b|\bbreast ?milk\b/i, ['breastfeeding', 'breast feeding', 'human milk']],
  [/\bkangaroo\b|\bskin-to-skin\b/i, ['kangaroo mother care', 'skin-to-skin contact']],
  [/\bfailure to thrive\b|\bgrowth falter\w*/i, ['failure to thrive', 'growth faltering']],
  [/\b(?:severe acute )?malnutrition\b|\bwasting\b|\bundernutrition\b/i, ['malnutrition', 'undernutrition', 'wasting']],
  [/\bstunt\w*/i, ['stunting', 'linear growth']],
  [/\bdiarrh?o?ea\w*|\bgastroenteritis\b/i, ['diarrhoea', 'diarrhea', 'gastroenteritis']],
  [/\bpneumonia\b|\blower respiratory (?:tract )?infections?\b/i, ['pneumonia', 'lower respiratory infection']],
  [/\bsepsis\b|\bserious bacterial infections?\b/i, ['sepsis', 'serious bacterial infection']],
  [/\banaemi\w*|\banemi\w*/i, ['anaemia', 'anemia']],
  [/\bimmuni[sz]ation\b|\bvaccinat\w*/i, ['immunization', 'vaccination']],
  [/\bhand ?-?washing\b|\bhand hygiene\b/i, ['handwashing', 'hand hygiene']],
  [/\bantibiotic (?:use|prescri\w*)|\bantimicrobial stewardship\b/i, ['antibiotic prescribing', 'antimicrobial stewardship']],
  [/\badheren\w*|\bcomplian\w*/i, ['adherence', 'compliance']],
];

/** The row a word or a phrase belongs to: { re, names }, or null. */
export function subjectOf(term) {
  const hit = ROWS.find(([re]) => re.test(String(term || '')));
  return hit ? { re: hit[0], names: hit[1] } : null;
}

/** A search concept with all its names: "IMNCI" as IMNCI, IMCI, integrated management of childhood illness. */
export function namesOf(term) {
  const own = String(term || '').trim();
  return [own, ...(subjectOf(own)?.names || [])].filter((x, i, a) => x && a.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i);
}

const quoted = (x) => (/\s/.test(x) && !/^"/.test(x) ? `"${x}"` : x);
/** One search concept with its other names: "mentorship" as (mentorship OR mentoring OR "supportive supervision"). */
export function withSynonyms(term) {
  const own = String(term || '').trim();
  const row = subjectOf(own);
  if (!row || /\bOR\b|[("]/.test(own)) return own;
  const names = [own, ...row.names].filter((x, i, a) => a.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i);
  return names.length > 1 ? `(${names.map(quoted).join(' OR ')})` : own;
}

// Ways of working that are told apart: a paper on one is not a paper on another.
const WAYS = [
  ['mentorship', /\bmentor\w*|\bcoach\w*|\bsupportive supervision\b/i],
  ['refresher training', /\brefresher\b/i],
  ['supervision', /\bsupervis\w*|\bmentor\w*/i],
  ['audit', /\baudit\w*/i],
  ['kangaroo care', /\bkangaroo\b|\bskin-to-skin\b/i],
  ['telemedicine', /\btele(?:medicine|health|mentoring)\b|\bmobile health\b|\bmhealth\b/i],
  ['cash transfers', /\bcash transfers?\b/i],
  ['task shifting', /\btask[- ]s(?:hifting|haring)\b/i],
  ['school meals', /\bschool (?:meals?|feeding)\b/i],
  ['screening', /\bscreen\w*/i],
];
/** What a sentence says was done or used that none of these texts names: "mentorship", or ''. */
export function strangerIn(sentence, texts) {
  const all = texts.join(' ');
  return WAYS.find(([, re]) => re.test(sentence) && !re.test(all))?.[0] || '';
}
