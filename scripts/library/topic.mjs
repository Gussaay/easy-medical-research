// Library v2: childhood pneumonia and acute respiratory infection, malnutrition
// and growth, and IMNCI/mentorship.
//
// v2 replaces the v1 shares (2,500 / 700 / 300 papers kept by arrival) with a cap
// per topic that binds by rank (owner, 17 Dec 2026): 400 papers a topic unless
// the run file names another number. The harvest keeps every paper that passes
// the rules; merge.mjs applies the cap and writes the papers that lose the cut
// to capped-<topic>.json, so raising a cap later needs no re-harvest.
export const LIBRARY = 'child-core-v2';
export const TOPIC = 'pneumonia-ari';
// ftt-care: growth batch 1 (owner, 22 Dec 2026), the gaps a local thesis on failure to
// thrive in infants found: definitions, work-up, catch-up feeding, institutional care.
// paed-core: phase 1 of the fast growth (owner, 24 Dec 2026): every CC BY/CC0 paediatric
// review, guideline, trial and meta-analysis, plus African and low-income studies, pulled
// by one list query (BULK_QUERY in harvest.mjs) instead of topic queries. A bulk paper whose
// title names an older topic is filed under that topic (topicByTitle); the rest are paed-core.
export const TOPICS = ['pneumonia-ari', 'nutrition-growth', 'imnci', 'ftt-care', 'infant-feeding', 'paed-core'];
export const DEFAULT_CAP = 400;
export const TOPIC_CAPS = { 'pneumonia-ari': DEFAULT_CAP, 'nutrition-growth': DEFAULT_CAP, imnci: DEFAULT_CAP, 'ftt-care': 500, 'infant-feeding': 500, 'paed-core': 100000 };

