// The three main pathways. Each one is a guided route through the app's tools:
// the guide asks where you are, then walks you through the steps in order.
// Every string has an English and an Arabic form; a screen shows one of them.
import { FlaskConical, PenLine, Send } from 'lucide-react';

const tool = (to, en, ar) => ({ to, en, ar });

export const PATHWAYS = [
  {
    id: 'develop', icon: FlaskConical, tone: 'literature',
    title: 'Develop research', ar: 'طوّر بحثًا جديدًا',
    tag: 'From an idea to a finished study', tagAr: 'من الفكرة إلى دراسة مكتملة',
    hello: "Let's build your study together, one step at a time. What do you have so far?",
    helloAr: 'لنبنِ دراستك معًا خطوة بخطوة. ماذا لديك حتى الآن؟',
    starts: [
      { id: 'topic', en: 'Just a topic or an idea', ar: 'موضوع أو فكرة فقط', step: 'question' },
      { id: 'question', en: 'A clear research question', ar: 'سؤال بحثي واضح', step: 'known' },
      { id: 'proposal', en: 'A draft proposal', ar: 'مسودة مقترح', step: 'proposal' },
    ],
    steps: [
      {
        id: 'question', en: 'Sharpen your question', ar: 'حدّد سؤالك بدقة',
        say: 'First, turn the idea into one answerable question. Write it as PICO: who, what you compare, and the outcome.',
        sayAr: 'أولًا، حوّل الفكرة إلى سؤال واحد قابل للإجابة. اكتبه بصيغة PICO: الفئة، والمقارنة، والنتيجة.',
        tips: ['Keep it to one sentence.', 'Choose an outcome you can actually measure.', 'Let the research council suggest and critique hypotheses.'],
        tipsAr: ['اجعله جملة واحدة.', 'اختر نتيجة يمكنك قياسها فعلًا.', 'دع مجلس البحث يقترح الفرضيات وينقدها.'],
        tools: [tool('/council', 'Research council', 'مجلس البحث'), tool('/wizard', 'Start my research', 'ابدأ بحثي')],
      },
      {
        id: 'known', en: 'See what is already known', ar: 'اعرف ما هو معروف',
        say: 'Next, search the literature so your study fills a real gap. Save the key papers to a project in your library.',
        sayAr: 'بعد ذلك، ابحث في الأدبيات حتى تسد دراستك فجوة حقيقية. احفظ الأوراق المهمة في مشروع داخل مكتبتك.',
        tips: ['Look for a recent systematic review first.', 'Note local studies from your country or region.', 'Ten to twenty strong papers are enough to start.'],
        tipsAr: ['ابحث أولًا عن مراجعة منهجية حديثة.', 'دوّن الدراسات المحلية من بلدك أو منطقتك.', 'يكفي للبدء عشر إلى عشرين ورقة قوية.'],
        tools: [tool('/literature', 'Literature search', 'البحث في الأدبيات'), tool('/library', 'Library & review', 'المكتبة والمراجعة')],
      },
      {
        id: 'proposal', en: 'Write the proposal', ar: 'اكتب المقترح',
        say: 'Now write the proposal: background, objectives, methods, and the sample size you need.',
        sayAr: 'الآن اكتب المقترح: الخلفية، والأهداف، والمنهجية، وحجم العينة الذي تحتاجه.',
        tips: ['Pick the template that fits: thesis, clinical study or review protocol.', 'Use the sample size calculator before you finalise methods.', 'Go through the proposal checklist before you submit it for approval.'],
        tipsAr: ['اختر القالب المناسب: رسالة، أو دراسة سريرية، أو بروتوكول مراجعة.', 'استخدم حاسبة حجم العينة قبل اعتماد المنهجية.', 'راجع قائمة تحقق المقترح قبل تقديمه للموافقة.'],
        tools: [tool('/proposal', 'Proposal builder', 'بناء المقترح'), tool('/learn?tab=checklists', 'Proposal checklist', 'قائمة تحقق المقترح')],
      },
      {
        id: 'form', en: 'Build your data form', ar: 'صمّم نموذج البيانات',
        say: 'With the proposal approved, build the form you will collect data with. Your proposal variables can become its fields.',
        sayAr: 'بعد اعتماد المقترح، صمّم النموذج الذي ستجمع به البيانات. يمكن أن تصبح متغيرات المقترح حقوله.',
        tips: ['Use study IDs, never names or phone numbers.', 'Set ranges so typing mistakes are caught.', 'Test the form on two or three cases first.'],
        tipsAr: ['استخدم أرقامًا تعريفية للدراسة، لا الأسماء ولا أرقام الهواتف.', 'ضع نطاقات للقيم حتى تُكتشف أخطاء الإدخال.', 'جرّب النموذج على حالتين أو ثلاث أولًا.'],
        tools: [tool('/data', 'Forms & data entry', 'النماذج وإدخال البيانات')],
      },
      {
        id: 'collect', en: 'Collect and check the data', ar: 'اجمع البيانات وراجعها',
        say: 'Collect your records. For children, the growth tool gives WHO z-scores as you measure.',
        sayAr: 'اجمع سجلاتك. وللأطفال، تعطيك أداة النمو مؤشرات WHO أثناء القياس.',
        tips: ['Check a few records each day.', 'Import from Excel or SPSS if you collected on paper or another app.'],
        tipsAr: ['راجع بعض السجلات كل يوم.', 'استورد من Excel أو SPSS إن جمعت البيانات ورقيًا أو بتطبيق آخر.'],
        tools: [tool('/data', 'Forms & data entry', 'النماذج وإدخال البيانات'), tool('/child-health', 'Child measurements', 'قياسات الطفل')],
      },
      {
        id: 'analyse', en: 'Analyse the results', ar: 'حلّل النتائج',
        say: 'Time to analyse: check data quality, clean it, run the tests from your plan, and build the tables.',
        sayAr: 'حان وقت التحليل: افحص جودة البيانات ونظّفها، وأجرِ الاختبارات حسب خطتك، وأنشئ الجداول.',
        tips: ['Follow the analysis plan from your proposal.', 'Report effect sizes with confidence intervals, not only p values.'],
        tipsAr: ['اتبع خطة التحليل في مقترحك.', 'اذكر حجم الأثر مع فترات الثقة، لا قيم p فقط.'],
        tools: [tool('/analysis', 'Statistical analysis', 'التحليل الإحصائي')],
      },
      {
        id: 'write', en: 'Write it up', ar: 'اكتب الورقة',
        say: 'Write the paper or thesis. Keep the language natural, cite as you go, and check every reference is real.',
        sayAr: 'اكتب الورقة أو الرسالة. اجعل اللغة طبيعية، واستشهد أثناء الكتابة، وتأكد أن كل مرجع حقيقي.',
        tips: ['Write methods and results first, introduction last.', 'Run the reference check before anyone reads the draft.'],
        tipsAr: ['اكتب المنهجية والنتائج أولًا، والمقدمة أخيرًا.', 'افحص المراجع قبل أن يقرأ أحد المسودة.'],
        tools: [tool('/studio?tab=voice', 'Human voice', 'الصياغة الطبيعية'), tool('/citation', 'Citation studio', 'الاستشهاد والمراجع'), tool('/verify', 'Verify references', 'التحقق من المراجع'), tool('/thesis', 'Thesis formatter', 'تنسيق الرسالة')],
      },
    ],
    next: 'publish',
  },
  {
    id: 'enhance', icon: PenLine, tone: 'writing',
    title: 'Enhance existing research', ar: 'حسّن بحثًا موجودًا',
    tag: 'Strengthen a proposal, draft or dataset', tagAr: 'قوِّ مقترحًا أو مسودة أو بيانات',
    hello: 'Let\'s make what you have stronger. What would you like to improve?',
    helloAr: 'لنجعل ما لديك أقوى. ماذا تريد أن تحسّن؟',
    starts: [
      { id: 'proposal', en: 'A proposal', ar: 'مقترح', steps: ['evidence', 'strengthen', 'critique', 'checklist'] },
      { id: 'draft', en: 'A manuscript or thesis draft', ar: 'مسودة ورقة أو رسالة', steps: ['references', 'claims', 'language', 'appraise', 'originality'] },
      { id: 'data', en: 'Data I have collected', ar: 'بيانات جمعتها', steps: ['clean', 'reanalyse', 'pool'] },
    ],
    steps: [
      {
        id: 'evidence', en: 'Update the evidence', ar: 'حدّث الأدلة',
        say: 'Start by checking the background is current. Search for anything published since you wrote it.',
        sayAr: 'ابدأ بالتأكد أن الخلفية حديثة. ابحث عن أي جديد نُشر منذ كتبتها.',
        tips: ['Filter to the last three years.', 'Make sure each claim in the background has its source.'],
        tipsAr: ['حدّد البحث بآخر ثلاث سنوات.', 'تأكد أن لكل ادعاء في الخلفية مصدره.'],
        tools: [tool('/literature', 'Literature search', 'البحث في الأدبيات'), tool('/evidence', 'Claim → source', 'الادعاء ومصدره')],
      },
      {
        id: 'strengthen', en: 'Strengthen the proposal', ar: 'قوِّ المقترح',
        say: 'Open your proposal and use Enhance. It points out weak objectives, vague methods and a missing sample size.',
        sayAr: 'افتح مقترحك واستخدم التحسين. يشير إلى الأهداف الضعيفة والمنهجية الغامضة وحجم العينة الناقص.',
        tips: ['Objectives should be specific and measurable.', 'Recheck the sample size with your real numbers.'],
        tipsAr: ['يجب أن تكون الأهداف محددة وقابلة للقياس.', 'أعد حساب حجم العينة بأرقامك الحقيقية.'],
        tools: [tool('/proposal', 'Proposal builder', 'بناء المقترح')],
      },
      {
        id: 'critique', en: 'Get it critiqued', ar: 'اطلب نقده',
        say: 'Let the research council read it from four angles and tell you what a reviewer would question.',
        sayAr: 'دع مجلس البحث يقرؤه من أربع زوايا ويخبرك بما قد يعترض عليه المراجع.',
        tips: ['Answer each point in the proposal itself, not only in your head.'],
        tipsAr: ['عالج كل ملاحظة في نص المقترح نفسه.'],
        tools: [tool('/council', 'Research council', 'مجلس البحث')],
      },
      {
        id: 'checklist', en: 'Run the checklist', ar: 'راجع قائمة التحقق',
        say: 'Last, go through the proposal checklist so nothing the ethics committee asks for is missing.',
        sayAr: 'أخيرًا، راجع قائمة تحقق المقترح حتى لا ينقص شيء تطلبه لجنة الأخلاقيات.',
        tips: ['The consent form template is on the same page.'],
        tipsAr: ['نموذج الموافقة المستنيرة في الصفحة نفسها.'],
        tools: [tool('/learn?tab=checklists', 'Checklists & forms', 'قوائم التحقق والنماذج')],
      },
      {
        id: 'references', en: 'Verify every reference', ar: 'تحقق من كل مرجع',
        say: 'First, check that every reference exists and says what you cite it for.',
        sayAr: 'أولًا، تأكد أن كل مرجع موجود ويقول ما تستشهد به.',
        tips: ['Paste the whole reference list at once.', 'Fix or remove anything marked not found.'],
        tipsAr: ['الصق قائمة المراجع كاملة دفعة واحدة.', 'صحّح أو احذف كل مرجع لم يُعثر عليه.'],
        tools: [tool('/verify', 'Verify references', 'التحقق من المراجع'), tool('/citation', 'Citation studio', 'الاستشهاد والمراجع')],
      },
      {
        id: 'claims', en: 'Back each claim', ar: 'اسند كل ادعاء',
        say: 'Next, match each important claim to the passage in the paper behind it.',
        sayAr: 'بعد ذلك، طابق كل ادعاء مهم مع النص الذي يسنده في الورقة.',
        tips: ['Soften a claim the source only partly supports.'],
        tipsAr: ['خفّف صياغة الادعاء إذا كان المصدر يسنده جزئيًا فقط.'],
        tools: [tool('/evidence', 'Claim → source', 'الادعاء ومصدره')],
      },
      {
        id: 'language', en: 'Improve the language', ar: 'حسّن اللغة',
        say: 'Now make the English read naturally, section by section, without changing your meaning.',
        sayAr: 'الآن اجعل الإنجليزية طبيعية، قسمًا بعد قسم، دون تغيير المعنى.',
        tips: ['Work on one section at a time.', 'Read the result aloud before you keep it.'],
        tipsAr: ['اعمل على قسم واحد في كل مرة.', 'اقرأ النتيجة بصوت عالٍ قبل اعتمادها.'],
        tools: [tool('/studio?tab=voice', 'Human voice', 'الصياغة الطبيعية')],
      },
      {
        id: 'appraise', en: 'Appraise the methods', ar: 'قيّم المنهجية',
        say: 'Read your own methods the way a reviewer would. The appraisal points out bias and gaps.',
        sayAr: 'اقرأ منهجيتك كما يقرؤها المراجع. يكشف التقييم التحيز والثغرات.',
        tips: ['State limitations openly in the discussion.'],
        tipsAr: ['اذكر حدود الدراسة بوضوح في المناقشة.'],
        tools: [tool('/studio?tab=analysis', 'Critical appraisal', 'التقييم النقدي')],
      },
      {
        id: 'originality', en: 'Check originality', ar: 'افحص الأصالة',
        say: 'Last, check the text for close overlap with your sources before anyone else does.',
        sayAr: 'أخيرًا، افحص النص بحثًا عن تشابه كبير مع مصادرك قبل أن يفعل غيرك.',
        tips: ['Rewrite overlapping sentences in your own words and cite them.'],
        tipsAr: ['أعد كتابة الجمل المتشابهة بأسلوبك واستشهد بمصدرها.'],
        tools: [tool('/studio?tab=originality', 'Originality check', 'فحص الأصالة'), tool('/thesis', 'Thesis formatter', 'تنسيق الرسالة')],
      },
      {
        id: 'clean', en: 'Check and clean the data', ar: 'افحص البيانات ونظّفها',
        say: 'Start with quality: missing values, impossible numbers and duplicates.',
        sayAr: 'ابدأ بالجودة: القيم الناقصة، والأرقام المستحيلة، والتكرار.',
        tips: ['Import from Excel or SPSS first if your data is outside the app.', 'Keep a note of every change you make.'],
        tipsAr: ['استورد من Excel أو SPSS أولًا إن كانت بياناتك خارج التطبيق.', 'دوّن كل تعديل تجريه.'],
        tools: [tool('/data', 'Import & data entry', 'الاستيراد وإدخال البيانات'), tool('/analysis', 'Statistical analysis', 'التحليل الإحصائي')],
      },
      {
        id: 'reanalyse', en: 'Run a stronger analysis', ar: 'أجرِ تحليلًا أقوى',
        say: 'Then rerun the analysis with the right tests, adjusted models where needed, and clear tables.',
        sayAr: 'ثم أعد التحليل بالاختبارات الصحيحة، ونماذج معدّلة عند الحاجة، وجداول واضحة.',
        tips: ['Report effect sizes with confidence intervals.'],
        tipsAr: ['اذكر حجم الأثر مع فترات الثقة.'],
        tools: [tool('/analysis', 'Statistical analysis', 'التحليل الإحصائي')],
      },
      {
        id: 'pool', en: 'Compare with other studies', ar: 'قارن بالدراسات الأخرى',
        say: 'Finally, if similar studies exist, pool them with yours in a meta-analysis to put your result in context.',
        sayAr: 'أخيرًا، إن وُجدت دراسات مشابهة، ادمجها مع دراستك في تحليل تلوي لتضع نتيجتك في سياقها.',
        tips: ['Only pool studies that measured the same outcome.'],
        tipsAr: ['لا تدمج إلا الدراسات التي قاست النتيجة نفسها.'],
        tools: [tool('/meta?tab=meta', 'Meta-analysis', 'التحليل التلوي')],
      },
    ],
    next: 'publish',
  },
  {
    id: 'publish', icon: Send, tone: 'publishing',
    title: 'Publish existing research', ar: 'انشر بحثًا موجودًا',
    tag: 'From a finished paper to publication', tagAr: 'من ورقة مكتملة إلى النشر',
    hello: "Let's get your work published. Where are you right now?",
    helloAr: 'لننشر عملك. أين أنت الآن؟',
    starts: [
      { id: 'choose', en: 'Choosing a journal', ar: 'أختار المجلة', step: 'journal' },
      { id: 'ready', en: 'Ready to submit', ar: 'جاهز للإرسال', step: 'checks' },
      { id: 'submitted', en: 'Already submitted', ar: 'أرسلته بالفعل', step: 'track' },
    ],
    steps: [
      {
        id: 'journal', en: 'Find the right journal', ar: 'اختر المجلة المناسبة',
        say: 'Start with the journal. Compare fit, fees, waivers and how long they take to decide.',
        sayAr: 'ابدأ بالمجلة. قارن الملاءمة، والرسوم، والإعفاءات، ومدة اتخاذ القرار.',
        tips: ['Check for a fee waiver for authors from your country.', 'Avoid journals that are not indexed in PubMed or Scopus.'],
        tipsAr: ['تحقق من الإعفاء من الرسوم لمؤلفي بلدك.', 'تجنب المجلات غير المفهرسة في PubMed أو Scopus.'],
        tools: [tool('/publishing?tab=journals', 'Journal finder', 'اختيار المجلة')],
      },
      {
        id: 'checks', en: 'Run the final checks', ar: 'أجرِ الفحوص النهائية',
        say: 'Before you submit, check the references, the originality and the submission checklist.',
        sayAr: 'قبل الإرسال، افحص المراجع والأصالة وقائمة تحقق الإرسال.',
        tips: ['Match the reference style to the journal.', 'Follow the reporting guideline for your design.'],
        tipsAr: ['طابق نمط المراجع مع المجلة.', 'اتبع دليل الإبلاغ الخاص بنوع دراستك.'],
        tools: [tool('/verify', 'Verify references', 'التحقق من المراجع'), tool('/studio?tab=originality', 'Originality check', 'فحص الأصالة'), tool('/learn?tab=checklists', 'Submission checklist', 'قائمة تحقق الإرسال')],
      },
      {
        id: 'manuscript', en: 'Prepare the manuscript', ar: 'جهّز المخطوطة',
        say: 'Paste the manuscript to check it is ready, then prepare the cover letter.',
        sayAr: 'الصق المخطوطة للتأكد من جاهزيتها، ثم جهّز خطاب التقديم.',
        tips: ['Keep within the word limit of the journal.', 'A conference abstract can come from the same page.'],
        tipsAr: ['التزم بحد الكلمات في المجلة.', 'يمكنك إعداد ملخص مؤتمر من الصفحة نفسها.'],
        tools: [tool('/publishing?tab=manuscript', 'Manuscript ready', 'تجهيز المخطوطة')],
      },
      {
        id: 'track', en: 'Track the submission', ar: 'تابع الإرسال',
        say: 'Once it is sent, log it so you know where it stands and when to follow up.',
        sayAr: 'بعد الإرسال، سجّله لتعرف أين وصل ومتى تتابع.',
        tips: ['Answer reviewers point by point, politely.', 'If rejected, move to the next journal on your list within a week.'],
        tipsAr: ['أجب المراجعين نقطة بنقطة وبأدب.', 'إن رُفض، انتقل إلى المجلة التالية في قائمتك خلال أسبوع.'],
        tools: [tool('/publishing?tab=tracker', 'Submission tracker', 'متابعة الإرسال')],
      },
      {
        id: 'portfolio', en: 'Add it to your portfolio', ar: 'أضفه إلى ملفك',
        say: 'When it is published, add it to your ORCID and research portfolio.',
        sayAr: 'عند النشر، أضفه إلى ORCID وملفك البحثي.',
        tips: ['Share the paper with your team and in a journal club.'],
        tipsAr: ['شارك الورقة مع فريقك وفي نادي المجلات.'],
        tools: [tool('/portfolio', 'ORCID & portfolio', 'ملفك البحثي')],
      },
    ],
  },
];

export const pathwayById = (id) => PATHWAYS.find((p) => p.id === id);

// The ordered steps for a pathway, given the answer to the guide's first question.
export function routeFor(pathway, startId) {
  const start = pathway.starts.find((s) => s.id === startId);
  if (!start) return [];
  if (start.steps) return start.steps.map((id) => pathway.steps.find((s) => s.id === id)).filter(Boolean);
  const from = pathway.steps.findIndex((s) => s.id === start.step);
  return pathway.steps.slice(Math.max(0, from));
}

// When a tool page was opened from a guide, the guide it belongs to (else nothing).
export function pathwayForPath(pathname, search = '') {
  let from = '';
  try { from = sessionStorage.getItem('era:from') || ''; } catch { /* storage blocked */ }
  if (!from.startsWith('path:')) return undefined;
  const path = pathwayById(from.slice(5));
  if (!path) return undefined;
  const full = pathname + search;
  const lists = path.steps.some((s) => s.tools.some((t) => t.to === full || t.to.split('?')[0] === pathname));
  return lists ? path : undefined;
}
