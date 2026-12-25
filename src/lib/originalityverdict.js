// When the originality check may give a verdict (Dr Qusay's question, 16 Dec 2026:
// "2 full texts of 69 and it still says Low"). The band (low, moderate, high) is
// given only when at least half the references were read, as a full text or an
// abstract, and then always with that coverage beside it. Under half, the check
// says how many it read and that this is too few to judge, and shows the overlap
// it found in what it read, with no band. Pure, so it is tested.
//
// From 18 Dec 2026 the band is the headline and the exact figure is available on
// demand: a bare percentage invites people to read 2.4% as "I am original", and
// the per-source list is the real defence if the paper is ever questioned.
import { BANDS, bandFor } from './similarityReport.js';
import { plural, readOf } from './coverage.js';

// The definition of "read" lives in coverage.js, so the band, the card and the breakdown
// cannot drift apart (1.0.174: three totals for one list of 69).
export { readOf };

/** True when under half the references were read, or none at all. */
export const thinCoverage = (c = {}) => readOf(c) === 0 || ((c.refs || 0) > 0 && readOf(c) < c.refs / 2);

const BAND_AR = { Low: 'منخفض', Moderate: 'متوسط', High: 'عالي' };

/** Which of the three steps of the indicator the figure sits on: 0 low, 1 moderate, 2 high. */
export const bandStep = (index = 0) => {
  const i = BANDS.findIndex((b) => index < b.upTo);
  return i < 0 ? BANDS.length - 1 : i;
};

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
      judged: false, band: null, bandAr: null, step: null, color: '#64748B', read, refs, index, none: index === 0,
      en, ar,
      detailEn: refs ? `${read} of ${refs} ${plural(refs, 'reference', 'references')} read` : 'No reference could be read',
      detailAr: refs ? `قُرئ ${read} من ${refs} مرجعًا` : 'تعذّرت قراءة أي مرجع',
      exactEn: `${index}% overlap in the ${read} that ${plural(read, 'was', 'were')} read`,
      exactAr: `تشابه ${index}% في الـ${read} المقروءة`,
      overlapEn: `${index}% overlap in the ${read} that were read`,
      overlapAr: `تشابه ${index}% في الـ${read} المقروءة`,
      shortEn: refs ? `Read ${read} of ${refs}, too few to judge` : 'Reference list not read',
      shortAr: refs ? `قُرئ ${read} من ${refs}، أقل من أن يُحكم` : 'لم تُقرأ قائمة المراجع',
    };
  }
  const [band, color] = bandFor(index);
  const bandAr = BAND_AR[band] || band;
  return {
    judged: true, band, bandAr, step: bandStep(index), color, read, refs, index, none: index === 0,
    // The headline: the band, never the number.
    en: `${band} similarity`,
    ar: `تشابه ${bandAr}`,
    // The coverage that gives the band its meaning.
    detailEn: `${read} of ${refs} ${plural(refs, 'reference', 'references')} read`,
    detailAr: `قُرئ ${read} من ${refs} مرجعًا`,
    // On demand only.
    exactEn: `${index}% similarity in checked sources`,
    exactAr: `تشابه ${index}% في المصادر المفحوصة`,
    overlapEn: `${index}% similarity in checked sources`,
    overlapAr: `تشابه ${index}% في المصادر المفحوصة`,
    shortEn: `${band} · ${read} of ${refs} read`,
    shortAr: `${bandAr} · قُرئ ${read} من ${refs}`,
  };
}

/**
 * The same result as anyone would say it: what was compared with what, what was found, and why the
 * number of references read is smaller than the list ("What is meant by originality low, and why only
 * 53 of 69", phone test, 25 Dec 2026). { en, ar, moreEn, moreAr }.
 */
export function originalityPlain(result) {
  const v = originalityVerdict(result);
  const { read, refs } = v;
  const rest = Math.max(0, refs - read);
  const similar = result?.coverage?.similar || 0;
  const head = !v.judged ? ['Not enough could be read to say', 'لم يُقرأ ما يكفي للحكم']
    : v.none ? ['No passage matches the papers it was compared with', 'لا مقطع يطابق الأوراق التي قورن بها']
      : [['Few', 'مقاطع قليلة تطابق'], ['Some', 'بعض المقاطع تطابق'], ['Many', 'مقاطع كثيرة تطابق']].map(([en, ar]) => [`${en} passages match other papers`, `${ar} أوراقًا أخرى`])[v.step];
  return {
    en: head[0], ar: head[1],
    moreEn: !refs ? 'Your reference list could not be read, so your paper was not compared with it.'
      : `Your wording was compared with ${read} of your ${refs} references${similar ? ` and ${similar} similar ${plural(similar, 'paper', 'papers')}` : ''}.${rest ? ` The other ${rest} ${plural(rest, 'has', 'have')} no abstract or full text online to compare with, such as books, reports and web pages.` : ''}`,
    moreAr: !refs ? 'تعذّرت قراءة قائمة مراجعك، فلم تُقارن بها ورقتك.'
      : `قورنت صياغتك بـ${read} من مراجعك الـ${refs}${similar ? ` و${similar} أوراق مشابهة` : ''}.${rest ? ` أما الباقي (${rest}) فلا ملخص له ولا نص كامل على الإنترنت يُقارن به، مثل الكتب والتقارير وصفحات الويب.` : ''}`,
  };
}

/** What the check is for, in one breath. */
export const ORIGINALITY_WHY = ['It looks for wording that is close to papers already published, so you can reword it or cite it before a journal or your university runs its own check. It never says that anything was copied.',
  'يبحث عن صياغة قريبة من أوراق منشورة، لتعيد صياغتها أو تستشهد بها قبل أن تُجري المجلة أو جامعتك فحصها. ولا يقول أبدًا إن شيئًا نُسخ.'];
