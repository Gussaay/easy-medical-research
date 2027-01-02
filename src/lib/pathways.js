// The three main pathways. Each one is a guided route through the app's tools:
// the guide asks where you are, then walks you through the steps in order.
// The steps fall into the six stages of a project (23 Dec 2026: one map, and each stage's
// name says what is inside). Developing a study goes through all six; enhancing starts at
// the data or the writing; publishing starts at the writing.
// `improve` marks the writing steps the paper's own page works through, chapter by chapter.
// Every string has an English and an Arabic form; a screen shows one of them.
import { FlaskConical, PenLine, Send } from 'lucide-react';
import { ENGLISH_ONLY } from './store.js';

// The growth tool belongs to a study that weighs or measures children, not to every one.
export const MEASURES_GROWTH = /\b(growth|nutrition\w*|malnutrition|stunt\w*|wast(?:ing|ed)|underweight|overweight|obes\w+|anthropomet\w*|birth ?weight|weight|height|failure to thrive|muac|z-?scores?)\b|نمو|تغذية|تقزم|هزال|وزن/i;
const tool = (to, en, ar) => ({ to, en, ar });

// Steps more than one pathway shares. Each step carries the stage it belongs to.
const WRITE = {
  id: 'write', stage: 'write', improve: true, en: 'Write the research', ar: 'اكتب البحث',
  say: 'Write the thesis or research report. Keep the language natural, cite as you go, and check every reference is real.',
  sayAr: 'اكتب الرسالة أو تقرير البحث. اجعل اللغة طبيعية، واستشهد أثناء الكتابة، وتأكد أن كل مرجع حقيقي.',
  tips: ['Write methods and results first, introduction last.', 'Run the reference check before anyone reads the draft.'],
  tipsAr: ['اكتب المنهجية والنتائج أولًا، والمقدمة أخيرًا.', 'افحص المراجع قبل أن يقرأ أحد المسودة.'],
  tools: [tool('/thesis', 'My document', 'مستندي'), tool('/studio?tab=voice', 'Human voice', 'الصياغة الطبيعية'), tool('/citation', 'Citation studio', 'الاستشهاد والمراجع'), tool('/verify', 'Verify references', 'التحقق من المراجع'), tool('/figures?tab=diagrams', 'Study diagrams', 'مخططات الدراسة'), ...(ENGLISH_ONLY ? [] : [tool('/arabic-writing', 'Arabic writing assistant', 'مساعد الكتابة بالعربية')])],
};

const PAPER = {
  id: 'paper', stage: 'write', en: 'Write the paper from it', ar: 'اكتب الورقة العلمية منه',
  say: 'Now turn the research into a journal paper: shorter, one main message, and in the format the journal asks for.',
  sayAr: 'الآن حوّل البحث إلى ورقة لمجلة: أقصر، برسالة رئيسية واحدة، وبالشكل الذي تطلبه المجلة.',
  tips: ['Keep to the word limit; most papers are 3000 to 4000 words.', 'Follow the reporting guideline for your design, such as STROBE or CONSORT.', 'One clear figure often says more than two tables.'],
  tipsAr: ['التزم بحد الكلمات؛ معظم الأوراق من 3000 إلى 4000 كلمة.', 'اتبع دليل الإبلاغ الخاص بنوع دراستك، مثل STROBE أو CONSORT.', 'شكل واحد واضح يقول أحيانًا أكثر من جدولين.'],
  tools: [tool('/thesis', 'My document', 'مستندي'), tool('/studio?tab=voice', 'Human voice', 'الصياغة الطبيعية'), ...(ENGLISH_ONLY ? [] : [tool('/arabic-writing', 'Arabic writing assistant', 'مساعد الكتابة بالعربية')]), tool('/figures?tab=diagrams', 'Study diagrams', 'مخططات الدراسة'), tool('/citation', 'Citation studio', 'الاستشهاد والمراجع')],
};

const MANUSCRIPT = {
  id: 'manuscript', stage: 'write', en: 'Prepare the manuscript', ar: 'جهّز المخطوطة',
  say: 'Check the manuscript is ready, then prepare the cover letter.',
  sayAr: 'تأكد من جاهزية المخطوطة، ثم جهّز خطاب التقديم.',
  tips: ['Keep within the word limit of the journal.', 'A conference abstract can come from the same page.'],
  tipsAr: ['التزم بحد الكلمات في المجلة.', 'يمكنك إعداد ملخص مؤتمر من الصفحة نفسها.'],
  tools: [tool('/check', 'Check my document', 'افحص مستندي'), tool('/publishing?tab=manuscript', 'Submission pack', 'حزمة الإرسال'), tool('/figures?tab=abstract', 'Graphical abstract', 'الملخص المصور'), tool('/figures?tab=diagrams', 'Study diagrams', 'مخططات الدراسة')],
};

