// Who and what a study is about, read from the words of the proposal: what the clusters are,
// who takes part, and whether the intervention is a product or a way of working. The design,
// the consent forms and the ethics paragraph all follow these. Pure, tested.
const str = (v) => (v === false ? '' : String(v ?? '').trim());

const UNITS = [
  [/\b(?:primary\s+)?health\s*(?:care\s+)?cent(?:re|er)s?\b|\bPHCs?\b/i, 'health centre', 'health centres'],
  [/\bhealth\s+posts?\b/i, 'health post', 'health posts'],
  [/\b(?:health\s+(?:care\s+)?)?facilit(?:y|ies)\b/i, 'health facility', 'health facilities'],
  [/\bwards?\b/i, 'ward', 'wards'],
  [/\b(?:care|dialysis|ha?emodialysis|nursery|surgical|emergency|burns?|oncology|maternity|neonatal|children['’]?s|pa?ediatric|intensive|hospital) (?:[a-z]+ )?units?\b/i, 'unit', 'units'],
  [/\bclinics?\b/i, 'clinic', 'clinics'],
  [/\bschools?\b|\bpupils?\b|\bteachers?\b/i, 'school', 'schools'],
  [/\bkindergartens?\b|\bnurser(?:y|ies)\b/i, 'kindergarten', 'kindergartens'],
  [/\bvillages?\b/i, 'village', 'villages'],
  [/\bcommunit(?:y|ies)\b/i, 'community', 'communities'],
  [/\bcamps?\b/i, 'camp', 'camps'],
  [/\borphanages?\b/i, 'orphanage', 'orphanages'],
  [/\bhospitals?\b/i, 'hospital', 'hospitals'],
  [/\bdistricts?\b|\blocalit(?:y|ies)\b/i, 'district', 'districts'],
  [/\bhouseholds?\b|\bfamil(?:y|ies)\b/i, 'household', 'households'],
];
const WORKERS = /\b(health\s*(?:care\s*)?workers?|health\s*(?:care\s*)?(?:providers?|professionals?|staff)|nurses?|midwi(?:fe|ves)|doctors?|physicians?|clinicians?|medical assistants?|medical officers?|house officers?|residents|pharmacists?|teachers?|volunteers|vaccinators?|staff)\b/i;
const CHILD = /child|infant|neonat|newborn|under[- ]?five|toddler|adolesc|paediatric|pediatric|طفل|أطفال|رضيع|رضع|مواليد/i;
const CAREGIVERS = /^\s*(?:the\s+)?(?:\w+\s+){0,3}?(mothers?|caregivers?|carers?|parents?|fathers?|guardians?)\b/i;
const ADULTS = /\b(patients?|adults?|women|men|mothers?|clients?|attendees|people|elderly)\b/i;
// What is done with staff or a place, not with one patient.
const SERVICE = /\b(train(?:ing|ed)?|mentor\w*|supervis\w*|coach\w*|educat\w*|counsel\w*|workshops?|refresher|feedback|audits?|guidelines?|checklists?|protocols?|bundles?|quality improvement|programmes?|programs?|campaigns?|curriculum|telemedicine|reminders?|messages?|mobile apps?|apps?|incentives?|polic(?:y|ies)|screening|triage|task[- ]shifting|management strategy|chart booklets?|job aids?|school meals?|hand ?washing|hygiene|play|kangaroo)\b/i;
const PRODUCT = /\b(\d+\s?(?:mg|mcg|µg|g|ml|iu|units?)\b|drugs?|tablets?|capsules?|syrups?|doses?|dosage|inject\w*|infusions?|vaccin\w*|zinc|iron|vitamins?|suppl?ement\w*|antibiotics?|antimalarials?|steroids?|oxygen|cpap|devices?|surg\w*|ointment|cream|probiotics?|ors|oral rehydration|therapeutic food|rutf|formula milk|\w+(?:cillin|mycin|azole|oxacin|sartan|statin|olol|pril|vir|artem\w*))\b/i;
// Words that say the intervention goes to a whole place or to its staff.
const TO_A_GROUP = /\b(train(?:ing)?|mentor\w*|supervis\w*|coach\w*|audits?|guidelines?|checklists?|protocols?|bundles?|quality improvement|programmes?|programs?|campaigns?|curriculum|chart booklets?|job aids?|task[- ]shifting|triage|school|village|community|ward|facility|hospital[- ]wide|water|sanitation|mass)\b/i;

const PLACE = "(?:units?|wards?|hospitals?|cent(?:re|er)s?|clinics?|departments?|facilit(?:y|ies)|icus?|nicus?|picus?|services?|nurses?|staff|doctors?|physicians?|workers?|homes?|dialysis|ha?emodialysis)";
const PEOPLE = "(?:child(?:ren)?|infants?|neonat(?:es?|al)|newborns?|toddlers?|adolescents?|pa?ediatric|under[- ]?fives?|patients?|clients?)";
const NAMES_PLACE = new RegExp(`\\b${PEOPLE}(?:['’]s?)?\\s+(?:[a-z-]+\\s+){0,3}?${PLACE}\\b`, 'gi');
// Hand hygiene "before touching the child", workers "caring for children": still nothing about the child itself.
const NEAR = new RegExp(`\\b(?:touch\\w*|contact with|car(?:e|es|ing) (?:for|of)|look(?:ing)? after|work(?:ing|s)? with|serv(?:e|es|ing)|treat(?:ing|s)?|in charge of|responsible for)\\s+(?:the\\s+|a\\s+|sick\\s+|young\\s+)*${PEOPLE}\\b|\\b${PEOPLE}['’]?s?\\s+(?:contact|surroundings|zone|bedside)\\b`, 'gi');
/** The words of a study of staff without those that only name where they work or whom they look after. */
export const ofThemselves = (text) => str(text).replace(NEAR, ' ').replace(NAMES_PLACE, ' ');
/** Is anything recorded about children? In a study of health workers a children's unit is only a place (report on 1.0.228, H7, H10). */
export function aboutChildren(f = {}) {
  if (!WORKERS.test(str(f.P))) return CHILD.test(`${str(f.P)} ${str(f.question)}`);
  return CHILD.test(ofThemselves([f.P, f.question, f.O, f.include].map(str).join('. ')))
    || (Array.isArray(f.vars) ? f.vars : []).some((x) => /\b(?:child|infant|baby|newborn)(?:['’]s)?\b/i.test(words(x?.name)) && !isIdName(x?.name));
}

/** What is randomised in a cluster trial, from the words of the question and the place: { one, many }. */
export function clusterUnit(f = {}) {
  const own = str(f.unit);
  if (own) {
    const many = own.replace(/[.\s]+$/, '');
    const last = many.split(' ').pop();
    const one = /ies$/i.test(last) ? many.replace(/ies$/i, 'y') : /(ss|s)$/i.test(last) && !/ss$/i.test(last) ? many.replace(/s$/i, '') : many;
    return { one, many };
  }
  for (const text of [f.P, f.I, f.question, f.setting, f.idea, f.title]) {
    for (const [re, one, many] of UNITS) if (re.test(str(text))) return { one, many };
  }
  return { one: 'cluster', many: 'clusters' };
}

const ONE_PLACE = /\b(?:an?|one|the|single|this)\s+(?:[\w'’-]+\s+){0,4}?(?:unit|ward|hospital|clinic|cent(?:re|er)|facility|department|school)\b/i;
const MANY_PLACES = /\b(?:units|wards|hospitals|clinics|cent(?:re|er)s|facilities|departments|schools|PHCs|villages|districts|localities|states)\b/i;
/** The same few workers watched again and again in one place: records are alike inside a worker, not inside a place. */
export function isRepeated(f = {}) {
  if (isCluster(f) || str(f.unit) || !WORKERS.test(str(f.P))) return false;
  const text = [f.P, f.question, f.setting, f.title, f.include].map(str).join(' . ');
  if (MANY_PLACES.test(text) || !ONE_PLACE.test(text)) return false;
  return !(Array.isArray(f.vars) ? f.vars : []).some((x) => isPlaceId(x?.name));
}
/** What the records of the study are grouped in: the places, or the workers when all of them work in one place. */
export const groupUnit = (f = {}) => (isRepeated(f) ? (/teacher/i.test(str(f.P)) ? { one: 'teacher', many: 'teachers' } : { one: 'health worker', many: 'health workers' }) : clusterUnit(f));

/** Is the intervention given to a whole place or to its staff, so that places and not people must be randomised? */
export function givenToAGroup(f = {}) {
  const I = str(f.I); const P = str(f.P);
  if (!I || PRODUCT.test(I)) return false;
  return TO_A_GROUP.test(I) || (WORKERS.test(P) && SERVICE.test(I)) || /^(?:\w+\s+){0,3}(schools?|villages?|wards?|clinics?|facilities|health cent(?:re|er)s?|hospitals?|communities)\b/i.test(P);
}

/** A medicine, a vaccine, a food or a device: something with side effects of its own. */
export function isProduct(f = {}) {
  const text = `${str(f.I)} ${str(f.given)}`;
  if (!str(f.I)) return false;
  if (SERVICE.test(str(f.I)) && !PRODUCT.test(str(f.I))) return false;
  return PRODUCT.test(text) || f.design === 'rct';
}

export const isCluster = (f = {}) => f.design === 'crct' || f.design === 'stepped';

/** Whose consent the study needs, in the order the forms are printed: 'head', 'worker', 'caregiver', 'patient'. */
export function participantsOf(f = {}) {
  const P = str(f.P);
  const about = ofThemselves(`${P}. ${str(f.question)}. ${str(f.O)}`);
  const out = [];
  if (isCluster(f)) out.push('head');
  const worker = WORKERS.test(P);
  if (worker) out.push('worker');
  if (CAREGIVERS.test(P)) out.push('patient');
  else if (aboutChildren(f)) out.push('caregiver');
  else if (worker ? /\b(patients?|women|clients?|attendees)\b/i.test(about) : (ADULTS.test(P) || !worker)) out.push('patient');
  return out;
}
export const FORM_NAMES = {
  head: ['Permission form for the head of the', 'نموذج إذن لمسؤول المكان'],
  worker: ['Consent form for health workers', 'نموذج موافقة العاملين الصحيين'],
  caregiver: ['Consent form for a parent or guardian', 'نموذج موافقة ولي الأمر'],
  patient: ['Information and consent form', 'نموذج المعلومات والموافقة'],
};
export const isWorker = (text) => WORKERS.test(str(text));

const CLUSTER_NAME = /\b(cent(?:re|er)|clinic|ward|hospital|facility|school|village|cluster|site|post|household|camp|community|district|kindergarten|orphanage)\b/i;
const words = (x) => str(x).replace(/_/g, ' ');
/** A variable that only tells records apart: facility_id, "Worker number", "Patient code". */
export const isIdName = (name) => { const t = words(name); return /\b(?:id|identifier|code|serial(?: number| no)?)$/i.test(t) || /\b(?:cent(?:re|er)|clinic|ward|hospital|facility|school|village|cluster|site|household|participant|patient|child|worker|nurse|record|study|observation|person|case)\s+(?:number|no\.?)$/i.test(t); };
/** Does this variable say which place a record came from? */
export const isPlaceId = (name) => isIdName(name) && CLUSTER_NAME.test(words(name));

/**
 * People measured inside places, or visits inside people, in a study that randomises nothing: the
 * records of one health centre are alike, so its analysis needs a model that knows the centres.
 */
export function isNested(f = {}) {
  if (!['cross', 'cohort', 'beforeafter', 'casecontrol'].includes(f.design)) return false;
  const text = [f.P, f.setting, f.include, f.sampling, f.collect].map(str).join(' ');
  if ((Array.isArray(f.vars) ? f.vars : []).some((x) => isPlaceId(x?.name) || /\b(?:worker|nurse|observer|provider|teacher)\s+(?:number|id|code|no)\b/i.test(words(x?.name)))) return true;
  if (/\bmulti-?stage\b|\bcluster (?:sampl|survey)|\b(?:each|every|per) (?:health )?(?:cent(?:re|er)|facility|clinic|ward|school|village|worker|provider)\b/i.test(text)) return true;
  // Staff work in more than one place, and more than one of their visits is watched.
  return WORKERS.test(str(f.P)) && (/\b(?:facilities|cent(?:re|er)s|clinics|hospitals|wards|schools|states?|localit|districts?)\b/i.test(text) || /\bobserv|consultation|visits?\b|\badher|\bcomplian|\bhygiene\b|\bpractices?\b/i.test(`${text} ${str(f.O)}`));
}

const STOP = /^(?:number|visits?|sessions?|times?|total|level|health|care|clinical|status|group|programme|program|quality|structured|monthly|weekly|exposure|exposed|received|having|with|without|standard|routine|usual|children|child|workers?|training|months?|years?|days?|score|rate)$/i;
const stem = (w) => w.toLowerCase().replace(/(?:ing|ship|ed|ors?|ees?|s)+$/i, '');
const keys = (x) => new Set(words(x).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 4 && !STOP.test(w)).map(stem).filter((w) => w.length >= 3));
/** Is this variable another measure of the exposure? "Number of mentorship visits" is mentorship: a model never adjusts for it. */
export function measuresExposure(name, f = {}) {
  // The subject both share is not the exposure: "time since IMNCI training" does not measure IMNCI mentorship.
  const withoutTopic = (x) => { const bare = words(x).replace(/\b[A-Z][A-Z0-9-]{1,7}\b/g, ' '); return keys(bare).size ? bare : x; };
  const about = [f.I, ...(Array.isArray(f.vars) ? f.vars : []).filter((x) => x?.role === 'exposure').map((x) => x.name)].flatMap((x) => [...keys(withoutTopic(x))]);
  return [...keys(name)].some((w) => about.includes(w));
}
