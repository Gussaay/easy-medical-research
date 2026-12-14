// Answer honesty, rules 1-3 of the owner's plan of 2026-12-13. Pure functions,
// no model calls. Adapted from the developers' honesty.js; two changes:
//  - the side-mention count is whole-word (the original counted substrings,
//    so "sp" matched inside "spo2"), and counts synonyms from synonyms.js;
//  - classifySource also reads Europe PMC publication types, the JATS
//    article type and the title, and still fails closed to OTHER.
// Rule 1: a claim type may only cite certain source types (PERMITTED).
// Rule 2: policy, recommendation and dose claims need a recent enough source.
// Rule 3: a passage that only mentions the subject in passing (background,
//         one or two mentions) cannot carry a claim about it.
import { EN_SYN } from './synonyms.js';

export const SOURCE_CLASSES = ['GUIDELINE', 'POLICY', 'SYSTEMATIC_REVIEW', 'PRIMARY_STUDY', 'OTHER'];
export const CLAIM_TYPES = ['POLICY', 'GUIDELINE_RECOMMENDATION', 'DOSE_OR_THRESHOLD', 'EFFECT_SIZE', 'BACKGROUND', 'NONE'];

// Amendment adopted 2026-12-13: EFFECT_SIZE may cite a guideline, labelled
// as guideline-summarised, never presented as a study finding.
export const PERMITTED = {
  POLICY: ['GUIDELINE', 'POLICY'],
  GUIDELINE_RECOMMENDATION: ['GUIDELINE', 'POLICY'],
  DOSE_OR_THRESHOLD: ['GUIDELINE', 'POLICY', 'SYSTEMATIC_REVIEW'],
  EFFECT_SIZE: ['PRIMARY_STUDY', 'SYSTEMATIC_REVIEW', 'GUIDELINE'],
  BACKGROUND: ['GUIDELINE', 'POLICY', 'SYSTEMATIC_REVIEW', 'PRIMARY_STUDY'],
  NONE: SOURCE_CLASSES,
};

export const CONFIG = {
  policyWindowYears: 5,
  recommendationWindowYears: 7,
  doseWindowYears: 7,
  sideMention: {
    maxMentionsAbsolute: 2,
    minMentionsPer1000: 3,
    // section types from jats.js sectionType(); 'background' kept for other sources
    backgroundSections: ['background', 'introduction', 'discussion'],
  },
};

const lower = (s) => String(s || '').toLowerCase();

/**
 * doc: { id, doi, publisher, series, kind, studyType, pubTypes[], type, title }
 * allowList: [{ publisher } | { series } | { id } | { doi }, kind?: 'policy' ]
 * Fail closed: anything not resolved is OTHER, never GUIDELINE.
 */
const GUIDELINE_TITLE = /\bguidelines?\b|intersociety consensus|expert consensus|consensus (statement|on|for|report|recommendations)|\brecommendations?\b|position (paper|statement)/;

export function classifySource(doc, allowList = []) {
  const hit = allowList.find((a) => (a.publisher && a.publisher === doc.publisher) || (a.series && a.series === doc.series)
    || (a.id && a.id === doc.id) || (a.doi && lower(a.doi) === lower(doc.doi)));
  if (hit) return (hit.kind || doc.kind) === 'policy' ? 'POLICY' : 'GUIDELINE';
  const pub = (doc.pubTypes || []).map(lower).join(' | ');
  const title = lower(doc.title);
  // Open guideline articles (2026-12-14, the owner's choice to load guidelines in
  // bulk from open sources): a journal article that the index tags as a guideline
  // or consensus statement AND whose own title says it gives recommendations.
  // Both are needed, because the index also tags study papers this way.
  if (/practice guideline|(^| \| )guideline|consensus statement|consensus development conference/.test(pub)
    && GUIDELINE_TITLE.test(title)) return 'GUIDELINE';
  const study = `${lower(doc.studyType)} | ${pub}`;
  if (/systematic review|meta-analys/.test(study) || /systematic review|meta-analys/.test(title)) return 'SYSTEMATIC_REVIEW';
  // protocols, narrative and scoping reviews, editorials, letters: no findings of their own
  if (/protocol|editorial|comment|letter|news|erratum|correction|retract/.test(`${study} ${lower(doc.type)}`)) return 'OTHER';
  if (/\bprotocol\b|scoping review|narrative review|a review\b|: review\b|literature review/.test(title)) return 'OTHER';
  if (/trial|cohort|case-control|cross-sectional|surveillance|case series|observational|comparative study|evaluation stud|validation stud|multicenter|twin study/.test(study)) return 'PRIMARY_STUDY';
  if (/review/.test(study) || /review-article/.test(lower(doc.type))) return 'OTHER';
  // a JATS research article that none of the above caught: an original study
  if (lower(doc.type) === 'research-article' || /randomi[sz]ed|cohort|cross-sectional|case-control|prospective|retrospective|trial\b/.test(title)) return 'PRIMARY_STUDY';
  return 'OTHER';
}