// With the paper's data attached, publishing first reruns the analysis from the data.
const DATACHECK = {
  id: 'datacheck', stage: 'data', en: 'Rerun the analysis from your data', ar: 'أعد التحليل من بياناتك',
  say: 'Your data is attached. Run the analysis again from the start, then make sure every number in the results matches it.',
  sayAr: 'بياناتك مرفقة. أعد التحليل من البداية، ثم تأكد أن كل رقم في النتائج يطابقها.',
  tips: ['Check the sample size in the abstract, methods and tables is the same.', 'Report effect sizes with confidence intervals, not only p values.'],
  tipsAr: ['تأكد أن حجم العينة واحد في الملخص والمنهجية والجداول.', 'اذكر حجم الأثر مع فترات الثقة، لا قيمة p وحدها.'],
  tools: [tool('/analysis', 'Statistical analysis', 'التحليل الإحصائي'), tool('/data', 'Forms & data entry', 'النماذج وإدخال البيانات')],
};

// The paper itself, then the publishing stage, in that order.
// LATER names them for a start that lists its steps.
const TO_PAPER = [PAPER, MANUSCRIPT];
const TO_PUBLISH = [
  {
    id: 'journal', stage: 'publish', en: 'Find the right journal', ar: 'اختر المجلة المناسبة',
    say: 'Start with the journal. Compare fit, fees, waivers and how long they take to decide.',
    sayAr: 'ابدأ بالمجلة. قارن الملاءمة، والرسوم، والإعفاءات، ومدة اتخاذ القرار.',
    tips: ['Check for a fee waiver for authors from your country.', 'Verify the journal’s scope, peer review, editorial integrity and indexing claims independently; lack of PubMed or Scopus indexing alone does not establish predatory practice.'],
    tipsAr: ['تحقق من الإعفاء من الرسوم لمؤلفي بلدك.', 'تجنب المجلات غير المفهرسة في PubMed أو Scopus.'],
    tools: [tool('/publishing?tab=journals', 'Journal finder', 'اختيار المجلة')],
  },
  {
    id: 'checks', stage: 'publish', en: 'Run the final checks', ar: 'أجرِ الفحوص النهائية',
    mustVerify: true,
    say: 'Before you submit, check the references, the originality and the submission checklist.',
    sayAr: 'قبل الإرسال، افحص المراجع والأصالة وقائمة تحقق الإرسال.',
    tips: ['Match the reference style to the journal.', 'Follow the reporting guideline for your design.'],
    tipsAr: ['طابق نمط المراجع مع المجلة.', 'اتبع دليل الإبلاغ الخاص بنوع دراستك.'],
    tools: [tool('/verify', 'Verify references', 'التحقق من المراجع'), tool('/studio?tab=originality', 'Originality check', 'فحص الأصالة'), tool('/learn?tab=checklists', 'Submission checklist', 'قائمة تحقق الإرسال')],
  },
  {
    id: 'track', stage: 'publish', en: 'Track the submission', ar: 'تابع الإرسال',
    say: 'Once it is sent, log it so you know where it stands and when to follow up.',
    sayAr: 'بعد الإرسال، سجّله لتعرف أين وصل ومتى تتابع.',
    tips: ['Answer reviewers point by point, politely.', 'If rejected, move to the next journal on your list within a week.'],
    tipsAr: ['أجب المراجعين نقطة بنقطة وبأدب.', 'إن رُفض، انتقل إلى المجلة التالية في قائمتك خلال أسبوع.'],
    tools: [tool('/publishing?tab=tracker', 'Submission tracker', 'متابعة الإرسال')],
  },
  {
    id: 'portfolio', stage: 'publish', en: 'Add it to your portfolio', ar: 'أضفه إلى ملفك',
    say: 'When it is published, add it to your ORCID and research portfolio.',
    sayAr: 'عند النشر، أضفه إلى ORCID وملفك البحثي.',
    tips: ['Share the paper with your team and in a journal club.'],
    tipsAr: ['شارك الورقة مع فريقك وفي نادي المجلات.'],
    tools: [tool('/portfolio', 'ORCID & portfolio', 'ملفك البحثي')],
  },
];
const LATER = [...TO_PAPER, ...TO_PUBLISH].map((x) => x.id);

