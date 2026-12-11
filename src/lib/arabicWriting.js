// Arabic writing assistant. Three parts:
// 1. An offline phrase bank: the Arabic idea, the academic English phrase.
// 2. An offline check for English slips common among Arabic speakers.
// 3. Prompts for the AI (only when the person has added their own key):
//    Arabic draft to academic English, and an Arabic abstract from English.

export const PHRASE_SECTIONS = [
  { id: 'intro', en: 'Introduction', ar: 'المقدمة' },
  { id: 'gap', en: 'Gap and aim', ar: 'الفجوة والهدف' },
  { id: 'methods', en: 'Methods', ar: 'المنهجية' },
  { id: 'results', en: 'Results', ar: 'النتائج' },
  { id: 'discussion', en: 'Discussion', ar: 'المناقشة' },
  { id: 'limits', en: 'Limitations', ar: 'حدود الدراسة' },
  { id: 'conclusion', en: 'Conclusion', ar: 'الخاتمة' },
];

export const PHRASES = [
  ['intro', 'يُعد ... من أهم أسباب ...', '... is one of the leading causes of ...'],
  ['intro', 'يمثل ... عبئًا صحيًا كبيرًا في ...', '... places a substantial health burden on ...'],
  ['intro', 'تشير التقديرات إلى أن ...', 'It is estimated that ...'],
  ['intro', 'على الرغم من التقدم في ...، لا يزال ...', 'Despite progress in ..., ... remains ...'],
  ['intro', 'حظي ... باهتمام متزايد في السنوات الأخيرة', '... has received increasing attention in recent years'],
  ['intro', 'يرتبط ... ارتباطًا وثيقًا بـ ...', '... is closely associated with ...'],
  ['gap', 'لا توجد بيانات كافية عن ... في السودان', 'Data on ... in Sudan are scarce'],
  ['gap', 'لم تتناول الدراسات السابقة ...', 'Previous studies have not addressed ...'],
  ['gap', 'لا يزال ... غير واضح', 'It remains unclear whether ...'],
  ['gap', 'هدفت هذه الدراسة إلى تقييم ...', 'This study aimed to assess ...'],
  ['gap', 'هدفت هذه الدراسة إلى تحديد مدى انتشار ...', 'This study aimed to determine the prevalence of ...'],
  ['gap', 'هدفت هذه الدراسة إلى معرفة العوامل المرتبطة بـ ...', 'This study aimed to identify factors associated with ...'],
  ['methods', 'أُجريت دراسة مقطعية وصفية في ...', 'A descriptive cross-sectional study was conducted at ...'],
  ['methods', 'أُجريت دراسة حالات وشواهد في ...', 'A case-control study was conducted at ...'],
  ['methods', 'خلال الفترة من ... إلى ...', 'between ... and ...'],
  ['methods', 'شملت الدراسة جميع الأطفال الذين ...', 'All children who ... were included'],
  ['methods', 'استُبعد الأطفال الذين ...', 'Children who ... were excluded'],
  ['methods', 'اختيرت العينة بطريقة العينة العشوائية البسيطة', 'Participants were selected by simple random sampling'],
  ['methods', 'جُمعت البيانات باستخدام استبيان مُعد مسبقًا', 'Data were collected using a pre-tested questionnaire'],
  ['methods', 'حُسب حجم العينة باستخدام ...', 'The sample size was calculated using ...'],
  ['methods', 'حُللت البيانات باستخدام برنامج SPSS الإصدار ...', 'Data were analysed using SPSS version ...'],
  ['methods', 'عُدّت القيمة الاحتمالية أقل من 0.05 ذات دلالة إحصائية', 'A p-value of less than 0.05 was considered statistically significant'],
  ['methods', 'حصلنا على الموافقة الأخلاقية من ...', 'Ethical approval was obtained from ...'],
  ['methods', 'أُخذت موافقة مكتوبة من أولياء الأمور', 'Written informed consent was obtained from parents or guardians'],
  ['results', 'شملت الدراسة ... مشاركًا', 'A total of ... participants were included'],
  ['results', 'كان متوسط العمر ... سنة (الانحراف المعياري ...)', 'The mean age was ... years (SD ...)'],
  ['results', 'كان معظم المشاركين من ...', 'Most participants were ...'],
  ['results', 'بلغ معدل الانتشار ...%', 'The prevalence was ...%'],
  ['results', 'ارتبط ... ارتباطًا ذا دلالة إحصائية بـ ...', '... was significantly associated with ...'],
  ['results', 'لم يُلاحظ فرق ذو دلالة إحصائية بين ...', 'No statistically significant difference was found between ...'],
  ['results', 'كان الأطفال ... أكثر عرضة لـ ... بمقدار ... مرة', 'Children who ... were ... times more likely to ...'],
  ['results', 'كما هو موضح في الجدول ...', 'As shown in Table ...'],
  ['discussion', 'تتفق هذه النتيجة مع ما وجده ...', 'This finding is consistent with that of ...'],
  ['discussion', 'تختلف هذه النتيجة عن ...', 'This finding differs from ...'],
  ['discussion', 'قد يُعزى ذلك إلى ...', 'This may be explained by ...'],
  ['discussion', 'من التفسيرات المحتملة ...', 'One possible explanation is ...'],
  ['discussion', 'تشير نتائجنا إلى أن ...', 'Our findings suggest that ...'],
  ['discussion', 'على حد علمنا، هذه أول دراسة ...', 'To our knowledge, this is the first study to ...'],
  ['discussion', 'لهذه النتائج أهمية في ...', 'These findings have implications for ...'],
  ['limits', 'من حدود هذه الدراسة ...', 'This study has some limitations.'],
  ['limits', 'لا يمكن تعميم النتائج على ...', 'The results may not be generalisable to ...'],
  ['limits', 'لا يسمح التصميم المقطعي بإثبات العلاقة السببية', 'The cross-sectional design does not allow causal inference'],
  ['limits', 'قد تتأثر البيانات بتحيز الاستدعاء', 'The data may be subject to recall bias'],
  ['limits', 'أُجريت الدراسة في مركز واحد', 'The study was conducted at a single centre'],
  ['conclusion', 'خلصت الدراسة إلى أن ...', 'This study found that ...'],
  ['conclusion', 'نوصي بـ ...', 'We recommend ...'],
  ['conclusion', 'هناك حاجة إلى مزيد من الدراسات حول ...', 'Further studies are needed on ...'],
  ['conclusion', 'يجب على صانعي السياسات ...', 'Policymakers should ...'],
].map(([section, ar, en], i) => ({ id: i + 1, section, ar, en }));

