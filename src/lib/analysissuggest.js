// The analyses a results chapter needs, suggested on its own: from the
// study's objectives and methods when no data file is attached, and run on
// the data, around the study's main outcome, when one is. Pure functions,
// tested.
import { splitSections } from './manuscript.js';
import { lastFew } from './lastfew.js';
import { levelsOf, outcomePlan } from './analysisplus.js';

const OBJECTIVE_START = /^(?:[-•*]\s*|\(?\d+[.)-]\s*|[ivx]+[.)]\s*)?(to\s+(?:determine|assess|identify|estimate|measure|compare|describe|evaluate|explore|find|study|investigate|examine|document|correlate|establish|calculate)\b|(?:ال)?(?:تحديد|تقييم|معرفة|مقارنة|قياس|وصف|دراسة|استكشاف|تقدير)\b)/i;

/** The objectives of the study, one to a line: from an Objectives section, or lines that read as objectives anywhere before the methods. */
export function objectivesOf(text) {
  const sections = splitSections(text);
  const pool = sections.objectives
    ? sections.objectives.split('\n')
    : String(text || '').split(/\n/).slice(0, Math.max(40, Math.floor(String(text || '').split('\n').length / 2)));
  const out = [];
  for (const raw of pool) {
    const line = raw.trim();
    if (line.length < 12 || line.length > 400) continue;
    if (OBJECTIVE_START.test(line)) out.push(line.replace(/^(?:[-•*]\s*|\(?\d+[.)-]\s*|[ivx]+[.)]\s*)/i, ''));
  }
  return [...new Set(out)].slice(0, 12);
}

// What an objective asks for, and the analysis that answers it.
const KINDS = [
  { id: 'prevalence', re: /prevalence|proportion|frequency|magnitude|burden|rate of|incidence|انتشار|نسبة|معدل/i,
    en: 'Frequency and percentage, with a 95% confidence interval for the main proportion.',
    ar: 'التكرار والنسبة المئوية، مع فترة ثقة 95% للنسبة الرئيسية.' },
  { id: 'association', re: /associat|factor|determinant|risk|predictor|correlate[sd]? with|related to|العوامل|ارتباط|علاقة|المرتبطة/i,
    en: "Each factor against the outcome: chi-square, or Fisher's exact test when an expected count is below 5; Welch's t-test or Mann–Whitney for numeric factors, chosen by Shapiro–Wilk in each group. Then a logistic regression for the factors with p < 0.2, and Holm-corrected p values when many factors are tested.",
    ar: 'كل عامل مقابل النتيجة: كاي تربيع، أو اختبار فيشر الدقيق إذا قلّ عدد متوقع عن 5؛ وتي ويلش أو مان-ويتني للعوامل الرقمية حسب شابيرو-ويلك في كل مجموعة. ثم انحدار لوجستي للعوامل ذات p أقل من 0.2، وتصحيح Holm عند كثرة الاختبارات.' },
  { id: 'compare', re: /compar|differen|between (?:the )?(?:two|groups)|versus|vs\.?|مقارنة|الفرق/i,
    en: "Group comparison: Welch's t-test or Mann–Whitney for two groups, ANOVA or Kruskal–Wallis for more, chosen by Shapiro–Wilk in each group; report n, mean ± SD and median for each group.",
    ar: 'مقارنة المجموعات: تي ويلش أو مان-ويتني لمجموعتين، وANOVA أو كروسكال-واليس لأكثر، حسب شابيرو-ويلك في كل مجموعة؛ مع العدد والمتوسط ± الانحراف والوسيط لكل مجموعة.' },
  { id: 'change', re: /change|trend|over time|follow[- ]?up|before and after|pre[- ]and[- ]post|growth|weight gain|visits?|تغير|متابعة|قبل وبعد/i,
    en: 'Change between visits: paired t-test or Wilcoxon for two visits; repeated-measures ANOVA or Friedman for three or more. Check each child\'s values for jumps between visits first.',
    ar: 'التغيّر بين الزيارات: تي المزدوج أو ويلكوكسن لزيارتين؛ وANOVA للقياسات المتكررة أو فريدمان لثلاث فأكثر. افحص أولاً قفزات القيم بين الزيارات لكل حالة.' },
  { id: 'correlation', re: /correlat|relationship between|ارتباط بين/i,
    en: 'Correlation: Pearson when both variables are close to normal, Spearman otherwise, with the 95% confidence interval.',
    ar: 'الارتباط: بيرسون إذا كان المتغيران قريبين من الطبيعي، وإلا سبيرمان، مع فترة الثقة 95%.' },
  { id: 'diagnostic', re: /accuracy|sensitivity|specificity|diagnostic|screening tool|cut[- ]?off|الحساسية|النوعية|دقة/i,
    en: 'Diagnostic accuracy: sensitivity, specificity, predictive values and ROC curve with AUC.',
    ar: 'الدقة التشخيصية: الحساسية والنوعية والقيم التنبؤية ومنحنى ROC مع AUC.' },
  { id: 'describe', re: /describe|characteristic|profile|pattern|level of|knowledge|practice|attitude|وصف|خصائص|مستوى|معرفة/i,
    en: 'Descriptive: mean ± SD or median (IQR) for numbers, n (%) for categories.',
    ar: 'وصفي: المتوسط ± الانحراف أو الوسيط (المدى الربيعي) للأرقام، والعدد (%) للفئات.' },
];