// A review has studies where another project has data (23 Dec 2026): the same stage, its own steps.
const REVIEW_STAGE = [
  {
    id: 'gather', stage: 'data', en: 'Gather the studies', ar: 'اجمع الدراسات',
    say: 'Search the databases at once, or bring the records you exported. Duplicates are removed for you.',
    sayAr: 'ابحث في قواعد البيانات دفعة واحدة، أو أحضر السجلات التي صدّرتها. يُحذف المكرر لك.',
    tips: ['Register the protocol on PROSPERO before you extract data.', 'Keep the exact search words and the date for your methods.'],
    tipsAr: ['سجّل البروتوكول في PROSPERO قبل استخراج البيانات.', 'احتفظ بكلمات البحث وتاريخه لقسم المنهجية.'],
    tools: [tool('/studies?at=gather', 'Studies', 'الدراسات')],
  },
  {
    id: 'screen', stage: 'data', en: 'Screen them', ar: 'افرز الدراسات',
    say: 'Decide which records belong. The order learns from your decisions, and the app says when you may stop.',
    sayAr: 'قرر أي السجلات تنتمي. يتعلم الترتيب من قراراتك، ويخبرك التطبيق متى يمكنك التوقف.',
    tips: ['Ask a second person to screen on their own, then compare.'],
    tipsAr: ['اطلب من شخص ثانٍ أن يفرز وحده، ثم قارنا.'],
    tools: [tool('/studies?at=screen', 'Studies', 'الدراسات')],
  },
  {
    id: 'extract', stage: 'data', en: 'Extract the data and judge the bias', ar: 'استخرج البيانات وقيّم التحيز',
    say: 'Take the same facts from every included study, and judge how far each one can be trusted.',
    sayAr: 'خذ المعلومات نفسها من كل دراسة مشمولة، واحكم على مدى الثقة بكل منها.',
    tips: ['Check every extracted number against its paper.'],
    tipsAr: ['طابق كل رقم مستخرج مع ورقته.'],
    tools: [tool('/studies?at=extract', 'Studies', 'الدراسات')],
  },
  {
    id: 'combine', stage: 'data', en: 'Combine the results', ar: 'ادمج النتائج',
    say: 'Pool the results where the studies allow it, or describe them side by side. The PRISMA flow is drawn from your screening.',
    sayAr: 'ادمج النتائج حيث تسمح الدراسات، أو صفها جنبًا إلى جنب. يُرسم مخطط PRISMA من فرزك.',
    tips: ['Only pool studies that measured the same outcome.'],
    tipsAr: ['لا تدمج إلا الدراسات التي قاست النتيجة نفسها.'],
    tools: [tool('/studies?at=combine', 'Studies', 'الدراسات')],
  },
];
// A case report is written from one patient, with the CARE headings, and is a paper already.
const CASE_WRITE = {
  ...WRITE, en: 'Write the case report', ar: 'اكتب تقرير الحالة',
  say: 'Write it under the CARE headings. Get the patient’s written consent first, and leave out anything that could name them.',
  sayAr: 'اكتبه تحت عناوين CARE. خذ موافقة المريض المكتوبة أولًا، واترك كل ما قد يكشف هويته.',
  tips: ['Say in one sentence what this case teaches.', 'Give the dates as intervals, not as dates.'],
  tipsAr: ['قل في جملة واحدة ماذا تعلّم هذه الحالة.', 'اذكر الأزمنة كفترات لا كتواريخ.'],
  tools: [tool('/case-report', 'Case report', 'تقرير حالة'), ...WRITE.tools],
};

