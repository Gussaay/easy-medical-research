// Journeys: a numbered list of steps that links the tools the app already
// has, in the order they are used. One shape serves the systematic review
// journey and the thesis journey, so both screens use one tracker.
// Ticks are the user's own: a step counts as done only when they tick it.

const tool = (to, en, ar) => ({ to, en, ar });

export const REVIEW_STEPS = [
  {
    id: 'question', en: 'Set the question and write the protocol', ar: 'حدّد السؤال واكتب البروتوكول',
    say: 'Write the question as PICO and draft the protocol: eligibility, databases, outcomes and how you will combine results.',
    sayAr: 'اكتب السؤال بصيغة PICO وجهّز مسودة البروتوكول: معايير الاشتمال، وقواعد البيانات، والنتائج، وطريقة دمج النتائج.',
    tools: [tool('/proposal', 'Proposal builder (review protocol)', 'بناء المقترح (بروتوكول المراجعة)')],
  },
  {
    id: 'prospero', en: 'Register on PROSPERO', ar: 'سجّل في PROSPERO',
    say: 'Register the protocol before you extract data. Use the list below to gather what the form asks for.',
    sayAr: 'سجّل البروتوكول قبل استخراج البيانات. استخدم القائمة أدناه لتجهيز ما يطلبه النموذج.',
    prospero: true,
    tools: [],
  },
  {
    id: 'search', en: 'Search the databases', ar: 'ابحث في قواعد البيانات',
    say: 'Run the same search in each database and keep the exact strings and dates for the methods section.',
    sayAr: 'نفّذ البحث نفسه في كل قاعدة بيانات واحتفظ بنصوص البحث وتواريخه لقسم المنهجية.',
    tools: [tool('/pipeline', 'Review pipeline', 'خط المراجعة'), tool('/literature', 'Literature search', 'البحث في الأدبيات')],
  },
  {
    id: 'screen', en: 'Remove duplicates and screen', ar: 'احذف المكرر وافرز الدراسات',
    say: 'Remove duplicates, screen titles and abstracts, then full texts. A second reviewer checks agreement.',
    sayAr: 'احذف المكرر، وافرز العناوين والملخصات ثم النصوص الكاملة. يتحقق مراجع ثانٍ من الاتفاق.',
    tools: [tool('/pipeline', 'Review pipeline', 'خط المراجعة'), tool('/screening', 'Screening', 'الفرز')],
  },
  {
    id: 'extract', en: 'Extract data and judge risk of bias', ar: 'استخرج البيانات وقيّم خطر التحيز',
    say: 'Extract the same fields from every study and judge each study\'s risk of bias.',
    sayAr: 'استخرج الحقول نفسها من كل دراسة وقيّم خطر التحيز لكل دراسة.',
    tools: [tool('/meta?tab=extract', 'Extraction', 'الاستخراج'), tool('/meta?tab=rob', 'Risk of bias', 'خطر التحيز')],
  },
  {
    id: 'pool', en: 'Combine the results and rate certainty', ar: 'ادمج النتائج وقيّم اليقين',
    say: 'Pool the results where the studies allow it, look at heterogeneity, and rate certainty per outcome with GRADE.',
    sayAr: 'ادمج النتائج حيث تسمح الدراسات، وانظر في عدم التجانس، وقيّم اليقين لكل نتيجة باستخدام GRADE.',
    tools: [tool('/meta', 'Meta-analysis', 'التحليل التجميعي'), tool('/meta?tab=advanced', 'GRADE and more', 'GRADE وغيرها')],
  },
  {
    id: 'write', en: 'Write it up with the PRISMA flow', ar: 'اكتب المراجعة مع مخطط PRISMA',
    say: 'Write the review following PRISMA 2020, with the flow diagram, and check every reference before anyone reads it.',
    sayAr: 'اكتب المراجعة وفق PRISMA 2020 مع مخطط التدفق، وافحص كل مرجع قبل أن يقرأها أحد.',
    tools: [tool('/meta?tab=prisma', 'PRISMA flow', 'مخطط PRISMA'), tool('/verify', 'Verify references', 'التحقق من المراجع'), tool('/submit-check', 'Before you submit', 'قبل الإرسال')],
  },
];