const TEST_NAMES = [
  ['chi', /chi[- ]?square|χ2|χ²|كاي/i, 'chi-square'],
  ['fisher', /fisher/i, "Fisher's exact test"],
  ['ttest', /t[- ]test|student|welch/i, 't-test'],
  ['mann', /mann[- ]whitney|wilcoxon rank[- ]sum/i, 'Mann–Whitney'],
  ['anova', /\banova\b|analysis of variance/i, 'ANOVA'],
  ['logistic', /logistic regression/i, 'logistic regression'],
  ['linear', /linear regression|multiple regression/i, 'linear regression'],
  ['robust', /robust standard errors?|clustering by|clustered/i, 'robust (clustered) standard errors'],
  ['correlation', /pearson|spearman|correlation coefficient/i, 'correlation'],
  ['paired', /paired t[- ]test|wilcoxon signed/i, 'paired test'],
];

/**
 * The analyses the chapter needs, from the text alone: one for each objective,
 * the ones every results chapter has, and checks of the methods against what
 * the results report. Returns [{ id, en, ar, objective? }].
 */
export function suggestFromText(text) {
  const sections = splitSections(text);
  const objectives = objectivesOf(text);
  const out = [{
    id: 'table1',
    en: 'Table 1: the sample, with mean ± SD or median (IQR) for numbers and n (%) for categories, in the order of the questionnaire.',
    ar: 'الجدول 1: وصف العينة، بالمتوسط ± الانحراف أو الوسيط (المدى الربيعي) للأرقام والعدد (%) للفئات، بترتيب الاستمارة.',
  }];
  const seen = new Set();
  for (const objective of objectives) {
    const kinds = KINDS.filter((k) => k.re.test(objective));
    const pick = kinds.length ? kinds : [KINDS.find((k) => k.id === 'describe')];
    for (const k of pick.slice(0, 2)) {
      out.push({ id: `${k.id}-${out.length}`, kind: k.id, objective, en: k.en, ar: k.ar });
      seen.add(k.id);
    }
  }
  if (!objectives.length) {
    out.push({ id: 'objectives', en: 'No objectives were found in the text, so each analysis could not be tied to one. Add a heading "Objectives" with one objective per line.', ar: 'لم أجد الأهداف في النص، فلم أربط كل تحليل بهدف. أضف عنواناً "الأهداف" وهدفاً في كل سطر.' });
  }
  out.push({ id: 'missing', en: 'Missing values for each variable, and how they were handled.', ar: 'القيم الناقصة لكل متغير، وكيف عولجت.' });

  // The methods against the results: tests promised and not reported, and chi-square without Fisher.
  const methods = sections.methods || '';
  const results = sections.results || '';
  for (const [id, re, name] of TEST_NAMES) {
    if (re.test(methods) && !re.test(results) && ['logistic', 'linear', 'robust', 'paired', 'correlation'].includes(id)) {
      out.push({ id: `promised-${id}`, en: `The methods name ${name}, but the results report none. Report it, or take it out of the methods.`, ar: `المنهجية تذكر ${name}، لكن النتائج لا تعرضه. اعرضه أو احذفه من المنهجية.` });
    }
  }
  const chiOnly = /chi[- ]?square|كاي/i.test(`${methods}\n${results}`) && !/fisher|فيشر/i.test(`${methods}\n${results}`);
  if (chiOnly) {
    out.push({ id: 'fisher', en: "Chi-square is the only test named for tables. Add Fisher's exact test for every table with an expected count below 5, as small groups make chi-square p values too small.", ar: 'كاي تربيع هو الاختبار الوحيد المذكور للجداول. أضف اختبار فيشر الدقيق لكل جدول فيه عدد متوقع أقل من 5، لأن المجموعات الصغيرة تجعل p في كاي تربيع أصغر مما يجب.' });
  }
  if (seen.has('association') || objectives.length > 2) {
    out.push({ id: 'holm', en: 'When many factors are tested against one outcome, give Holm-corrected p values beside the raw ones.', ar: 'عند اختبار عوامل كثيرة مقابل نتيجة واحدة، اعرض p المصححة بطريقة Holm بجانب القيم الأصلية.' });
  }
  return out;
}