export const PATHWAYS = [
  {
    id: 'develop', icon: FlaskConical, tone: 'literature',
    title: 'Develop research', ar: 'طوّر بحثًا جديدًا',
    tag: 'From an idea to a published paper', tagAr: 'من الفكرة إلى ورقة منشورة',
    hello: "Let's build your study together, one step at a time. What do you have so far?",
    helloAr: 'لنبنِ دراستك معًا خطوة بخطوة. ماذا لديك حتى الآن؟',
    starts: [
      { id: 'topic', en: 'Just a topic or an idea', ar: 'موضوع أو فكرة فقط', step: 'question' },
      { id: 'question', en: 'A clear research question', ar: 'سؤال بحثي واضح', step: 'known' },
      { id: 'proposal', en: 'A draft proposal', ar: 'مسودة مقترح', step: 'proposal' },
      { id: 'review', en: 'A systematic review', ar: 'مراجعة منهجية', step: 'question', hidden: true },
      { id: 'case', en: 'A case to report', ar: 'حالة لتقريرها', steps: ['known', 'write', 'manuscript', ...TO_PUBLISH.map((x) => x.id)], hidden: true },
    ],
    steps: [
      {
        id: 'question', stage: 'question', en: 'Sharpen your question', ar: 'حدّد سؤالك بدقة',
        say: 'First, turn the idea into one answerable question. Use PICO for interventions, PECO for exposures; use a design-appropriate framework for descriptive, diagnostic or qualitative questions. Specify the population, comparison when relevant, outcome and timeframe.',
        sayAr: 'حوّل الفكرة إلى سؤال قابل للإجابة: PICO للتدخلات وPECO للتعرضات، وإطار مناسب للتصاميم الأخرى.',
        tips: ['Keep it to one sentence.', 'Choose an outcome you can actually measure.', 'Let the research council suggest and critique hypotheses.'],
        tipsAr: ['اجعله جملة واحدة.', 'اختر نتيجة يمكنك قياسها فعلًا.', 'دع مجلس البحث يقترح الفرضيات وينقدها.'],
        tools: [tool('/council', 'Research council', 'مجلس البحث')],
      },
      {
        id: 'known', stage: 'literature', en: 'See what is already known', ar: 'اعرف ما هو معروف',
        say: 'Next, search the literature so your study fills a real gap. Save the key papers to a project in your library.',
        sayAr: 'بعد ذلك، ابحث في الأدبيات حتى تسد دراستك فجوة حقيقية. احفظ الأوراق المهمة في مشروع داخل مكتبتك.',
        tips: ['Look for a recent systematic review first.', 'Note local studies from your country or region.', 'Ten to twenty strong papers are enough to start.'],
        tipsAr: ['ابحث أولًا عن مراجعة منهجية حديثة.', 'دوّن الدراسات المحلية من بلدك أو منطقتك.', 'يكفي للبدء عشر إلى عشرين ورقة قوية.'],
        tools: [tool('/literature', 'Find papers', 'ابحث عن أوراق'), tool('/library', 'My library', 'مكتبتي')],
      },
      {
        id: 'proposal', stage: 'proposal', en: 'Write the proposal', ar: 'اكتب المقترح',
        say: 'Now write the proposal: background, objectives, methods, and the sample size you need.',
        sayAr: 'الآن اكتب المقترح: الخلفية، والأهداف، والمنهجية، وحجم العينة الذي تحتاجه.',
        tips: ['Pick the template that fits: thesis, clinical study or review protocol.', 'Use the sample size calculator before you finalise methods.', 'Go through the proposal checklist before you submit it for approval.'],
        tipsAr: ['اختر القالب المناسب: رسالة، أو دراسة سريرية، أو بروتوكول مراجعة.', 'استخدم حاسبة حجم العينة قبل اعتماد المنهجية.', 'راجع قائمة تحقق المقترح قبل تقديمه للموافقة.'],
        tools: [tool('/proposal', 'Proposal builder', 'بناء المقترح'), tool('/learn?tab=checklists', 'Proposal checklist', 'قائمة تحقق المقترح'), tool('/comments', 'Comments', 'الملاحظات')],
      },
      {
        id: 'form', stage: 'data', en: 'Make your questionnaire', ar: 'أنشئ استبيانك',
        say: 'With the proposal approved, make the questionnaire. Each thing your proposal measures becomes a question, to print, to send to KoboToolbox or to fill here.',
        sayAr: 'بعد اعتماد المقترح، أنشئ الاستبيان. كل ما يقيسه مقترحك يصبح سؤالًا، للطباعة أو لإرساله إلى KoboToolbox أو لملئه هنا.',
        tips: ['Use study IDs, never names or phone numbers.', 'Set ranges so typing mistakes are caught.', 'Test the form on two or three cases first.'],
        tipsAr: ['استخدم أرقامًا تعريفية للدراسة، لا الأسماء ولا أرقام الهواتف.', 'ضع نطاقات للقيم حتى تُكتشف أخطاء الإدخال.', 'جرّب النموذج على حالتين أو ثلاث أولًا.'],
        tools: [tool('/questionnaire', 'Questionnaire', 'الاستبيان'), tool('/data', 'Forms & data entry', 'النماذج وإدخال البيانات')],
      },
      {
        id: 'collect', stage: 'data', en: 'Collect and check the data', ar: 'اجمع البيانات وراجعها',
        say: 'Collect your records and check them as they come in.',
        sayAr: 'اجمع سجلاتك وراجعها أولًا بأول.',
        tips: ['Check a few records each day.', 'Import from Excel or SPSS if you collected on paper or another app.'],
        tipsAr: ['راجع بعض السجلات كل يوم.', 'استورد من Excel أو SPSS إن جمعت البيانات ورقيًا أو بتطبيق آخر.'],
        tools: [tool('/data', 'Forms & data entry', 'النماذج وإدخال البيانات'), { ...tool('/child-health', 'Child measurements', 'قياسات الطفل'), when: MEASURES_GROWTH }],
      },
      {
        id: 'analyse', stage: 'data', en: 'Analyse the results', ar: 'حلّل النتائج',
        say: 'Time to analyse: check data quality, clean it, run the tests from your plan, and build the tables.',
        sayAr: 'حان وقت التحليل: افحص جودة البيانات ونظّفها، وأجرِ الاختبارات حسب خطتك، وأنشئ الجداول.',
        tips: ['Follow the analysis plan from your proposal.', 'Report effect sizes with confidence intervals, not only p values.'],
        tipsAr: ['اتبع خطة التحليل في مقترحك.', 'اذكر حجم الأثر مع فترات الثقة، لا قيم p فقط.'],
        tools: [tool('/analysis', 'Statistical analysis', 'التحليل الإحصائي')],
      },
      WRITE,
      ...TO_PAPER,
      ...TO_PUBLISH,
    ],
  },
  {
    id: 'enhance', icon: PenLine, tone: 'writing',
    title: 'Enhance existing research', ar: 'حسّن بحثًا موجودًا',
    tag: 'Strengthen a draft or dataset, then write the paper and publish', tagAr: 'قوِّ مسودة أو بيانات، ثم اكتب الورقة وانشر',
    hello: 'Let\'s make what you have stronger. What would you like to improve?',
    helloAr: 'لنجعل ما لديك أقوى. ماذا تريد أن تحسّن؟',
    starts: [
      { id: 'draft', en: 'A manuscript or thesis draft', ar: 'مسودة ورقة أو رسالة', steps: ['references', 'claims', 'language', 'appraise', 'originality', ...LATER] },
      { id: 'data', en: 'Data I have collected', ar: 'بيانات جمعتها', steps: ['clean', 'reanalyse', 'pool', 'write', ...LATER] },
      // A draft with its data: check and rerun the analysis first, then improve the draft with the new results.
      { id: 'both', en: 'A draft and its data', ar: 'مسودة وبياناتها', steps: ['clean', 'reanalyse', 'references', 'claims', 'language', 'appraise', 'originality', ...LATER] },
      // Enhancing starts at the research stage now. Projects that began on a proposal keep their route.
      { id: 'proposal', en: 'A proposal', ar: 'مقترح', hidden: true, steps: ['evidence', 'strengthen', 'critique', 'checklist'] },
    ],
    steps: [
      {
        id: 'evidence', stage: 'literature', en: 'Update the evidence', ar: 'حدّث الأدلة',
        say: 'Start by checking the background is current. Search for anything published since you wrote it.',
        sayAr: 'ابدأ بالتأكد أن الخلفية حديثة. ابحث عن أي جديد نُشر منذ كتبتها.',
        tips: ['Filter to the last three years.', 'Make sure each claim in the background has its source.'],
        tipsAr: ['حدّد البحث بآخر ثلاث سنوات.', 'تأكد أن لكل ادعاء في الخلفية مصدره.'],
        tools: [tool('/literature', 'Find papers', 'ابحث عن أوراق'), tool('/evidence', 'Claim → source', 'الادعاء ومصدره')],
      },
      {
        id: 'strengthen', stage: 'proposal', en: 'Strengthen the proposal', ar: 'قوِّ المقترح',
        say: 'Open your proposal and use Enhance. It points out weak objectives, vague methods and a missing sample size.',
        sayAr: 'افتح مقترحك واستخدم التحسين. يشير إلى الأهداف الضعيفة والمنهجية الغامضة وحجم العينة الناقص.',
        tips: ['Objectives should be specific and measurable.', 'Recheck the sample size with your real numbers.'],
        tipsAr: ['يجب أن تكون الأهداف محددة وقابلة للقياس.', 'أعد حساب حجم العينة بأرقامك الحقيقية.'],
        tools: [tool('/proposal', 'Proposal builder', 'بناء المقترح')],
      },
      {
        id: 'critique', stage: 'proposal', en: 'Get it critiqued', ar: 'اطلب نقده',
        say: 'Let the research council read it from four angles and tell you what a reviewer would question.',
        sayAr: 'دع مجلس البحث يقرؤه من أربع زوايا ويخبرك بما قد يعترض عليه المراجع.',
        tips: ['Answer each point in the proposal itself, not only in your head.'],
        tipsAr: ['عالج كل ملاحظة في نص المقترح نفسه.'],
        tools: [tool('/council', 'Research council', 'مجلس البحث')],
      },
      {
        id: 'checklist', stage: 'proposal', en: 'Run the checklist', ar: 'راجع قائمة التحقق',
        say: 'Last, go through the proposal checklist so nothing the ethics committee asks for is missing.',
        sayAr: 'أخيرًا، راجع قائمة تحقق المقترح حتى لا ينقص شيء تطلبه لجنة الأخلاقيات.',
        tips: ['The consent form template is on the same page.'],
        tipsAr: ['نموذج الموافقة المستنيرة في الصفحة نفسها.'],
        tools: [tool('/learn?tab=checklists', 'Checklists & forms', 'قوائم التحقق والنماذج')],
      },
      {
        id: 'references', stage: 'write', improve: true, en: 'Verify every reference', ar: 'تحقق من كل مرجع',
        mustVerify: true,
        say: 'First, check that every reference exists and says what you cite it for.',
        sayAr: 'أولًا، تأكد أن كل مرجع موجود ويقول ما تستشهد به.',
        tips: ['Paste the whole reference list at once.', 'Fix or remove anything marked not found.'],
        tipsAr: ['الصق قائمة المراجع كاملة دفعة واحدة.', 'صحّح أو احذف كل مرجع لم يُعثر عليه.'],
        tools: [tool('/verify', 'Verify references', 'التحقق من المراجع'), tool('/citation', 'Citation studio', 'الاستشهاد والمراجع')],
      },
      {
        id: 'claims', stage: 'write', improve: true, en: 'Back each claim', ar: 'اسند كل ادعاء',
        say: 'Next, match each important claim to the passage in the paper behind it.',
        sayAr: 'بعد ذلك، طابق كل ادعاء مهم مع النص الذي يسنده في الورقة.',
        tips: ['Soften a claim the source only partly supports.'],
        tipsAr: ['خفّف صياغة الادعاء إذا كان المصدر يسنده جزئيًا فقط.'],
        tools: [tool('/evidence', 'Claim → source', 'الادعاء ومصدره')],
      },
      {
        id: 'language', stage: 'write', improve: true, en: 'Improve the language', ar: 'حسّن اللغة',
        say: 'Now make the English read naturally, section by section, without changing your meaning.',
        sayAr: 'الآن اجعل الإنجليزية طبيعية، قسمًا بعد قسم، دون تغيير المعنى.',
        tips: ['Work on one section at a time.', 'Read the result aloud before you keep it.'],
        tipsAr: ['اعمل على قسم واحد في كل مرة.', 'اقرأ النتيجة بصوت عالٍ قبل اعتمادها.'],
        tools: [tool('/studio?tab=voice', 'Human voice', 'الصياغة الطبيعية')],
      },
      {
        id: 'appraise', stage: 'write', improve: true, en: 'Appraise the methods', ar: 'قيّم المنهجية',
        say: 'Read your own methods the way a reviewer would. The appraisal points out bias and gaps.',
        sayAr: 'اقرأ منهجيتك كما يقرؤها المراجع. يكشف التقييم التحيز والثغرات.',
        tips: ['State limitations openly in the discussion.'],
        tipsAr: ['اذكر حدود الدراسة بوضوح في المناقشة.'],
        tools: [tool('/read?open=appraise', 'Critical appraisal', 'التقييم النقدي')],
      },
      {
        id: 'originality', stage: 'write', improve: true, en: 'Check originality', ar: 'افحص الأصالة',
        say: 'Last, check the text for close overlap with your sources before anyone else does.',
        sayAr: 'أخيرًا، افحص النص بحثًا عن تشابه كبير مع مصادرك قبل أن يفعل غيرك.',
        tips: ['Rewrite overlapping sentences in your own words and cite them.'],
        tipsAr: ['أعد كتابة الجمل المتشابهة بأسلوبك واستشهد بمصدرها.'],
        tools: [tool('/studio?tab=originality', 'Originality check', 'فحص الأصالة'), tool('/thesis', 'My document', 'مستندي')],
      },
      {
        id: 'clean', stage: 'data', en: 'Check and clean the data', ar: 'افحص البيانات ونظّفها',
        say: 'Start with quality: missing values, impossible numbers and duplicates.',
        sayAr: 'ابدأ بالجودة: القيم الناقصة، والأرقام المستحيلة، والتكرار.',
        tips: ['Import from Excel or SPSS first if your data is outside the app.', 'Keep a note of every change you make.'],
        tipsAr: ['استورد من Excel أو SPSS أولًا إن كانت بياناتك خارج التطبيق.', 'دوّن كل تعديل تجريه.'],
        tools: [tool('/data', 'Forms & data entry', 'النماذج وإدخال البيانات'), tool('/analysis', 'Statistical analysis', 'التحليل الإحصائي')],
      },
      {
        id: 'reanalyse', stage: 'data', en: 'Run a stronger analysis', ar: 'أجرِ تحليلًا أقوى',
        say: 'Then rerun the analysis with the right tests, adjusted models where needed, and clear tables.',
        sayAr: 'ثم أعد التحليل بالاختبارات الصحيحة، ونماذج معدّلة عند الحاجة، وجداول واضحة.',
        tips: ['Report effect sizes with confidence intervals.'],
        tipsAr: ['اذكر حجم الأثر مع فترات الثقة.'],
        tools: [tool('/analysis', 'Statistical analysis', 'التحليل الإحصائي')],
      },
      {
        id: 'pool', stage: 'data', en: 'Compare with other studies', ar: 'قارن بالدراسات الأخرى',
        say: 'Finally, if similar studies exist, pool them with yours in a meta-analysis to put your result in context.',
        sayAr: 'أخيرًا، إن وُجدت دراسات مشابهة، ادمجها مع دراستك في تحليل تلوي لتضع نتيجتك في سياقها.',
        tips: ['Only pool studies that measured the same outcome.'],
        tipsAr: ['لا تدمج إلا الدراسات التي قاست النتيجة نفسها.'],
        tools: [tool('/studies?at=combine&show=meta', 'Meta-analysis', 'التحليل التلوي')],
      },
      WRITE,
      ...TO_PAPER,
      ...TO_PUBLISH,
    ],
  },
  {
    id: 'publish', icon: Send, tone: 'publishing',
    title: 'Publish existing research', ar: 'انشر بحثًا موجودًا',
    tag: 'From finished research to a published paper', tagAr: 'من بحث مكتمل إلى ورقة منشورة',
    hello: "Let's get your work published. Where are you right now?",
    helloAr: 'لننشر عملك. أين أنت الآن؟',
    starts: [
      { id: 'paper', en: 'Turning it into a paper', ar: 'أحوّله إلى ورقة', step: 'paper' },
      { id: 'choose', en: 'Choosing a journal', ar: 'أختار المجلة', step: 'journal' },
      { id: 'ready', en: 'Ready to submit', ar: 'جاهز للإرسال', step: 'checks' },
      { id: 'submitted', en: 'Already submitted', ar: 'أرسلته بالفعل', step: 'track' },
      // The paper with its data: rerun the analysis and match the results to it before choosing a journal.
      { id: 'data', en: 'My paper and its data', ar: 'ورقتي وبياناتها', steps: ['datacheck', 'manuscript', 'journal', 'checks', 'track', 'portfolio'] },
    ],
    steps: [DATACHECK, ...TO_PAPER, ...TO_PUBLISH],
  },
];

