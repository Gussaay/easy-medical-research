// The review workspace, "Studies" (step 4 of the simpler flow, 23 Dec 2026). One review holds its
// search, its screening, its extraction and its pooled results, where the app had three pages that
// did not know of each other: a pipeline, a screening page that forgot its records when you left it,
// and a meta-analysis page whose numbers were shared by every review.
import { prismaCounts, prismaForMeta } from './pipeline.js';

/** What a project is made of: the studies of others ('review'), one patient ('case'), or its own data ('data'). */
export function studyOf(project) {
  if (['review', 'case', 'data'].includes(project?.study)) return project.study;
  const design = project?.manuscript?.analysis?.design?.id;
  return design === 'sr' ? 'review' : design === 'case-report' ? 'case' : 'data';
}

export const STUDY_KINDS = [
  { id: 'data', en: 'My own data', ar: 'بياناتي' },
  { id: 'review', en: 'A review of studies', ar: 'مراجعة لدراسات' },
  { id: 'case', en: 'A case report', ar: 'تقرير حالة' },
];

// ---------- the four parts of a review ----------

export const REVIEW_PARTS = [
  { id: 'gather', en: 'Gather', ar: 'الجمع' },
  { id: 'screen', en: 'Screen', ar: 'الفرز' },
  { id: 'extract', en: 'Extract', ar: 'الاستخراج' },
  { id: 'combine', en: 'Combine', ar: 'الدمج' },
];
/** The pages inside Extract and Combine. The first is the one that opens. */
export const REVIEW_PAGES = {
  extract: ['texts', 'extract', 'rob'],
  combine: ['meta', 'prisma', 'chapter', 'advanced'],
};

export const studyLabel = (r) => [r?.authors?.[0]?.family || String(r?.title || 'Study').split(/\s+/).slice(0, 3).join(' '), r?.year].filter(Boolean).join(' ');

/** The counts the whole workspace shows, all from the review itself. */
export function reviewCounts(review) {
  if (!review) return { found: 0, duplicates: 0, records: 0, toScreen: 0, included: 0, excluded: 0, texts: 0 };
  const c = prismaCounts(review);
  return {
    found: c.identified, duplicates: c.duplicates, records: (review.records || []).length, toScreen: c.notScreened,
    included: c.included, excluded: c.excludedScreen + c.excludedFull, texts: c.assessed - c.excludedFull,
  };
}

const filled = (v) => String(v ?? '').trim() !== '';
/** A row of the meta-analysis with numbers in it: a study's name alone is not a result. */
export const rowHasNumbers = (r) => ['a', 'c', 'm1', 'm2', 'est'].some((k) => filled(r?.[k]));

/**
 * Where each part stands: 'done', 'now' or 'later', with its counts.
 * Nothing here is a judgement of the work: a part is done when nothing in it is left undecided.
 */
export function reviewParts(review, work = {}) {
  const c = reviewCounts(review);
  const list = (v) => (Array.isArray(v) ? v : []);
  const judged = list(work.robAssessments).filter((r) => filled(r.study) && (r.domains || []).length && r.domains.every(Boolean)).length;
  const pooled = list(work.metaStudies).filter(rowHasNumbers).length;
  const extracted = list(work.extractions).length;
  const has = {
    gather: Boolean(review) && c.records > 0 && review.state !== 'harvesting',
    screen: c.records > 0 && c.toScreen === 0,
    extract: c.included > 0 && c.toScreen === 0 && judged >= c.included,
    combine: pooled >= 2 || Boolean(review?.review),
  };
  const now = REVIEW_PARTS.find((p) => !has[p.id])?.id || 'combine';
  return REVIEW_PARTS.map((p) => ({ ...p, state: has[p.id] ? 'done' : p.id === now ? 'now' : 'later', judged, pooled, extracted, ...c }));
}
export const partNow = (review, work) => reviewParts(review, work).find((p) => p.state === 'now')?.id || 'combine';

// ---------- decisions in the order they were made ----------

