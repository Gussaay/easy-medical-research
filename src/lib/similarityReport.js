// Turnitin-style similarity report (honest version): overall index,
// per-source breakdown, highlighted passages, exclusion filters.
// Sources are only what the user provides (library + pasted text) —
// the report states its coverage. Pure — tested.
import { wordsOf, shingles } from './originality.js';

export function similarityReport(draft, sources, options = {}) {
  const {
    excludeQuotes = false,
    excludeBibliography = false,
    excludeMethods = false,
    minMatchWords = 8,
  } = options;

  let text = draft;
  if (excludeBibliography) {
    text = text.split(/\n\s*(?:#+\s*)?(?:references|bibliography|reference list|works cited|المراجع|قائمة المراجع|المصادر والمراجع)\s*:?\s*\n/i)[0];
  }
  if (excludeQuotes) {
    text = text.replace(/["“«][^"”»]{20,}["”»]/g, ' ');
  }

  const draftWords = wordsOf(text);
  const totalWords = draftWords.length;
  const owner = new Array(totalWords).fill(-1); // source index per word
  // Words inside standard methods wording that every paper uses do not count.
  const exempt = excludeMethods ? methodsMask(draftWords) : new Array(totalWords).fill(false);

  const perSource = sources.map((source, sourceIndex) => {
    const sourceWords = wordsOf(source.text);
    if (sourceWords.length < minMatchWords || totalWords < minMatchWords) {
      return { ...source, matchedWords: 0, percent: 0, passages: [] };
    }
    const sourceSet = new Set(shingles(sourceWords, minMatchWords).keys());
    const covered = new Array(totalWords).fill(false);
    for (let i = 0; i + minMatchWords <= totalWords; i += 1) {
      if (sourceSet.has(draftWords.slice(i, i + minMatchWords).join(' '))) {
        for (let j = i; j < i + minMatchWords; j += 1) {
          if (exempt[j]) continue;
          covered[j] = true;
          if (owner[j] === -1) owner[j] = sourceIndex;
        }
      }
    }
    const matchedWords = covered.filter(Boolean).length;
    const passages = [];
    let start = -1;
    for (let i = 0; i <= totalWords; i += 1) {
      if (covered[i] && start < 0) start = i;
      if (!covered[i] && start >= 0) {
        passages.push(draftWords.slice(start, i).join(' '));
        start = -1;
      }
    }
    return {
      ...source,
      matchedWords,
      percent: totalWords ? Math.round((matchedWords / totalWords) * 1000) / 10 : 0,
      passages: passages.sort((a, b) => b.length - a.length).slice(0, 10),
    };
  }).sort((a, b) => b.matchedWords - a.matchedWords);

  const matchedTotal = owner.filter((o) => o !== -1).length;
  const index = totalWords ? Math.round((matchedTotal / totalWords) * 1000) / 10 : 0;
  // The index split by kind of source, each word counted once (so the parts add up to the index).
  const fromCount = {};
  owner.forEach((o) => { if (o !== -1) { const k = sources[o]?.from || 'other'; fromCount[k] = (fromCount[k] || 0) + 1; } });
  const byFrom = Object.fromEntries(Object.entries(fromCount).map(([k, n]) => [k, Math.round((n / totalWords) * 1000) / 10]));

  // Highlighted segments: runs of same owner
  const segments = [];
  let start = 0;
  for (let i = 1; i <= totalWords; i += 1) {
    if (i === totalWords || owner[i] !== owner[start]) {
      segments.push({
        text: draftWords.slice(start, i).join(' '),
        source: owner[start],
      });
      start = i;
    }
  }

  const band = bandFor(index);

  return {
    index,
    band: band[0],
    bandColor: band[1],
    totalWords,
    matchedWords: matchedTotal,
    byFrom,
    perSource: perSource.filter((s) => s.matchedWords > 0),
    segments,
    coverage: `Checked against ${sources.length} source(s) you provided `
      + '(saved library abstracts + pasted text). This screen cannot see '
      + 'student papers or paywalled publisher text, so a commercial '
      + 'checker may report a higher index.',
    exemptWords: exempt.filter(Boolean).length,
    filters: { excludeQuotes, excludeBibliography, excludeMethods, minMatchWords },
  };
}

// Stock wording of the methods and ethics sections, in English and Arabic.
// Matching it is expected and says nothing about copying.
export const STANDARD_METHODS = [
  'ethical approval was obtained from',
  'the study was approved by the ethics committee',
  'was approved by the research ethics committee of',
  'informed consent was obtained from all participants',
  'written informed consent was obtained from',
  'verbal consent was obtained from',
  'in accordance with the declaration of helsinki',
  'confidentiality of the data was maintained',
  'data were analysed using',
  'data were analyzed using',
  'statistical analysis was performed using',
  'data were entered and analysed using',
  'data were entered and analyzed using',
  'statistical package for the social sciences',
  'spss version',
  'p value of less than 0.05 was considered statistically significant',
  'p 0.05 was considered statistically significant',
  'was considered statistically significant',
  'categorical variables were presented as frequencies and percentages',
  'continuous variables were presented as mean and standard deviation',
  'descriptive statistics were used to describe',
  'the chi square test was used to',
  'chi-square test was used to compare',
  'a descriptive cross-sectional study was conducted',
  'a cross-sectional study was conducted',
  'a pre-tested structured questionnaire was used',
  'a structured questionnaire was used to collect data',
  'the sample size was calculated using the formula',
  'the inclusion criteria were',
  'the exclusion criteria were',
  'تمت الموافقة على الدراسة من لجنة الأخلاقيات',
  'تم الحصول على الموافقة الأخلاقية من',
  'تم الحصول على موافقة مستنيرة من جميع المشاركين',
  'تم الحصول على الموافقة المستنيرة من',
  'وفقا لإعلان هلسنكي',
  'تمت المحافظة على سرية المعلومات',
  'تم تحليل البيانات باستخدام برنامج',
  'تم إدخال البيانات وتحليلها باستخدام',
  'الحزمة الإحصائية للعلوم الاجتماعية',
  'اعتبرت قيمة الاحتمال أقل من 0.05 ذات دلالة إحصائية',
  'ذات دلالة إحصائية',
  'دراسة وصفية مقطعية',
  'تم استخدام استبيان منظم لجمع البيانات',
  'تم حساب حجم العينة باستخدام المعادلة',
  'معايير الاشتمال',
  'معايير الاستبعاد',
];

const METHODS_WORDS = STANDARD_METHODS.map((p) => wordsOf(p)).filter((w) => w.length >= 2);

/** true for each draft word that sits inside a standard methods phrase. */
export function methodsMask(words) {
  const mask = new Array(words.length).fill(false);
  for (const phrase of METHODS_WORDS) {
    for (let i = 0; i + phrase.length <= words.length; i += 1) {
      if (words[i] !== phrase[0]) continue;
      let k = 1;
      while (k < phrase.length && words[i + k] === phrase[k]) k += 1;
      if (k === phrase.length) for (let j = i; j < i + k; j += 1) mask[j] = true;
    }
  }
  return mask;
}

export function reportToText(report, title = 'Similarity screen report') {
  const lines = [
    `# ${title}`,
    '',
    `Similarity: ${report.band}. Matched text: ${report.index}% — `
      + `${report.matchedWords} of ${report.totalWords} words`,
    `Filters: quotes ${report.filters.excludeQuotes ? 'excluded' : 'included'}, `
      + `bibliography ${report.filters.excludeBibliography ? 'excluded' : 'included'}, `
      + `standard methods wording ${report.filters.excludeMethods ? 'excluded' : 'included'}, `
      + `minimum match ${report.filters.minMatchWords} words`,
    '',
    '## Match overview',
    ...report.perSource.map((s, i) => `${i + 1}. ${s.percent}% — ${s.name || s.title}`),
    '',
    '## Matched passages',
    ...report.perSource.flatMap((s) => [
      `### ${s.name || s.title} (${s.percent}%)`,
      ...s.passages.map((p) => `- "${p}"`),
    ]),
    '',
    '## Coverage and limits',
    report.coverage,
    'This is a similarity screen, not a plagiarism verdict. '
      + 'Matched text may be correctly quoted and cited; judgement is yours.',
  ];
  return lines.join('\n');
}

/** The three bands a similarity figure falls in, with their colours and Arabic
 * names. Three words, as the owner set them on 18 Dec 2026: low, moderate, high. */
export const BANDS = [
  { band: 'Low', ar: 'منخفض', color: '#16A34A', upTo: 10 },
  { band: 'Moderate', ar: 'متوسط', color: '#D97706', upTo: 25 },
  // A warning tone, not alarm red: most researchers see this band (owner, 18 Dec 2026).
  { band: 'High', ar: 'عالي', color: '#C2410C', upTo: Infinity },
];

/** The band a similarity figure falls in, with its colour. */
export function bandFor(index) {
  const found = BANDS.find((b) => index < b.upTo) || BANDS[BANDS.length - 1];
  return [found.band, found.color];
}