export const pathwayById = (id) => PATHWAYS.find((p) => p.id === id);

// The six shared research stages. Old stage IDs and step IDs are retained so
// existing project links, progress logs and uploaded work still resolve.
export const STAGES = [
  { id: 'question', n: 1, en: 'Research question', ar: 'سؤال البحث', say: 'Define the problem, question and objectives', sayAr: 'حدّد المشكلة والسؤال والأهداف', chapter: 1 },
  { id: 'literature', n: 2, en: 'Literature review', ar: 'مراجعة الأدبيات', say: 'Find, appraise and synthesise evidence; establish the gap', sayAr: 'ابحث عن الأدلة وقيّمها وادمجها وحدّد الفجوة', chapter: 2 },
  { id: 'proposal', n: 3, en: 'Protocol', ar: 'بروتوكول البحث', say: 'Design, sampling, ethics, analysis plan and approval', sayAr: 'التصميم والعينة والأخلاقيات وخطة التحليل والموافقة', chapter: 3 },
  { id: 'data', n: 4, en: 'Data & analysis', ar: 'البيانات والتحليل', say: 'Collect, validate, analyse and interpret your data', sayAr: 'اجمع البيانات وتحقق منها وحلّلها وفسّرها', chapter: 4 },
  { id: 'write', n: 5, en: 'Manuscript', ar: 'المخطوطة', say: 'Write, check and revise your thesis or paper', sayAr: 'اكتب رسالتك أو ورقتك وافحصها وراجعها', chapter: 8 },
  { id: 'publish', n: 6, en: 'Publication', ar: 'النشر', say: 'Journal choice, submission pack, replies and tracking', sayAr: 'اختيار المجلة وحزمة التقديم والردود والمتابعة', chapter: 9 },
];
// Human-readable aliases and legacy links resolve to the same workspace.
const OLD_STAGES = { idea: 'question', protocol: 'proposal', analysis: 'data', manuscript: 'write', research: 'write', paper: 'write', publication: 'publish', publishing: 'publish' };
/** Reviews work with studies as their data, rather than individual patient records. */
export const stageNamed = (stage, study = '') => (stage && stage.id === 'data' && study === 'review'
  ? { ...stage, en: 'Data & analysis (studies)', ar: 'بيانات الدراسات وتحليلها', say: 'Gather, screen, extract, assess bias and combine', sayAr: 'الجمع والفرز والاستخراج وتقييم التحيز والدمج' } : stage);