const wordsOf = (s) => String(s || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3);
const initials = (s) => wordsOf(s).filter((w) => !['the', 'and', 'for', 'with'].includes(w)).map((w) => w[0]).join('');

/**
 * The study's main outcome in the data: a two-level variable whose name or
 * label the title and objectives speak of ("failure to thrive" for a column
 * labelled "overall diagnosis of FTT"), else the first two-level variable
 * named like an outcome. Returns a field name or ''.
 */
const guessOnce = lastFew((dataset, text, left) => {
  const not = left ? left.split('\n') : [];
  if (!dataset) return '';
  const sections = splitSections(text);
  const about = `${(text || '').split('\n').slice(0, 5).join(' ')} ${objectivesOf(text).join(' ')} ${sections.abstract || ''}`.toLowerCase();
  const aboutWords = new Set(wordsOf(about));
  // Abbreviations the text spells out: "failure to thrive (FTT)".
  const spelled = new Map();
  for (const m of about.matchAll(/([a-z][a-z\s-]{6,60}?)\s*\(([a-z]{2,6})\)/g)) spelled.set(m[2], m[1].trim());
  for (const m of about.matchAll(/\b([a-z]{2,6})\b/g)) {
    // An abbreviation used alone whose letters start a phrase in the text.
    if (!spelled.has(m[1])) {
      const phrase = about.match(new RegExp(`\\b${m[1].split('').join('[a-z]*\\s+(?:to\\s+|of\\s+)?')}[a-z]*`, 'i'));
      if (phrase) spelled.set(m[1], phrase[0]);
    }
  }
  const binary = dataset.fields.filter((f) => !not.includes(f.name) && ['choice', 'yesno'].includes(f.type) && levelsOf(dataset, f.name).levels.length === 2);
  // "Factors associated with absence from school among …": what stands there is the outcome in so many words.
  const aims = [sections.introduction, sections.objectives, sections.rationale, sections.problem].filter(Boolean).join(' ').toLowerCase().replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/).filter((x) => /\b(?:objectives?|aims?|aimed|purpose)\b/.test(x)).join(' ');
  const asked = [...`${about} . ${aims}`.matchAll(/\b(?:(?:risk )?factors? (?:associated|related|linked|contributing)(?: with| to)|(?:risk factors|predictors|determinants|causes|prevalence|incidence)(?: of| for))\s+([^.;:,()]{3,80}?)(?=\s+(?:among|in|at|by|between|and its)\b|[.;:,()]|$)/g)].map((m) => new Set(wordsOf(m[1])));
  let best = ''; let top = 0;
  binary.forEach((f, i) => {
    const words = wordsOf(`${f.label} ${(f.options || []).join(' ')}`);
    let score = words.filter((w) => aboutWords.has(w)).length;
    for (const w of wordsOf(f.label)) if (spelled.has(w) || [...spelled.values()].some((p) => initials(p) === w)) score += 3;
    if (/outcome|overall|final|نهائي/i.test(f.label)) score += 2;
    else if (/diagnos|status|تشخيص/i.test(f.label)) score += 1;
    const own = wordsOf(f.label);
    if (asked.some((a) => own.filter((w) => a.has(w)).length >= Math.max(1, own.length / 2))) score += 4;
    score -= i * 0.01; // earlier columns win a tie
    if (score > top) { top = score; best = f.name; }
  });
  return top > 0.5 ? best : '';
}, 6);
export function guessOutcome(dataset, text, not = []) { return guessOnce(dataset, text, not.join('\n')); }

/** The analyses to run on the data, around the main outcome. */
export function suggestFromData(dataset, text, outcome = '') {
  const main = outcome || guessOutcome(dataset, text);
  if (!main) return { outcome: '', plan: [], skipped: [] };
  const planned = outcomePlan(dataset, main);
  return { outcome: main, ...planned };
}