// Starting templates for the review journey. Each one is a subset of the steps.
export const REVIEW_TEMPLATES = [
  {
    id: 'systematic', en: 'Systematic review', ar: 'مراجعة منهجية',
    note: 'All seven steps, with PROSPERO registration.', noteAr: 'الخطوات السبع كلها، مع التسجيل في PROSPERO.',
    steps: REVIEW_STEPS.map((s) => s.id),
  },
  {
    id: 'literature', en: 'Literature review (narrative)', ar: 'مراجعة أدبيات (سردية)',
    note: 'For a thesis chapter: question, search, screen, then write by theme. No registration or pooling.',
    noteAr: 'لفصل في الرسالة: السؤال، ثم البحث، ثم الفرز، ثم الكتابة حسب المحاور. دون تسجيل أو دمج.',
    steps: ['question', 'search', 'screen', 'write'],
  },
  {
    id: 'sprint', en: 'One-day research sprint', ar: 'يوم بحث مكثّف',
    note: 'A focused day: question in the morning, search and screen by midday, an outline by the evening.',
    noteAr: 'يوم مركّز: السؤال صباحًا، والبحث والفرز حتى الظهر، ومخطط الكتابة مساءً.',
    steps: ['question', 'search', 'screen', 'write'],
    blocks: { question: ['Morning', 'الصباح'], search: ['Late morning', 'قبل الظهر'], screen: ['Afternoon', 'بعد الظهر'], write: ['Evening', 'المساء'] },
  },
];

// What the PROSPERO form asks for, so the user can gather it before opening the form.
// The current form on the PROSPERO site is the one to follow.
export const PROSPERO_ITEMS = [
  ['Review title', 'عنوان المراجعة'],
  ['Review question (PICO)', 'سؤال المراجعة (PICO)'],
  ['Anticipated start and completion dates', 'تاريخا البدء والانتهاء المتوقعان'],
  ['Stage of the review when you register', 'مرحلة المراجعة عند التسجيل'],
  ['Review team, affiliations and named contact', 'فريق المراجعة وجهاتهم وجهة الاتصال'],
  ['Funding and conflicts of interest', 'التمويل وتضارب المصالح'],
  ['Databases and search strategy', 'قواعد البيانات واستراتيجية البحث'],
  ['Condition or domain studied', 'الحالة أو المجال المدروس'],
  ['Participants or population', 'المشاركون أو الفئة'],
  ['Intervention or exposure, and comparator', 'التدخل أو التعرض، والمقارنة'],
  ['Types of study to include', 'أنواع الدراسات المشمولة'],
  ['Main and additional outcomes', 'النتائج الرئيسية والإضافية'],
  ['Data extraction plan', 'خطة استخراج البيانات'],
  ['Risk of bias assessment', 'تقييم خطر التحيز'],
  ['Strategy for data synthesis and subgroups', 'استراتيجية دمج البيانات والمجموعات الفرعية'],
];
export const PROSPERO_URL = 'https://www.crd.york.ac.uk/prospero/';