/** A project's stages as its pages show them, named for its work and numbered in order: a case report has no data stage. */
export const stagesFor = (route = [], study = '') => STAGES
  .filter((x) => study !== 'case' || route.some((s) => s.stage === x.id))
  .map((x, i) => ({ ...stageNamed(x, study), n: i + 1 }));
export const stageById = (id) => STAGES.find((x) => x.id === (OLD_STAGES[id] || id));

/** The stages a route passes through, in order. */
export const stagesOf = (route) => STAGES.filter((x) => route.some((s) => s.stage === x.id));

// hidden: no longer offered, kept for the projects and links that have it (26 Dec 2026: a draft and a proposal with data are one start).
/** What a new project starts from: one question, "What do you have?", in place of the pathways' names. */
export const BEGINNINGS = [
  { id: 'idea', pathway: 'develop', start: 'topic', en: 'An idea or a question', ar: 'فكرة أو سؤال', say: 'Proposal, questionnaire, data collection', sayAr: 'المقترح والاستبيان وجمع البيانات' },
  { id: 'existing-proposal', pathway: 'develop', start: 'proposal', en: 'An existing proposal', ar: 'مقترح بحثي قائم', say: 'Upload your draft, check and improve it', sayAr: 'ارفع المسودة وافحصها وحسّنها' },
  { id: 'data', hidden: true, pathway: 'enhance', start: 'data', en: 'Data and its proposal', ar: 'بيانات ومقترحها', say: 'Upload both, clean and analyse, then write', sayAr: 'ارفعهما ثم نظّف وحلل واكتب' },
  { id: 'draft', pathway: 'enhance', start: null, en: 'Research or data to analyse', ar: 'بحث أو بيانات للتحليل', say: 'Check and improve a draft, or analyse the data and write', sayAr: 'افحص المسودة وحسّنها، أو حلل البيانات واكتب' },
  { id: 'finished', pathway: 'publish', start: null, en: 'A finished paper to publish', ar: 'ورقة مكتملة للنشر', say: 'Choose the journal and prepare the submission', sayAr: 'اختر المجلة وجهّز التقديم' },
  { id: 'review', pathway: 'develop', start: 'review', study: 'review', en: 'A systematic review', ar: 'مراجعة منهجية', say: 'Gather studies, screen them, combine the results', sayAr: 'اجمع الدراسات وافرزها وادمج النتائج' },
  { id: 'case', pathway: 'develop', start: 'case', study: 'case', en: 'A case to report', ar: 'حالة لتقريرها', say: 'One patient, written with the CARE headings', sayAr: 'مريض واحد، بعناوين CARE' },
];
/** The ones a person is offered. */
export const beginningsShown = (value = '') => BEGINNINGS.filter((b) => !b.hidden || b.id === value);
export const beginningById = (id) => BEGINNINGS.find((b) => b.id === id);
/** Which beginning a project had. Old links name a pathway (?path=enhance), so they are understood too. */
export function beginningOf(pathway, start = null) {
  return BEGINNINGS.find((b) => b.pathway === pathway && b.start && b.start === start)
    || BEGINNINGS.find((b) => b.pathway === pathway && !['data', 'review', 'case'].includes(b.id));
}

