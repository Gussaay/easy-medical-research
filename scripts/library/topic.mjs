// Library v1: childhood pneumonia and acute respiratory infection.
// Each query runs against OpenAlex; results are merged, de-duplicated and
// kept only with a commercial-use open-access licence and PMC full text.
export const LIBRARY = 'pneumonia-ari-v1';
export const TOPIC = 'pneumonia-ari';
export const TARGET_PAPERS = 2500;

export const QUERIES = [
  ['pneumonia children under five', 900],
  ['childhood pneumonia treatment amoxicillin', 500],
  ['severe pneumonia children hospital mortality', 500],
  ['community-acquired pneumonia children', 500],
  ['chest indrawing fast breathing pneumonia', 300],
  ['hypoxaemia oxygen children pneumonia', 400],
  ['bubble CPAP children', 300],
  ['pulse oximetry children pneumonia', 300],
  ['lung ultrasound pneumonia children', 300],
  ['pneumonia aetiology children PERCH', 300],
  ['respiratory syncytial virus infants', 600],
  ['nirsevimab OR palivizumab OR RSV vaccine infants', 300],
  ['pneumococcal conjugate vaccine pneumonia children', 500],
  ['Haemophilus influenzae type b vaccine pneumonia', 200],
  ['influenza children respiratory infection', 300],
  ['bronchiolitis infants', 600],
  ['croup children', 300],
  ['pertussis infants', 300],
  ['acute otitis media children', 400],
  ['streptococcal pharyngitis children', 300],
  ['acute respiratory infection children low-income countries', 600],
  ['household air pollution pneumonia children', 300],
  ['breastfeeding respiratory infection infants', 300],
  ['malnutrition pneumonia children', 300],
  ['zinc OR vitamin A pneumonia children', 200],
  ['empyema children', 200],
  ['Pneumocystis HIV-exposed infants pneumonia', 200],
  ['community health workers pneumonia case management', 300],
  ['Mycoplasma pneumoniae children', 300],
  ['antibiotic prescribing respiratory tract infection children', 300],
  ['pneumonia Sudan OR Ethiopia OR Africa children', 400],
  ['acute lower respiratory infection children', 600],
  ['oxygen therapy children hospital', 300],
  ['antibiotic pneumonia children randomized trial', 400],
  ['viral respiratory infection children PCR', 300],
];

/** Title/abstract words that put a paper on topic (one is enough). */
export const ON_TOPIC = /pneumon|respirator|bronchiolit|croup|laryngotrach|pertussis|whooping|otitis|pharyngit|tonsil|rsv|syncytial|influenza|lrti|alri|\bari\b|urti|cough|wheez|hypox|oxygen|cpap|empyema|pleural|mycoplasma|pneumococ|haemophilus|hib\b|lung|chest|sinusit|common cold|nirsevimab|palivizumab/i;

/** Child or infant population words. */
export const CHILD = /child|infant|paediatr|pediatr|neonat|newborn|under[- ]?five|toddler|school|adolesc|boys|girls|baby|babies|kids/i;