export const QUERIES = [
  ['pneumonia children under five', 900, 'pneumonia-ari'],
  ['childhood pneumonia treatment amoxicillin', 500, 'pneumonia-ari'],
  ['severe pneumonia children hospital mortality', 500, 'pneumonia-ari'],
  ['community-acquired pneumonia children', 500, 'pneumonia-ari'],
  ['chest indrawing fast breathing pneumonia', 300, 'pneumonia-ari'],
  ['hypoxaemia oxygen children pneumonia', 400, 'pneumonia-ari'],
  ['bubble CPAP children', 300, 'pneumonia-ari'],
  ['pulse oximetry children pneumonia', 300, 'pneumonia-ari'],
  ['lung ultrasound pneumonia children', 300, 'pneumonia-ari'],
  ['pneumonia aetiology children PERCH', 300, 'pneumonia-ari'],
  ['respiratory syncytial virus infants', 600, 'pneumonia-ari'],
  ['nirsevimab OR palivizumab OR RSV vaccine infants', 300, 'pneumonia-ari'],
  ['pneumococcal conjugate vaccine pneumonia children', 500, 'pneumonia-ari'],
  ['Haemophilus influenzae type b vaccine pneumonia', 200, 'pneumonia-ari'],
  ['influenza children respiratory infection', 300, 'pneumonia-ari'],
  ['bronchiolitis infants', 600, 'pneumonia-ari'],
  ['croup children', 300, 'pneumonia-ari'],
  ['pertussis infants', 300, 'pneumonia-ari'],
  ['acute otitis media children', 400, 'pneumonia-ari'],
  ['streptococcal pharyngitis children', 300, 'pneumonia-ari'],
  ['acute respiratory infection children low-income countries', 600, 'pneumonia-ari'],
  ['household air pollution pneumonia children', 300, 'pneumonia-ari'],
  ['breastfeeding respiratory infection infants', 300, 'pneumonia-ari'],
  ['malnutrition pneumonia children', 300, 'pneumonia-ari'],
  ['zinc OR vitamin A pneumonia children', 200, 'pneumonia-ari'],
  ['empyema children', 200, 'pneumonia-ari'],
  ['Pneumocystis HIV-exposed infants pneumonia', 200, 'pneumonia-ari'],
  ['community health workers pneumonia case management', 300, 'pneumonia-ari'],
  ['Mycoplasma pneumoniae children', 300, 'pneumonia-ari'],
  ['antibiotic prescribing respiratory tract infection children', 300, 'pneumonia-ari'],
  ['pneumonia Sudan OR Ethiopia OR Africa children', 400, 'pneumonia-ari'],
  ['acute lower respiratory infection children', 600, 'pneumonia-ari'],
  ['oxygen therapy children hospital', 300, 'pneumonia-ari'],
  ['antibiotic pneumonia children randomized trial', 400, 'pneumonia-ari'],
  ['viral respiratory infection children PCR', 300, 'pneumonia-ari'],
  // Malnutrition, growth and failure to thrive
  ['severe acute malnutrition children treatment', 600, 'nutrition-growth'],
  ['ready-to-use therapeutic food', 400, 'nutrition-growth'],
  ['moderate acute malnutrition children supplementary feeding', 300, 'nutrition-growth'],
  ['wasting stunting children under five', 500, 'nutrition-growth'],
  ['failure to thrive infants', 300, 'nutrition-growth'],
  ['growth faltering infants', 200, 'nutrition-growth'],
  ['complicated severe acute malnutrition inpatient F-75', 200, 'nutrition-growth'],
  ['mid-upper arm circumference screening children', 200, 'nutrition-growth'],
  ['complementary feeding infants low-income', 300, 'nutrition-growth'],
  ['micronutrient supplementation children under five', 200, 'nutrition-growth'],
  // Integrated management of newborn and childhood illness
  ['integrated management of childhood illness', 500, 'imnci'],
  ['IMCI health workers adherence', 300, 'imnci'],
  ['integrated community case management', 400, 'imnci'],
  ['danger signs sick young infant', 200, 'imnci'],
  ['possible serious bacterial infection young infants outpatient', 200, 'imnci'],
  // The older and wider name IMCI, and mentorship (owner's suggestion, 2026-12-13)
  ['IMCI implementation', 400, 'imnci'],
  ['IMCI training health workers', 300, 'imnci'],
  ['IMCI quality of care sick children Africa', 300, 'imnci'],
  ['IMCI Sudan', 100, 'imnci'],
  ['IMNCI India', 200, 'imnci'],
  ['IMCI clinical mentorship', 300, 'imnci'],
  ['clinical mentorship health workers child health', 300, 'imnci'],
  ['supportive supervision IMCI', 200, 'imnci'],
  ['mentorship newborn care health facilities', 200, 'imnci'],
  // Growth batch 1 (22 Dec 2026): failure to thrive and infants in institutional care
  ['failure to thrive definition growth chart', 300, 'ftt-care'],
  ['weight faltering infants centiles', 200, 'ftt-care'],
  ['faltering growth infants guideline', 150, 'ftt-care'],
  ['failure to thrive evaluation laboratory investigations', 200, 'ftt-care'],
  ['failure to thrive organic non-organic causes', 200, 'ftt-care'],
  ['catch-up growth energy requirements infants', 200, 'ftt-care'],
  ['infant formula volume weight gain', 200, 'ftt-care'],
  ['malnutrition infants under six months', 300, 'ftt-care'],
  ['WHO growth standards z-score infants', 200, 'ftt-care'],
  ['orphanage infants growth', 200, 'ftt-care'],
  ['institutional care children growth development', 300, 'ftt-care'],
  ['institutionalized children caregiver ratio', 100, 'ftt-care'],
  ['psychosocial deprivation growth children', 150, 'ftt-care'],
  ['child neglect failure to thrive', 150, 'ftt-care'],
  ['early growth faltering cognitive outcomes', 200, 'ftt-care'],
  ['underweight infants mortality cohort', 200, 'ftt-care'],
  ['failure to thrive Africa OR Sudan OR Egypt', 150, 'ftt-care'],
  // Growth batch 2 (23 Dec 2026): feeding infants under six months
  ['exclusive breastfeeding infants under six months', 300, 'infant-feeding'],
  ['breastfeeding problems lactation support', 200, 'infant-feeding'],
  ['breast milk supply insufficient infant weight gain', 150, 'infant-feeding'],
  ['infant formula feeding preparation safety', 200, 'infant-feeding'],
  ['feeding difficulties infants', 200, 'infant-feeding'],
  ['cup feeding OR spoon feeding infants', 100, 'infant-feeding'],
  ['donor human milk infants', 150, 'infant-feeding'],
  ['relactation OR wet nursing', 100, 'infant-feeding'],
  ['breastfeeding counselling low-income countries', 200, 'infant-feeding'],
  ['infant feeding HIV-exposed infants', 150, 'infant-feeding'],
  ['infant feeding emergencies humanitarian', 150, 'infant-feeding'],
  ['gastro-oesophageal reflux infants feeding', 150, 'infant-feeding'],
  ['cow milk protein allergy infants', 150, 'infant-feeding'],
  ['early initiation of breastfeeding newborn', 200, 'infant-feeding'],
];

