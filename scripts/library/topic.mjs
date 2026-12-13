// Library v1: childhood pneumonia and acute respiratory infection.
// Each query runs against OpenAlex; results are merged, de-duplicated and
// kept only with a commercial-use open-access licence and PMC full text.
export const LIBRARY = 'child-core-v1';
export const TOPIC = 'pneumonia-ari';
export const TARGET_PAPERS = 3500;
// Each topic keeps its own share, so pneumonia isn't crowded out (used only when
// the run file doesn't say "shares": "off"; the owner turned shares off on 2026-12-13).
export const TOPIC_TARGETS = { 'pneumonia-ari': 2500, 'nutrition-growth': 700, imnci: 300 };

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
];

/** A title that names IMCI/IMNCI, iCCM or mentorship puts the paper under IMNCI,
 *  whichever query found it first. */
export const IMNCI_TITLE = /\bimci\b|\bimnci\b|integrated management of (neonatal and )?childhood illness|\biccm\b|integrated community case management|mentor|supportive supervision/i;

/** Title/abstract words that put a paper on topic (one is enough). */
export const ON_TOPIC_PNEUMONIA = /pneumon|respirator|bronchiolit|croup|laryngotrach|pertussis|whooping|otitis|pharyngit|tonsil|rsv|syncytial|influenza|lrti|alri|\bari\b|urti|cough|wheez|hypox|oxygen|cpap|empyema|pleural|mycoplasma|pneumococ|haemophilus|hib\b|lung|chest|sinusit|common cold|nirsevimab|palivizumab/i;

/** Child or infant population words. */
export const CHILD = /child|infant|paediatr|pediatr|neonat|newborn|under[- ]?five|toddler|school|adolesc|boys|girls|baby|babies|kids/i;

export const ON_TOPIC_BY = {
  'pneumonia-ari': ON_TOPIC_PNEUMONIA,
  'nutrition-growth': /malnutrition|undernutrition|wasting|stunt|underweight|kwashiorkor|marasmus|thrive|growth|rutf|therapeutic food|supplementary food|feeding|muac|mid-upper arm|anthropometr|micronutrient|zinc|vitamin a|anaemia|anemia|nutrition/i,
  imnci: /imci|imnci|integrated management|iccm|community case management|community health worker|danger sign|sick (young )?infant|serious bacterial infection|psbi|case management|diarrh|malaria|fever|mentor|supportive supervision/i,
};
export const ON_TOPIC = ON_TOPIC_PNEUMONIA;
