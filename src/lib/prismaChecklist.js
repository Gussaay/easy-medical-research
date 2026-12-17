// PRISMA 2020: the 27 items of the checklist, each looked for in the
// manuscript. A passage that seems to cover an item is shown as it is
// written, for the author to confirm; the app never marks an item done by
// itself. Item names follow the published checklist; the short notes are
// our own wording.
import { splitSections } from './manuscript.js';
import { splitSentences } from './sentenceSplit.js';

// [number, section, en, ar, note, where to look, patterns]
export const PRISMA_ITEMS = [
  [1, 'Title', 'Title', 'العنوان', 'Names the report as a systematic review.', ['front', 'title'], [/systematic review|meta-?analys/i, /مراجعة منهجية|تحليل تلوي/]],
  [2, 'Abstract', 'Abstract', 'الملخص', 'A structured abstract (see PRISMA 2020 for Abstracts).', ['abstract'], [/background|objective|methods?|results?|conclusion/i, /الخلفية|الهدف|المنهجية|النتائج|الخلاصة/]],
  [3, 'Introduction', 'Rationale', 'المبرر', 'Why the review is needed, given what is already known.', ['introduction', 'rationale', 'problem'], [/little is known|remains unclear|no (previous|prior) (systematic )?review|gap|uncertain|inconsistent|conflicting/i, /لا يُعرف|غير واضح|فجوة|متضاربة/]],
  [4, 'Introduction', 'Objectives', 'الأهداف', 'The question(s) the review answers.', ['objectives', 'introduction'], [/\b(aim|objective|purpose)s?\b.{0,60}\b(was|were|is|are|to)\b|this review (aims|sought)|we aimed/i, /هدف(ت)? (هذه )?(الدراسة|المراجعة)/]],
  [5, 'Methods', 'Eligibility criteria', 'معايير الأهلية', 'Inclusion and exclusion criteria, and how studies were grouped.', ['methods'], [/inclusion criteria|exclusion criteria|eligib|were included if|were excluded/i, /معايير (الإدراج|الاستبعاد|الأهلية)/]],
  [6, 'Methods', 'Information sources', 'مصادر المعلومات', 'Every database, register and other source, with the date last searched.', ['methods'], [/pubmed|medline|embase|scopus|web of science|cochrane|cinahl|google scholar|searched (on|up to|until|through)/i, /قواعد البيانات|تم البحث في/]],
  [7, 'Methods', 'Search strategy', 'استراتيجية البحث', 'The full search strategy for every database, filters and limits included.', ['methods', 'appendix'], [/search (strategy|string|terms)|boolean|mesh|\bAND\b.*\bOR\b/i, /استراتيجية البحث|كلمات البحث/]],
  [8, 'Methods', 'Selection process', 'عملية الاختيار', 'How studies were screened: how many reviewers, independently or not, any tools.', ['methods'], [/screen(ed|ing)|two (reviewers|authors|investigators)|independently|rayyan|covidence/i, /فرز|مراجعان|بشكل مستقل/]],
  [9, 'Methods', 'Data collection process', 'عملية جمع البيانات', 'How data were taken from reports, by how many people, and any checking.', ['methods'], [/data (were )?extract|extraction form|data collection/i, /استخراج البيانات|نموذج الاستخراج/]],
  [10, 'Methods', 'Data items', 'عناصر البيانات', 'The outcomes and other variables sought.', ['methods'], [/outcomes? (sought|of interest|were)|primary outcome|variables (extracted|collected)|data items/i, /النتائج المستهدفة|المتغيرات/]],
  [11, 'Methods', 'Study risk of bias assessment', 'تقييم خطر التحيز', 'The tool used and how it was applied.', ['methods'], [/risk of bias|rob ?2|robins|newcastle|jbi|quality assessment|critical appraisal/i, /خطر التحيز|تقييم الجودة/]],
  [12, 'Methods', 'Effect measures', 'مقاييس الأثر', 'The effect measure for each outcome (risk ratio, mean difference…).', ['methods'], [/odds ratio|risk ratio|relative risk|mean difference|hazard ratio|effect (size|measure)|\bSMD\b|\bOR\b|\bRR\b/i, /نسبة الأرجحية|الخطر النسبي|فرق المتوسطات/]],
  [13, 'Methods', 'Synthesis methods', 'طرق التجميع', 'How results were combined, heterogeneity handled, and sensitivity analyses.', ['methods'], [/random[- ]effects?|fixed[- ]effects?|heterogeneity|I\s?2|I²|pooled|narrative synthesis|sensitivity analys/i, /التأثيرات العشوائية|التجانس|التجميع/]],
  [14, 'Methods', 'Reporting bias assessment', 'تقييم تحيز النشر', 'How missing results (publication bias) were judged.', ['methods'], [/publication bias|funnel plot|egger|reporting bias|small[- ]study/i, /تحيز النشر|مخطط القمع/]],
  [15, 'Methods', 'Certainty assessment', 'تقييم اليقين', 'How certainty in the body of evidence was judged (e.g. GRADE).', ['methods'], [/\bgrade\b|certainty of (the )?evidence|quality of (the )?evidence/i, /اليقين|جودة الدليل/]],
  [16, 'Results', 'Study selection', 'اختيار الدراسات', 'Records found, screened and included, ideally with a flow diagram.', ['results'], [/flow (diagram|chart)|records (were )?(identified|screened)|full[- ]text|studies (were )?included/i, /مخطط التدفق|سجلات|دراسات مُدرجة/]],
  [17, 'Results', 'Study characteristics', 'خصائص الدراسات', 'Each included study cited with its characteristics.', ['results'], [/characteristics of (the )?(included )?studies|table 1|study characteristics/i, /خصائص الدراسات/]],
  [18, 'Results', 'Risk of bias in studies', 'خطر التحيز في الدراسات', 'The risk-of-bias judgement for each study.', ['results'], [/risk of bias|low risk|high risk|some concerns|quality (score|rating)/i, /خطر التحيز|منخفض الخطورة|مرتفع الخطورة/]],
  [19, 'Results', 'Results of individual studies', 'نتائج الدراسات الفردية', 'Each study\'s result with its estimate and confidence interval.', ['results'], [/forest plot|95% ?CI|confidence interval/i, /مخطط الغابة|فترة الثقة/]],
  [20, 'Results', 'Results of syntheses', 'نتائج التجميع', 'Pooled estimates with heterogeneity, and any subgroup or sensitivity results.', ['results'], [/pooled|overall (effect|estimate)|I\s?2|I²|heterogeneity|subgroup/i, /التقدير المجمّع|التجانس|المجموعات الفرعية/]],
  [21, 'Results', 'Reporting biases', 'تحيزات النشر', 'The assessment of missing results.', ['results'], [/publication bias|funnel plot|egger/i, /تحيز النشر|مخطط القمع/]],
  [22, 'Results', 'Certainty of evidence', 'يقين الدليل', 'The certainty for each important outcome.', ['results'], [/\bgrade\b|(low|moderate|high|very low) certainty|certainty of (the )?evidence/i, /يقين (منخفض|متوسط|مرتفع)/]],
  [23, 'Discussion', 'Discussion', 'المناقشة', 'Interpretation, limitations of the evidence and of the review, and implications.', ['discussion', 'limitations', 'conclusion'], [/limitation|implication|in (the )?context of/i, /القيود|الآثار|حدود/]],
  [24, 'Other information', 'Registration and protocol', 'التسجيل والبروتوكول', 'Registration number (e.g. PROSPERO) and where the protocol is, or that none was registered.', ['methods', 'front', 'abstract'], [/prospero|CRD\d{6,}|registered|protocol (was|is) (published|available)/i, /بروسبيرو|مسجل|البروتوكول/]],
  [25, 'Other information', 'Support', 'الدعم', 'Funding sources and the funder\'s role.', ['acknowledgements', 'all'], [/fund(ing|ed)|grant|no (specific )?funding|financial support/i, /التمويل|منحة|دعم مالي/]],
  [26, 'Other information', 'Competing interests', 'تضارب المصالح', 'Competing interests of the review authors.', ['all'], [/competing interest|conflicts? of interest|declare no/i, /تضارب المصالح|لا يوجد تعارض/]],
  [27, 'Other information', 'Availability of data, code and other materials', 'إتاحة البيانات والرموز', 'What is publicly available and where.', ['all'], [/data availability|available (from|on|at)|supplementary|github|osf\.io|upon (reasonable )?request/i, /إتاحة البيانات|متاحة|ملحق/]],
].map(([n, section, en, ar, note, where, patterns]) => ({ n, section, en, ar, note, where, patterns }));