/** The records you decided, oldest first, in the shape the learning order and the stop rule read. */
export function labelledOf(review, abstracts = {}) {
  const screen = review?.screen || {};
  return (review?.records || [])
    .filter((r) => screen[r.id]?.decision)
    .map((r, i) => ({ paper: { ...r, abstract: abstracts[r.id] || '' }, label: screen[r.id].decision, reason: screen[r.id].reason || '', at: screen[r.id].at || 0, i }))
    .sort((a, b) => a.at - b.at || a.i - b.i);
}

export const EXCLUDE_REASONS = ['Wrong population', 'Wrong intervention', 'Wrong outcome', 'Wrong design', 'Not primary research', 'Duplicate', 'Language'];

/** The included studies that have no row yet, as empty rows named after them. */
export function missingRows(rows = [], kept = [], blank = () => ({}), nameKey = 'label') {
  const have = new Set((rows || []).flatMap((r) => [r.recordId, String(r[nameKey] || '').trim().toLowerCase()]).filter(Boolean));
  return kept.filter((r) => !have.has(r.id) && !have.has(studyLabel(r).toLowerCase())).map((r) => ({ ...blank(), [nameKey]: studyLabel(r), recordId: r.id }));
}

/** The PRISMA numbers of a review: the app's own counts, with what you add by hand for registers and other sources. */
export function prismaOf(review, byHand = {}) {
  const auto = prismaForMeta(prismaCounts(review));
  return { ...auto, registers: Number(byHand?.registers) || 0, other: Number(byHand?.other) || 0 };
}

// ---------- numbers entered before each review had its own ----------

export const WORK_PARTS = ['metaStudies', 'prisma', 'robAssessments', 'gradeRows', 'extractions', 'dtaStudies', 'networkContrasts'];
const EXAMPLE_NAMES = new Set(['study a 2020', 'study b 2022', 'study a', 'study b', '']);

/** What of the shared numbers is the person's own work, not the examples the old page opened with. */
export function earlierWork(read) {
  const out = {};
  const list = (k) => { const v = read(k); return Array.isArray(v) ? v.filter(Boolean) : []; };
  const rows = list('metaStudies');
  if (rows.some((r) => !EXAMPLE_NAMES.has(String(r.label || '').trim().toLowerCase()))) out.metaStudies = rows;
  if (list('robAssessments').length) out.robAssessments = list('robAssessments');
  const grade = list('gradeRows');
  if (grade.some((g) => filled(g.outcome) && !(g.outcome === 'Mortality' && /^RR 0\.82/.test(g.effect || '')))) out.gradeRows = grade;
  if (list('extractions').length) out.extractions = list('extractions');
  const dta = list('dtaStudies');
  if (dta.some((r) => !EXAMPLE_NAMES.has(String(r.label || '').trim().toLowerCase()))) out.dtaStudies = dta;
  const net = list('networkContrasts');
  if (net.some((r) => !/^(Placebo|Drug [AB]|)$/.test(String(r.treat1 || '')) || !/^(Placebo|Drug [AB]|)$/.test(String(r.treat2 || '')))) out.networkContrasts = net;
  return out;
}

// ---------- one address ----------

const META_TABS = { meta: 'at=combine&show=meta', advanced: 'at=combine&show=advanced', prisma: 'at=combine&show=prisma', rob: 'at=extract&show=rob', extract: 'at=extract&show=extract' };
const PIPE_PARTS = { gather: 'at=gather', screen: 'at=screen', prisma: 'at=combine&show=prisma', oa: 'at=extract&show=texts', review: 'at=combine&show=chapter' };

/** Where the three old pages' links lead now. */
export function studiesUrl(pathname, search = '') {
  const q = new URLSearchParams(search);
  if (pathname === '/screening') return '/studies?at=screen';
  if (pathname === '/meta') return `/studies?${META_TABS[q.get('tab')] || META_TABS.meta}`;
  const topic = q.get('topic');
  const part = PIPE_PARTS[String(q.get('open') || '').split(',')[0]];
  const query = [topic ? `topic=${encodeURIComponent(topic)}` : '', part || ''].filter(Boolean).join('&');
  return `/studies${query ? `?${query}` : ''}`;
}