/** Folds Arabic spelling variants so a search finds ة/ه, أ/إ/آ/ا and ى/ي alike. */
export function normalizeArabic(text = '') {
  return String(text)
    .replace(/[ً-ْـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase();
}

export function searchPhrases(query = '', section = '') {
  const words = normalizeArabic(query).split(/\s+/).filter((w) => w.length > 1);
  return PHRASES.filter((p) => (!section || p.section === section)
    && words.every((w) => normalizeArabic(`${p.ar} ${p.en}`).includes(w)));
}

/** Share of letters in a text that are Arabic. */
export function arabicShare(text = '') {
  const letters = String(text).match(/\p{L}/gu) || [];
  if (!letters.length) return 0;
  return letters.filter((c) => /[؀-ۿ]/.test(c)).length / letters.length;
}

// English slips common in drafts by Arabic speakers. Each has a pattern, a fix and a reason.
export const SLIPS = [
  [/\bdiscuss(?:es|ed|ing)? about\b/gi, 'discuss', '"Discuss" takes no "about".'],
  [/\baccording to our knowledge\b/gi, 'to our knowledge', 'The usual English phrase.'],
  [/\bdespite of\b/gi, 'despite', '"Despite" takes no "of" (or use "in spite of").'],
  [/\bin the other hand\b/gi, 'on the other hand', 'The phrase uses "on".'],
  [/\bstudies shows\b/gi, 'studies show', 'Plural subject, plural verb.'],
  [/\bthe data shows\b/gi, 'the data show', 'In medical journals "data" is usually plural.'],
  [/\bresearches\b/gi, 'studies', '"Research" has no plural; say "studies".'],
  [/\bevidences\b/gi, 'evidence', '"Evidence" has no plural.'],
  [/\binformations\b/gi, 'information', '"Information" has no plural.'],
  [/\bequipments\b/gi, 'equipment', '"Equipment" has no plural.'],
  [/\bin (?:the )?last years\b/gi, 'in recent years', 'The usual phrase for a recent period.'],
  [/\bmore higher\b/gi, 'higher', 'Do not use "more" with an "-er" word.'],
  [/\bmore (?:better|lower|larger|smaller)\b/gi, '(drop "more")', 'Do not use "more" with an "-er" word.'],
  [/\bconsidered as\b/gi, 'considered', '"Considered" usually takes no "as".'],
  [/\bcomprised of\b/gi, 'composed of (or comprised)', '"Comprise" takes no "of".'],
  [/\bin order to\b/gi, 'to', 'Shorter is clearer.'],
  [/\bdue to the fact that\b/gi, 'because', 'Shorter is clearer.'],
  [/\bit is worth to mention\b/gi, 'notably,', 'Not idiomatic English.'],
  [/\bwhere as\b/gi, 'whereas', 'One word.'],
  [/\bpatients was\b/gi, 'patients were', 'Plural subject, plural verb.'],
  [/\bchildrens\b/gi, 'children', '"Children" is already plural.'],
  [/\bfemales? patients\b/gi, 'female patients', 'Adjectives take no plural in English.'],
  [/\bsignificant(?:ly)? (?:more|less) (?:higher|lower)\b/gi, 'significantly higher / lower', 'Drop "more" or "less".'],
  [/\bstatistical significant\b/gi, 'statistically significant', 'The adverb form is needed.'],
];

export function findSlips(text = '') {
  const out = [];
  for (const [pattern, fix, why] of SLIPS) {
    for (const m of String(text).matchAll(pattern)) out.push({ at: m.index, found: m[0], fix, why });
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Prompt: Arabic draft to academic English, keeping every fact as written. */
export function arabicToEnglishPrompt(arabic, section = '') {
  return [
    'You are helping a Sudanese medical researcher write in English.',
    `Turn the Arabic text below into clear academic English for the ${section || 'manuscript'} section of a medical paper.`,
    'Rules: keep every number, unit, drug name and finding exactly as written; add no facts, references or claims;',
    'use plain, natural academic English (past tense for methods and results); do not add headings.',
    'Return the English text only.',
    '',
    'Arabic text:',
    arabic,
  ].join('\n');
}

/** Prompt: an Arabic abstract from an English one, as many Arab journals ask for. */
export function arabicAbstractPrompt(english) {
  return [
    'Translate this medical abstract into Modern Standard Arabic for an Arab medical journal.',
    'Keep the same headings (الخلفية، الأهداف، المنهجية، النتائج، الخلاصة) where the English has them.',
    'Keep every number, p-value, confidence interval and drug name exactly. Keep standard abbreviations (e.g. SPSS, OR, CI) in Latin letters.',
    'Add nothing that is not in the English. Return the Arabic abstract only.',
    '',
    english,
  ].join('\n');
}
