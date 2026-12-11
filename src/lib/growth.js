// WHO 2006 z-scores from compact LMS tables (monthly sampling,
// linear interpolation). LMS formula: z = ((x/M)^L − 1) / (L·S).
import { WHO } from './who2006-compact.js';

function lmsAt(table, position) {
  const index = Math.max(0, Math.min(table.length - 1, position));
  const low = Math.floor(index);
  const high = Math.min(table.length - 1, low + 1);
  const fraction = index - low;
  return table[low].map((value, i) => value + (table[high][i] - value) * fraction);
}

export function zScore(value, [L, M, S]) {
  if (!value || value <= 0) return null;
  if (Math.abs(L) < 0.001) return Math.log(value / M) / S;
  return ((value / M) ** L - 1) / (L * S);
}

export function growthZScores({ sex, ageMonths, weightKg, lengthCm, headCm }) {
  const table = (key) => WHO[key][sex];
  const agePosition = ageMonths; // monthly sampling: index = months
  const result = {};
  if (weightKg) result.weightForAge = zScore(weightKg, lmsAt(table('wfa'), agePosition));
  if (lengthCm) result.lengthForAge = zScore(lengthCm, lmsAt(table('lhfa'), agePosition));
  if (headCm) result.headForAge = zScore(headCm, lmsAt(table('hcfa'), agePosition));
  if (weightKg && lengthCm) {
    const bmi = weightKg / ((lengthCm / 100) ** 2);
    result.bmiForAge = zScore(bmi, lmsAt(table('bfa'), agePosition));
    const useLength = ageMonths < 24;
    const wfTable = useLength ? WHO.wfl[sex] : WHO.wfh[sex];
    const start = useLength ? WHO.wfl.start : WHO.wfh.start;
    result.weightForLength = zScore(weightKg, lmsAt(wfTable, lengthCm - start));
  }
  return result;
}

export function interpretZ(z, kind) {
  if (z === null || z === undefined) return '';
  if (kind === 'lengthForAge') {
    if (z < -3) return 'Severe stunting';
    if (z < -2) return 'Stunting';
    return 'Normal length/height';
  }
  if (kind === 'weightForLength' || kind === 'bmiForAge') {
    if (z < -3) return 'Severe wasting / severe acute malnutrition range';
    if (z < -2) return 'Wasting / moderate acute malnutrition range';
    if (z > 3) return 'Obesity range';
    if (z > 2) return 'Overweight range';
    return 'Normal';
  }
  if (kind === 'weightForAge') {
    if (z < -3) return 'Severely underweight';
    if (z < -2) return 'Underweight';
    return 'Normal weight for age';
  }
  if (z < -2) return 'Below −2 SD — assess';
  if (z > 2) return 'Above +2 SD — assess';
  return 'Within normal range';
}

export const MCH_INDICATORS = [
  ['Neonatal mortality rate (NMR)', 'Deaths in first 28 days per 1,000 live births'],
  ['Infant mortality rate (IMR)', 'Deaths before age 1 per 1,000 live births'],
  ['Under-five mortality rate (U5MR)', 'Deaths before age 5 per 1,000 live births'],
  ['Maternal mortality ratio (MMR)', 'Maternal deaths per 100,000 live births'],
  ['Stunting prevalence', 'Children under 5 with length/height-for-age below −2 SD'],
  ['Wasting prevalence', 'Children under 5 with weight-for-length/height below −2 SD'],
  ['Underweight prevalence', 'Children under 5 with weight-for-age below −2 SD'],
  ['Exclusive breastfeeding (EBF)', 'Infants 0–5 months fed only breast milk'],
  ['Early initiation of breastfeeding', 'Put to breast within 1 hour of birth'],
  ['Full immunisation coverage', 'Children 12–23 months receiving all basic antigens'],
  ['ANC 4+ / 8 contacts', 'Pregnant women with at least 4 (now 8) antenatal contacts'],
  ['Skilled birth attendance (SBA)', 'Births attended by skilled health personnel'],
  ['Institutional delivery rate', 'Births in a health facility'],
  ['Low birth weight (LBW)', 'Live births under 2,500 g'],
  ['Contraceptive prevalence (mCPR)', 'Women 15–49 using modern contraception'],
  ['Unmet need for family planning', 'Fecund women wanting to delay/limit births, not using contraception'],
  ['ORS + zinc coverage', 'Under-5 diarrhoea episodes treated with ORS and zinc'],
  ['Care-seeking for pneumonia', 'Under-5 suspected pneumonia taken to a health facility'],
  ['Vitamin A supplementation', 'Children 6–59 months receiving vitamin A in past 6 months'],
  ['MUAC screening coverage', 'Children 6–59 months screened; SAM = MUAC < 11.5 cm or oedema'],
];
