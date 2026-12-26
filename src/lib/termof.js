// What an abbreviation stands for, looked for in this order: the paper's own list of abbreviations,
// its own sentences, then the usual medical meaning. The first two are the author's words; the last is
// offered for the author to look at, never put in by itself. Pure.
import { listedTerm, spells, sureTerm } from './fixengine.js';
import { definedAbbreviations } from './paperBrief.js';

const USUAL = {
  IGF: 'insulin-like growth factor', 'IGF-1': 'insulin-like growth factor 1', GH: 'growth hormone', FTT: 'failure to thrive', OFC: 'occipitofrontal circumference', HC: 'head circumference', LBW: 'low birth weight', VLBW: 'very low birth weight', ELBW: 'extremely low birth weight',
  SGA: 'small for gestational age', IUGR: 'intrauterine growth restriction', GA: 'gestational age', SAM: 'severe acute malnutrition', MAM: 'moderate acute malnutrition', MUAC: 'mid-upper arm circumference', WAZ: 'weight-for-age z-score', HAZ: 'height-for-age z-score', LAZ: 'length-for-age z-score', WHZ: 'weight-for-height z-score', WLZ: 'weight-for-length z-score',
  ORS: 'oral rehydration solution', ORT: 'oral rehydration therapy', EBF: 'exclusive breastfeeding', IYCF: 'infant and young child feeding', IMCI: 'integrated management of childhood illness', IMNCI: 'integrated management of newborn and childhood illness', ETAT: 'emergency triage assessment and treatment', ANC: 'antenatal care', PNC: 'postnatal care', KMC: 'kangaroo mother care', CHW: 'community health worker', PHC: 'primary health care',
  GERD: 'gastroesophageal reflux disease', GER: 'gastroesophageal reflux', UTI: 'urinary tract infection', ARI: 'acute respiratory infection', LRTI: 'lower respiratory tract infection', URTI: 'upper respiratory tract infection', TB: 'tuberculosis', CHD: 'congenital heart disease', CP: 'cerebral palsy', CNS: 'central nervous system', CSF: 'cerebrospinal fluid', CBC: 'complete blood count', CRP: 'C-reactive protein', ESR: 'erythrocyte sedimentation rate', RDS: 'respiratory distress syndrome', NEC: 'necrotising enterocolitis', HIE: 'hypoxic-ischaemic encephalopathy', PDA: 'patent ductus arteriosus', VSD: 'ventricular septal defect', ASD: 'atrial septal defect',
  DM: 'diabetes mellitus', T1DM: 'type 1 diabetes mellitus', T2DM: 'type 2 diabetes mellitus', DKA: 'diabetic ketoacidosis', HTN: 'hypertension', BP: 'blood pressure', CKD: 'chronic kidney disease', AKI: 'acute kidney injury', COPD: 'chronic obstructive pulmonary disease', MI: 'myocardial infarction', IHD: 'ischaemic heart disease', ECG: 'electrocardiogram', MRI: 'magnetic resonance imaging', CT: 'computed tomography', PCR: 'polymerase chain reaction', ELISA: 'enzyme-linked immunosorbent assay', RCT: 'randomised controlled trial', LMIC: 'low- and middle-income country', LMICS: 'low- and middle-income countries', NGO: 'non-governmental organisation', SES: 'socioeconomic status', PTSD: 'post-traumatic stress disorder', ADHD: 'attention deficit hyperactivity disorder', QOL: 'quality of life', IRB: 'institutional review board', EPI: 'expanded programme on immunisation', SDG: 'sustainable development goal', GMFCS: 'gross motor function classification system',
};

const LITTLE = new Set(['of', 'for', 'and', 'the', 'in', 'to', 'with', 'a', 'an', 'on', 'by', 'at', 'or']);
/** Like spells(), with a hyphenated word counted as one: "Insulin-like Growth Factor" is IGF. */
function spellsWhole(term, abbr) {
  const parts = String(term).split(/\s+/).filter(Boolean);
  const want = String(abbr).replace(/[^A-Za-z]/g, '').toUpperCase();
  if (parts.length < 2 || LITTLE.has(parts[0].toLowerCase()) || LITTLE.has(parts[parts.length - 1].toLowerCase())) return false;
  const first = (l) => l.map((w) => w[0].toUpperCase()).join('');
  return first(parts) === want || first(parts.filter((w) => !LITTLE.has(w.toLowerCase()))) === want;
}

/** The entry of a list of abbreviations that holds it inside a longer one ("GH-IGF-1: Growth Hormone–Insulin-like Growth Factor 1"). */
function insideList(text, abbr) {
  const n = abbr.length;
  const re = new RegExp(`(?:^|[^A-Za-z0-9])(?:[A-Z][A-Z0-9]*-)*${abbr}(?:-[A-Z0-9]+)*\\s*[:=]\\s*([^\\n]{4,160})`, 'g');
  for (const m of String(text || '').matchAll(re)) {
    const words = m[1].split(/[–—]|\s-\s/).flatMap((p) => [p.trim().split(/\s+/)]);
    for (const list of words) {
      for (let i = 0; i < list.length; i += 1) for (let k = 2; k <= n + 2 && i + k <= list.length; k += 1) {
        const run = list.slice(i, i + k).join(' ').replace(/[.,;:]+$/, '');
        if (/^[A-Za-z' -]+$/.test(run) && (spells(run, abbr) || spellsWhole(run, abbr))) return run;
      }
    }
  }
  return '';
}

const NAME = /^(?:[A-Z][a-z]+ )?(?:Africa|Sudan|Egypt|Apgar|Cochran|Kish)/;
/** A term from a list, written as it stands inside a sentence: "Occipital-Frontal Circumference" in small letters. */
export function inSentence(term) {
  const t = String(term || '').trim();
  if (NAME.test(t) || /\b(?:World|United|Ministry|National|International|University)\b/.test(t)) return t;
  return t.split(' ').map((w) => (/^[A-Z][a-z]*(?:-[A-Z]?[a-z]+)*$/.test(w) ? w.toLowerCase() : w)).join(' ');
}

/** { term, from: 'list' | 'paper' | 'usual' } or null. */
export function termOf(text, abbr) {
  const listed = listedTerm(text, abbr) || insideList(text, abbr);
  if (listed) return { term: inSentence(listed), from: 'list' };
  const defined = definedAbbreviations(text).find((d) => d.abbr === abbr && spells(d.full, abbr));
  const own = defined?.full || sureTerm(text, abbr);
  if (own) return { term: own, from: 'paper' };
  const usual = USUAL[abbr];
  return usual ? { term: usual, from: 'usual' } : null;
}

/**
 * The abbreviation this one is a slip of: the same letters in another order, or one letter off, where
 * the paper writes the other far more often and gives its meaning ("FFT" for "FTT"). '' when none.
 */
export function slipOf(text, abbr) {
  if (abbr.length < 3 || USUAL[abbr]) return '';
  const count = (a) => (String(text).match(new RegExp(`\\b${a}\\b`, 'g')) || []).length;
  const mine = count(abbr);
  const others = [...new Set(String(text).match(/\b[A-Z]{3,6}\b/g) || [])].filter((a) => a !== abbr && a.length === abbr.length);
  for (const a of others) {
    if (count(a) < Math.max(5, mine * 4) || !termOf(text, a)) continue;
    const off = [...a].filter((c, i) => c !== abbr[i]).length;
    if (off === 1 && [...abbr].every((c) => a.includes(c))) return a;
    if (off === 2 && [...a].sort().join('') === [...abbr].sort().join('')) return a;
  }
  return '';
}