/** A title that names IMCI/IMNCI, iCCM or mentorship puts the paper under IMNCI,
 *  whichever query found it first. */
export const IMNCI_TITLE = /\bimci\b|\bimnci\b|integrated management of (neonatal and )?childhood illness|\biccm\b|integrated community case management|mentor|supportive supervision/i;

/** Title/abstract words that put a paper on topic (one is enough). */
export const ON_TOPIC_PNEUMONIA = /pneumon|respirator|bronchiolit|croup|laryngotrach|pertussis|whooping|otitis|pharyngit|tonsil|rsv|syncytial|influenza|lrti|alri|\bari\b|urti|cough|wheez|hypox|oxygen|cpap|empyema|pleural|mycoplasma|pneumococ|haemophilus|hib\b|lung|chest|sinusit|common cold|nirsevimab|palivizumab/i;

/** Child or infant population words. */
export const CHILD = /child|infant|paediatr|pediatr|neonat|newborn|under[- ]?five|toddler|school|adolesc|boys|girls|baby|babies|kids/i;

export const ON_TOPIC_BY = {
  'infant-feeding': /breastfe|breast milk|human milk|lactat|formula|feeding|bottle|wet nurs|relactat|reflux|milk allerg|weight gain|infant nutrition/i,
  'ftt-care': /thrive|falter|growth|weight gain|underweight|orphan|institution|catch-up|neglect|depriv|z-score|anthropometr|centile|percentile|wasting|stunt|malnutrition|undernutrition|formula|feeding|caregiver/i,
  'pneumonia-ari': ON_TOPIC_PNEUMONIA,
  'nutrition-growth': /malnutrition|undernutrition|wasting|stunt|underweight|kwashiorkor|marasmus|thrive|growth|rutf|therapeutic food|supplementary food|feeding|muac|mid-upper arm|anthropometr|micronutrient|zinc|vitamin a|anaemia|anemia|nutrition/i,
  'paed-core': CHILD,
  imnci: /imci|imnci|integrated management|iccm|community case management|community health worker|danger sign|sick (young )?infant|serious bacterial infection|psbi|case management|diarrh|malaria|fever|mentor|supportive supervision/i,
};
export const ON_TOPIC = ON_TOPIC_PNEUMONIA;

/** The topic a bulk paper is filed under, by its title alone: the older topic it names, or paed-core. */
export function topicByTitle(title) {
  const t = String(title || '');
  if (IMNCI_TITLE.test(t)) return 'imnci';
  if (ON_TOPIC_PNEUMONIA.test(t)) return 'pneumonia-ari';
  if (/malnutrition|undernutrition|wasting|stunt|underweight|kwashiorkor|marasmus|rutf|therapeutic food|muac|mid-upper arm|micronutrient|anaemia|anemia/i.test(t)) return 'nutrition-growth';
  if (/breastfe|breast milk|human milk|lactat|infant formula|complementary feeding|bottle[- ]fe/i.test(t)) return 'infant-feeding';
  return 'paed-core';
}
