// Reference-list flags: one pass over a list of references, next to the
// retraction check that is already in the Library. OpenAlex (CC0, keyless)
// says what kind of work each DOI is, how often it has been cited and its
// year; from that the app marks preprints, items that are not research
// papers, papers no one has cited after some years, and the median year of
// the list. Each flag names OpenAlex as its source and is something to look
// at, never a verdict on the paper. A paper OpenAlex could not check keeps
// no flag. Pure: no network and no storage here.

/** OpenAlex work types that are not research papers or reviews. */
export const NON_RESEARCH = new Set(['editorial', 'letter', 'erratum', 'paratext', 'retraction', 'peer-review', 'other', 'supplementary-materials']);

/** How old an uncited paper must be before "not cited" says anything. */
export const QUIET_YEARS = 3;

const NAMES = {
  editorial: ['an editorial', 'افتتاحية'],
  letter: ['a letter', 'رسالة إلى المحرر'],
  erratum: ['a correction notice', 'تصويب'],
  paratext: ['front or back matter', 'مادة ملحقة بالعدد'],
  retraction: ['a retraction notice', 'إشعار سحب'],
  'peer-review': ['a peer-review report', 'تقرير تحكيم'],
  'supplementary-materials': ['supplementary material', 'مواد ملحقة'],
  other: ['not a research paper', 'ليست ورقة بحثية'],
};

/** The flags for one saved paper (after a check stored workType, citedBy and year on it). */
export function flagsFor(paper = {}, { now = new Date().getFullYear() } = {}) {
  const flags = [];
  const type = String(paper.workType || '').toLowerCase();
  if (type === 'preprint') {
    flags.push({ id: 'preprint', en: 'Preprint: not peer reviewed yet', ar: 'نسخة أولية: لم تُحكَّم بعد', tone: 'warn' });
  } else if (NON_RESEARCH.has(type)) {
    const [en, ar] = NAMES[type] || NAMES.other;
    flags.push({ id: 'non-research', en: `Not a research paper: ${en}`, ar: `ليست ورقة بحثية: ${ar}`, tone: 'warn' });
  }
  const year = Number(paper.year) || 0;
  if (paper.citedBy === 0 && year && now - year >= QUIET_YEARS) {
    flags.push({ id: 'uncited', en: `No paper has cited it in ${now - year} years`, ar: `لم تستشهد بها أي ورقة خلال ${now - year} سنوات`, tone: 'info' });
  }
  return flags;
}

/** Median of a list of numbers (null when empty). */
export function median(values = []) {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : Math.round((v[mid - 1] + v[mid]) / 2);
}

/** One summary of a reference list: what was checked, what was flagged, and its median year. */
export function listSummary(papers = [], { now = new Date().getFullYear() } = {}) {
  const checked = papers.filter((p) => p.workType !== undefined && p.workType !== null);
  const counts = { preprint: 0, 'non-research': 0, uncited: 0, retracted: 0 };
  for (const p of papers) {
    if (p.retracted === true) counts.retracted += 1;
    for (const f of flagsFor(p, { now })) counts[f.id] += 1;
  }
  const years = papers.map((p) => Number(p.year)).filter((y) => y > 1800 && y <= now + 1);
  const med = median(years);
  const recent = years.filter((y) => now - y <= 5).length;
  return {
    total: papers.length, checked: checked.length, counts,
    medianYear: med, medianAge: med == null ? null : now - med,
    recentShare: years.length ? recent / years.length : null,
    flagged: counts.preprint + counts['non-research'] + counts.uncited + counts.retracted,
  };
}

/** One line for the trust report and the reference report. */
export function summaryLine(s, ar = false) {
  if (!s.total) return ar ? 'لا مراجع محفوظة بعد' : 'No saved references yet';
  const parts = [];
  const add = (n, en, arw) => { if (n) parts.push(ar ? `${n} ${arw}` : `${n} ${en}${n === 1 ? '' : 's'}`); };
  add(s.counts.preprint, 'preprint', 'نسخة أولية');
  add(s.counts['non-research'], 'non-research item', 'ليست بحثية');
  add(s.counts.uncited, 'uncited older paper', 'غير مستشهد بها');
  const flags = parts.length ? parts.join(', ') : (ar ? 'لا علامات' : 'no flags');
  const year = s.medianYear == null ? '' : (ar ? `، سنة النشر الوسيطة ${s.medianYear}` : `, median year ${s.medianYear}`);
  const of = ar ? `فُحص ${s.checked} من ${s.total}` : `${s.checked} of ${s.total} checked`;
  return `${of}: ${flags}${year}`;
}