/** version date > publication date > publication year > ingest date. */
export function effectiveDate(doc) {
  if (doc.versionDate) return { date: doc.versionDate, source: 'version' };
  if (doc.publicationDate) return { date: doc.publicationDate, source: 'publication' };
  // a bare year counts from its first day, so the window never runs long
  if (Number(doc.year)) return { date: `${Number(doc.year)}-01-01`, source: 'publication_year' };
  return { date: doc.ingestDate || null, source: 'ingest' };
}

const WINDOW = { POLICY: 'policyWindowYears', GUIDELINE_RECOMMENDATION: 'recommendationWindowYears', DOSE_OR_THRESHOLD: 'doseWindowYears' };

export function recencyOk(claimType, passage, today = new Date()) {
  const key = WINDOW[claimType];
  if (!key) return { ok: true };
  if (passage.superseded) return { ok: false, reason: 'superseded' };
  if (passage.inForceOverride) return { ok: true, override: true };
  if (!passage.effectiveDate || passage.dateSource === 'ingest') return { ok: false, reason: 'unknown_age' };
  const ageYears = (today - new Date(passage.effectiveDate)) / 3.15576e10;
  return ageYears <= CONFIG[key] ? { ok: true } : { ok: false, reason: 'stale_only_source', ageYears: +ageYears.toFixed(1) };
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The entity and its synonyms, lower case, longest first. */
export function names(entity, extra = []) {
  const e = lower(entity).trim();
  if (!e) return [];
  const out = new Set([e, ...extra.map(lower)]);
  for (const w of e.split(/\s+/)) if (EN_SYN[w] && e.split(/\s+/).length === 1) out.add(lower(EN_SYN[w]));
  for (const [k, v] of Object.entries(EN_SYN)) if (lower(v) === e) out.add(k);
  return [...out].filter(Boolean).sort((a, b) => b.length - a.length);
}

/** Whole-word count of any of the names (a plural s/es is allowed). Overlaps count once. */
export function countMentions(text, list) {
  let t = ` ${lower(text)} `;
  let n = 0;
  for (const name of list) {
    const re = new RegExp(`(^|[^a-z0-9])${esc(name)}(?:e?s)?(?=[^a-z0-9]|$)`, 'g');
    t = t.replace(re, (m, pre) => { n += 1; return `${pre}\u0000`; });
  }
  return n;
}

const isBackground = (passage) => {
  const s = lower(passage.sectionType || passage.section);
  if (!s || s === 'other' || s === 'unknown') return true;
  return CONFIG.sideMention.backgroundSections.some((b) => s === b || s.includes(b));
};

export function sideMention(entity, passage) {
  const list = names(entity, passage.synonyms?.[entity] || []);
  const text = passage.text || '';
  const mentions = countMentions(text, list);
  const tokens = text.split(/\s+/).filter(Boolean).length || 1;
  const per1000 = (mentions / tokens) * 1000;
  const inTitle = countMentions(`${passage.heading || ''} ${passage.paperTitle || passage.title || ''}`, list) > 0;
  const bg = isBackground(passage);
  const isSide = !inTitle && bg && mentions <= CONFIG.sideMention.maxMentionsAbsolute && per1000 < CONFIG.sideMention.minMentionsPer1000;
  return { isSide, mentions, per1000: +per1000.toFixed(2), inTitle, section: passage.sectionType || passage.section || 'unknown' };
}

/** One claim vs its cited passage -> keep or drop, with the reason logged. */
export function checkClaim({ claimType, entity, passage, today }) {
  const type = CLAIM_TYPES.includes(claimType) ? claimType : 'BACKGROUND';
  if (type === 'NONE') return { keep: true };
  if (!PERMITTED[type].includes(passage.sourceClass)) {
    return { keep: false, reason: 'class_mismatch', required: PERMITTED[type], matched: passage.sourceClass || 'OTHER' };
  }
  const rec = recencyOk(type, passage, today);
  if (!rec.ok) return { keep: false, ...rec };
  if (entity) {
    const sm = sideMention(entity, passage);
    if (sm.isSide) return { keep: false, reason: 'side_mention', ...sm };
  }
  return { keep: true, label: type === 'EFFECT_SIZE' && passage.sourceClass === 'GUIDELINE' ? 'guideline-summarised' : undefined };
}

export const REFUSAL_TEXT = {
  missingClass: {
    en: 'This needs a guideline or official policy document. The library has none for this question.',
    ar: 'هذا يحتاج دليلاً إرشادياً أو وثيقة سياسة رسمية، ولا يوجد أي منهما في المكتبة لهذا السؤال.',
  },
  noGuideline: {
    en: 'The library has no guideline or official policy document on this. What it does have is research papers, which cannot establish a national recommendation.',
    ar: 'لا يوجد في المكتبة دليل إرشادي أو وثيقة سياسة رسمية عن هذا. الموجود أوراق بحثية، وهي لا تثبت توصية وطنية.',
  },
  stale: {
    en: 'The only sources in the library on this are too old to say what applies now.',
    ar: 'المصادر الوحيدة في المكتبة عن هذا قديمة جداً لتحديد ما هو معمول به الآن.',
  },
  noNational: {
    en: 'The library has no Sudan national guideline or Ministry policy document on this, so it cannot say what the national policy is.',
    ar: 'لا يوجد في المكتبة دليل وطني سوداني أو وثيقة سياسة من وزارة الصحة عن هذا، لذلك لا يمكنها تحديد السياسة الوطنية.',
  },
  missingStudy: {
    en: 'This needs an original study or a systematic review. The library\'s papers on this are narrative reviews or commentary, which cannot back the claim.',
    ar: 'هذا يحتاج دراسة أصلية أو مراجعة منهجية. أوراق المكتبة عن هذا مراجعات سردية أو تعليقات، ولا تكفي لإثبات المعلومة.',
  },
  outOfScope: {
    en: 'This question is outside child health, so the library cannot answer it.',
    ar: 'هذا السؤال خارج نطاق صحة الطفل، لذلك لا تستطيع المكتبة الإجابة عنه.',
  },
  notInLibrary: {
    en: 'The library does not hold the study you named, so it cannot report what that study found.',
    ar: 'لا تحتوي المكتبة على الدراسة التي ذكرتها، لذلك لا يمكنها نقل ما توصلت إليه.',
  },
  offPoint: {
    en: 'The library\'s papers mention this subject but do not answer this question.',
    ar: 'أوراق المكتبة تذكر هذا الموضوع لكنها لا تجيب عن هذا السؤال.',
  },
  methods: {
    en: 'This library answers clinical questions, not research-methods questions. Methods are covered in the Learn section.',
    ar: 'هذه المكتبة تجيب عن الأسئلة السريرية لا أسئلة مناهج البحث. المناهج موجودة في قسم التعلم.',
  },
};

/** Which refusal fits the dropped claims: guideline-type gaps first, then age. */
export function refusalFor(drops) {
  const needsGuide = drops.some((d) => d.reason === 'class_mismatch' && ['POLICY', 'GUIDELINE_RECOMMENDATION'].includes(d.claimType));
  if (needsGuide) return 'noGuideline';
  const mismatch = drops.filter((d) => d.reason === 'class_mismatch');
  // effect and background claims refused because their only sources were
  // reviews or commentary: say a study is missing, not a guideline (2026-12-13)
  if (mismatch.length && mismatch.every((d) => ['EFFECT_SIZE', 'BACKGROUND'].includes(d.claimType))) return 'missingStudy';
  if (mismatch.length) return 'missingClass';
  if (drops.some((d) => ['stale_only_source', 'superseded', 'unknown_age'].includes(d.reason))) return 'stale';
  return null;
}

export function refusalLogRow(e) {
  return {
    ts: e.ts || new Date().toISOString(), kind: e.kind, reason: e.reason,
    claimType: e.claimType || null, requiredClass: e.requiredClass || null,
    matchedClass: e.matchedClass || null, missingClass: e.missingClass || null,
    entity: e.entity || null, source: e.source || null,
    nearestScore: e.nearestScore ?? null, topicGuess: e.topicGuess || null,
    corpusVersion: e.corpusVersion || null, model: e.model || null,
    testQuestionId: e.testQuestionId || null,
  };
}