/** Where the guide stands: the first step on the route not yet done or skipped.
 *  Worked out from the log, so a route that gains or reorders steps keeps everyone's place. */
export function positionIn(route, log = [], ahead = '') {
  const seen = new Set((log || []).map((l) => l.step));
  // Work already begun further on is carried on from there; what was passed over waits until after it.
  const from = ahead ? route.findIndex((s) => s.id === ahead) : -1;
  const later = from > 0 ? route.findIndex((s, i) => i >= from && !seen.has(s.id)) : -1;
  if (later !== -1) return later;
  const at = route.findIndex((s) => !seen.has(s.id));
  return at === -1 ? route.length : at;
}

/** How many of the route's steps are done or skipped, wherever they sit on it.
 *  A step added at the front (the data steps once a file is attached) does not
 *  hide the work done after it, as positionIn alone would (1.0.67 live check). */
export function doneIn(route, log = []) {
  const seen = new Set((log || []).map((l) => l.step));
  return route.filter((s) => seen.has(s.id)).length;
}

// The ordered steps for a pathway, given the answer to the guide's first question.
// study is what the project is made of (studies.js, studyOf): a review has studies in place of data,
// and a case report has no data stage.
export function routeFor(pathway, startId, study = '') {
  const start = pathway.starts.find((s) => s.id === startId);
  if (!start) return [];
  const from = pathway.steps.findIndex((s) => s.id === start.step);
  const route = start.steps
    ? start.steps.map((id) => pathway.steps.find((s) => s.id === id)).filter(Boolean)
    : pathway.steps.slice(Math.max(0, from));
  return checkReferencesOnce(forStudy(route, study || (['review', 'case'].includes(startId) ? startId : '')));
}

function forStudy(route, study) {
  if (study === 'case') return route.filter((s) => s.stage !== 'data').map((s) => (s.id === 'write' ? CASE_WRITE : s.id === 'known' ? { ...s, stage: 'question' } : s));
  const at = route.findIndex((s) => s.stage === 'data');
  if (study !== 'review' || at === -1) return route;
  return [...route.slice(0, at), ...REVIEW_STAGE, ...route.slice(at).filter((s) => s.stage !== 'data')];
}

// The references are checked once on a route. When an earlier step already
// checks them, the final checks keep only originality and the checklist.
function checkReferencesOnce(route) {
  let seen = false;
  return route.map((s) => {
    if (!s.mustVerify) return s;
    if (!seen) { seen = true; return s; }
    return {
      ...s,
      mustVerify: false,
      say: 'Your references were already checked earlier on this route. Before you submit, check the originality and the submission checklist.',
      sayAr: 'فُحصت مراجعك من قبل في هذا المسار. قبل الإرسال، افحص الأصالة وقائمة تحقق الإرسال.',
      tools: s.tools.filter((t) => !String(t.to).startsWith('/verify')),
    };
  });
}

