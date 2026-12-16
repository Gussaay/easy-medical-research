// When the originality check may give a verdict (Dr Qusay's question, 16 Dec 2026:
// "2 full texts of 69 and it still says Low"). The band (Low, Moderate, High) is
// given only when at least half the references were read, as a full text or an
// abstract, and then always with that coverage beside it. Under half, the check
// says how many it read and that this is too few to judge, and shows the overlap
// it found in what it read, with no band. Pure, so it is tested.
import { bandFor } from './similarityReport.js';

export const readOf = (c = {}) => (c.full || 0) + (c.abstracts || 0);

/** True when under half the references were read, or none at all. */
export const thinCoverage = (c = {}) => readOf(c) === 0 || ((c.refs || 0) > 0 && readOf(c) < c.refs / 2);

export function originalityVerdict(result) {
  const c = result?.coverage || {};
  const read = readOf(c);
  const refs = c.refs || 0;
  const index = result?.index ?? 0;
  if (thinCoverage(c)) {
    const en = refs
      ? `Read ${read} of ${refs} references, too few to judge originality`
      : 'Your reference list could not be read, so originality cannot be judged';
    const ar = refs
      ? `قُرئ ${read} من ${refs} مرجعًا، وهذا أقل من أن يُحكم به على الأصالة`
      : 'تعذّرت قراءة قائمة المراجع، فلا يمكن الحكم على الأصالة';
    return {
      judged: false, band: null, color: '#64748B', read, refs, index,
      en, ar,
      overlapEn: `${index}% overlap in the ${read} that were read`,
      overlapAr: `تشابه ${index}% في الـ${read} المقروءة`,
      shortEn: refs ? `Read ${read} of ${refs}, too few to judge` : 'Reference list not read',
      shortAr: refs ? `قُرئ ${read} من ${refs}، أقل من أن يُحكم` : 'لم تُقرأ قائمة المراجع',
    };
  }
  const [band, color] = bandFor(index);
  const bandAr = { 'No matches': 'لا تطابق', Low: 'منخفض', Moderate: 'متوسط', High: 'مرتفع', 'Very high': 'مرتفع جدًا' }[band] || band;
  return {
    judged: true, band, color, read, refs, index,
    en: `${band}: ${index}% similarity, with ${read} of ${refs} references read`,
    ar: `${bandAr}: تشابه ${index}%، مع قراءة ${read} من ${refs} مرجعًا`,
    overlapEn: `${index}% similarity in checked sources`,
    overlapAr: `تشابه ${index}% في المصادر المفحوصة`,
    shortEn: `${band} · ${index}% (${read} of ${refs} read)`,
    shortAr: `${bandAr} · ${index}% (قُرئ ${read} من ${refs})`,
  };
}