export const THESIS_STEPS = [
  {
    id: 'template', en: 'Pick the thesis structure', ar: 'اختر هيكل الرسالة',
    say: 'Pick the structure your university uses. Check its thesis guide: it is the rule, not this list.',
    sayAr: 'اختر الهيكل الذي تعتمده جامعتك. راجع دليل الرسائل في جامعتك: هو المرجع، لا هذه القائمة.',
    tools: [],
  },
  {
    id: 'front', en: 'Fill in the title page and abstract', ar: 'املأ صفحة العنوان والملخص',
    say: 'University, degree, title, your name and your supervisor, then the abstract once the results are in.',
    sayAr: 'الجامعة والدرجة والعنوان واسمك واسم المشرف، ثم الملخص بعد اكتمال النتائج.',
    tools: [tool('/thesis', 'Thesis formatter', 'تنسيق الرسالة')],
  },
  {
    id: 'sections', en: 'Write each chapter with its prompts', ar: 'اكتب كل فصل مع أسئلته الموجهة',
    say: 'Each chapter has questions to answer. Answering them is writing, not checking: the checks come later.',
    sayAr: 'لكل فصل أسئلة تجيب عنها. الإجابة عنها كتابة وليست فحصًا: الفحوص تأتي لاحقًا.',
    tools: [tool('/thesis', 'Thesis formatter', 'تنسيق الرسالة')],
  },
  {
    id: 'review', en: 'Write the literature review by theme', ar: 'اكتب مراجعة الأدبيات حسب المحاور',
    say: 'Group the studies by theme and lead to the gap your study fills, rather than one study after another.',
    sayAr: 'جمّع الدراسات حسب المحاور وانتهِ إلى الفجوة التي تسدها دراستك، بدل سرد دراسة بعد أخرى.',
    tools: [tool('/thesis#coach', 'Literature review coach', 'مدرّب مراجعة الأدبيات'), tool('/library', 'Synthesis matrix', 'مصفوفة التوليف')],
  },
  {
    id: 'supervisor', en: 'Go through your supervisor\'s comments', ar: 'تعامل مع ملاحظات المشرف',
    say: 'Send a review pack, then answer each comment in the round and send your responses back.',
    sayAr: 'أرسل حزمة المراجعة، ثم أجب عن كل ملاحظة في الجولة وأعد ردودك.',
    tools: [tool('/supervisor', 'Supervisor review', 'مراجعة المشرف'), tool('/supervisor?tab=feedback', 'Comment rounds', 'جولات الملاحظات')],
  },
  {
    id: 'refs', en: 'Check the references chapter by chapter', ar: 'افحص المراجع فصلًا فصلًا',
    say: 'See which references each chapter cites, which are never cited, and which citations have no reference.',
    sayAr: 'اعرف المراجع التي يستشهد بها كل فصل، والمراجع التي لم يُستشهد بها، والاستشهادات التي لا مرجع لها.',
    tools: [tool('/thesis#refs', 'Reference report per chapter', 'تقرير المراجع لكل فصل'), tool('/verify', 'Verify references', 'التحقق من المراجع')],
  },
  {
    id: 'submit', en: 'Run the checks before you submit', ar: 'أجرِ الفحوص قبل التسليم',
    say: 'One report from the checks the app can run, then download the formatted thesis.',
    sayAr: 'تقرير واحد من الفحوص التي يجريها التطبيق، ثم نزّل الرسالة منسقة.',
    tools: [tool('/submit-check', 'Before you submit', 'قبل الإرسال')],
  },
];

// Common thesis structures. Chapter titles only; the university's guide decides.
export const THESIS_TEMPLATES = [
  {
    id: 'six', en: 'Six chapters', ar: 'ستة فصول',
    chapters: ['Chapter 1: Introduction', 'Chapter 2: Literature Review', 'Chapter 3: Materials and Methods', 'Chapter 4: Results', 'Chapter 5: Discussion', 'Chapter 6: Conclusion and Recommendations'],
  },
  {
    id: 'five', en: 'Five chapters', ar: 'خمسة فصول',
    chapters: ['Chapter 1: Introduction and Literature Review', 'Chapter 2: Materials and Methods', 'Chapter 3: Results', 'Chapter 4: Discussion', 'Chapter 5: Conclusion and Recommendations'],
  },
  {
    id: 'papers', en: 'Thesis by published papers', ar: 'رسالة بالأوراق المنشورة',
    chapters: ['Chapter 1: General Introduction', 'Chapter 2: Paper 1', 'Chapter 3: Paper 2', 'Chapter 4: General Discussion', 'Chapter 5: Conclusion and Recommendations'],
  },
];

/** Steps of a template, in journey order. */
export function templateSteps(templateId, all = REVIEW_STEPS, templates = REVIEW_TEMPLATES) {
  const t = templates.find((x) => x.id === templateId) || templates[0];
  return all.filter((s) => t.steps.includes(s.id));
}

/** How far a journey has got, from the user's own ticks. The next step is the first one not ticked. */
export function journeyProgress(steps, done = {}) {
  const ticked = steps.filter((s) => done[s.id]).length;
  const next = steps.find((s) => !done[s.id]) || null;
  return { done: ticked, total: steps.length, next: next?.id || null, finished: ticked === steps.length && steps.length > 0 };
}

/** Chapters for a thesis template, keeping the text of chapters whose title is unchanged. */
export function applyThesisTemplate(templateId, current = []) {
  const t = THESIS_TEMPLATES.find((x) => x.id === templateId);
  if (!t) return current;
  const byTitle = new Map(current.map((c) => [c.title, c]));
  const kept = t.chapters.map((title, i) => byTitle.get(title) || { id: `chapter-${templateId}-${i + 1}`, title, body: '' });
  // Text the user wrote in chapters the template drops is never thrown away.
  const extra = current.filter((c) => !t.chapters.includes(c.title) && String(c.body || '').trim());
  return [...kept, ...extra];
}