/** Each item with the passage that seems to cover it, or none. Confirmation is the author's. */
export function checkPrisma(text = '') {
  const t = String(text || '');
  const sections = splitSections(t);
  const firstLine = t.trim().split('\n')[0] || '';
  // Text pasted without headings is searched whole, so nothing is missed for want of a heading.
  const headed = ['introduction', 'methods', 'results', 'discussion'].some((id) => (sections[id] || '').trim());
  const zone = (ids) => ids.map((id) => (id === 'all' ? t : id === 'title' ? firstLine : headed ? sections[id] || '' : t)).join('\n');
  return PRISMA_ITEMS.map((item) => {
    let quote = '';
    let where = '';
    for (const id of item.where) {
      const body = zone([id]);
      if (!body.trim()) continue;
      const hit = splitSentences(body).find((s) => item.patterns.some((re) => re.test(s)));
      if (hit) { quote = hit.length > 300 ? `${hit.slice(0, 297)}…` : hit; where = id; break; }
    }
    return { n: item.n, section: item.section, en: item.en, ar: item.ar, note: item.note, found: Boolean(quote), quote, where };
  });
}

/** Counts for the summary line. */
export function prismaSummary(rows = []) {
  const found = rows.filter((r) => r.found).length;
  return { total: rows.length, found, missing: rows.length - found };
}

/** The compliance table, as Markdown for the Word file. `confirmed` is a set of confirmed item numbers. */
export function prismaMarkdown(rows = [], confirmed = new Set(), title = '') {
  const cell = (s) => String(s || '').replace(/\|/g, '/').replace(/\n/g, ' ');
  const lines = [
    `# PRISMA 2020 checklist${title ? `: ${cell(title)}` : ''}`,
    '',
    'Each passage was found in the manuscript text and confirmed by the author. Items marked "not found" need text, or a reason why they do not apply.',
    '',
    '| # | Section | Item | Status | Where in the manuscript |',
    '|---|---|---|---|---|',
  ];
  for (const r of rows) {
    const status = !r.found ? 'Not found' : confirmed.has(r.n) ? 'Reported' : 'Passage found, not yet confirmed';
    lines.push(`| ${r.n} | ${cell(r.section)} | ${cell(r.en)} | ${status} | ${r.found ? `${cell(r.where)}: "${cell(r.quote)}"` : '—'} |`);
  }
  lines.push('', 'Page or line numbers are added by the author once the manuscript is final.');
  return lines.join('\n');
}
