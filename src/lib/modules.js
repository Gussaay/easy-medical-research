// The seven research modules, in the order a study moves through them.
// Each module opens to its own page of components (the tools inside it).
// A tool may sit in more than one module when it serves both stages.
import {
  Activity, Award, BarChart3, BookCopy, BookOpen, BookOpenCheck, ClipboardList, Compass, FileSearch,
  FileText, FileUp, Filter, GraduationCap, Image, Layers, Library, Lightbulb, ListChecks,
  MessageCircleQuestion, Network, PenLine, Podcast, Quote, Ruler, ScanSearch, ScrollText, Send,
  ShieldCheck, Sigma, Sparkles, Stethoscope, Timer, Users, Wand2, EyeOff, Scale, Palette, Shapes, Workflow,
  Languages, UserCheck, BadgeCheck, Target, MessageSquareReply, MessageSquareText, Bell, Terminal,
} from 'lucide-react';
import { ENGLISH_ONLY } from './store.js';

export const MODULES = [
  {
    id: 'proposal', step: 1, icon: Lightbulb,
    title: 'Proposal', ar: 'المقترح البحثي',
    tag: 'Shape the question and plan the study', tagAr: 'صياغة السؤال وتخطيط الدراسة',
    components: [
      { to: '/wizard', icon: Sparkles, title: 'Start my research', ar: 'ابدأ بحثي', tag: 'A guided start, from idea to plan', tagAr: 'بداية موجهة من الفكرة إلى الخطة' },
      { to: '/proposal', icon: ScrollText, title: 'Proposal builder', ar: 'بناء المقترح', tag: 'Build it, strengthen it, size the sample', tagAr: 'كتابة المقترح وتقويته وحساب حجم العينة' },
      { to: '/specific-aims', icon: Target, title: 'Specific aims', ar: 'الأهداف المحددة', tag: 'A one-page aims page, with what is still missing', tagAr: 'صفحة الأهداف في صفحة واحدة، مع ما ينقصها' },
      { to: '/supervisor', icon: UserCheck, title: 'Supervisor review', ar: 'مراجعة المشرف', tag: 'Send your work, get comments and a sign-off', tagAr: 'أرسل عملك واستلم الملاحظات والاعتماد' },
      { to: '/council', icon: Users, title: 'Research council', ar: 'مجلس البحث', tag: 'A research team that reads and checks, or four minds on hypotheses', tagAr: 'فريق بحث يقرأ ويراجع، أو أربعة آراء في الفرضيات' },
      { to: '/hub', icon: Terminal, title: 'Commands & connections', ar: 'الأوامر والاتصالات', tag: 'Type /lit-search and go, saved recipes, what is connected', tagAr: 'اكتب أمرًا وانطلق، ووصفات محفوظة، وما هو متصل' },
    ],
  },
  {
    id: 'literature', step: 2, icon: BookOpen,
    title: 'Literature review', ar: 'مراجعة الأدبيات',
    tag: 'Find, screen and read the evidence', tagAr: 'البحث عن الأدلة وفرزها وقراءتها',
    components: [
      { to: '/pipeline', icon: Workflow, title: 'Literature pipeline', ar: 'مسار الأدبيات', tag: 'Gather from 4 databases and Arabic studies, screen, PRISMA, open PDFs, the review chapter', tagAr: 'اجمع من 4 قواعد ومن الدراسات العربية، وافرز، وPRISMA، والملفات المفتوحة، وفصل الدراسات السابقة' },
      { to: '/literature', icon: ScanSearch, title: 'Literature search', ar: 'البحث في الأدبيات', tag: 'PubMed and Semantic Scholar, never invented', tagAr: 'من PubMed وSemantic Scholar مباشرة' },
      { to: '/alerts', icon: Bell, title: 'Alerts', ar: 'التنبيهات', tag: 'New papers and trials on your topics, with a reading list', tagAr: 'أوراق وتجارب جديدة في مواضيعك، مع قائمة قراءة' },
      { to: '/library', icon: Library, title: 'Library & review', ar: 'المكتبة والمراجعة', tag: 'Saved papers, projects, evidence tables', tagAr: 'الأوراق المحفوظة والمشاريع وجداول الأدلة' },
      { to: '/screening', icon: Filter, title: 'Screening', ar: 'فرز الدراسات', tag: 'Screening that learns, with a second reviewer', tagAr: 'فرز يتعلم، مع مراجع ثانٍ' },
      { to: '/meta?tab=prisma', icon: ListChecks, title: 'PRISMA & extraction', ar: 'مخطط PRISMA والاستخلاص', tag: 'Flow diagram and data extraction', tagAr: 'مخطط التدفق واستخلاص البيانات' },
      { to: '/meta?tab=rob', icon: Scale, title: 'Risk of bias & GRADE', ar: 'خطر التحيز وGRADE', tag: 'Judge each study and the certainty', tagAr: 'تقييم كل دراسة ودرجة اليقين' },
      { to: '/read', icon: BookOpenCheck, title: 'Read papers with AI', ar: 'اقرأ الأوراق بالذكاء الاصطناعي', tag: 'Extraction table, summaries, answers with the page', tagAr: 'جدول استخلاص وملخصات وإجابات بالصفحة' },
      { to: '/pdf', icon: MessageCircleQuestion, title: 'Chat with PDF', ar: 'حاور ملف PDF', tag: 'Upload a paper and ask it', tagAr: 'ارفع ورقة واسألها' },
      { to: '/ask', icon: Scale, title: 'Ask the evidence', ar: 'اسأل الأدلة', tag: 'What the papers agree on, strongest first', tagAr: 'ما تتفق عليه الأوراق، الأقوى أولًا' },
      { to: '/ask?mode=clinical', icon: Stethoscope, title: 'Clinical answers', ar: 'إجابات سريرية', tag: 'Guidelines and reviews first, cited', tagAr: 'الأدلة الإرشادية والمراجعات أولًا، موثقة' },
      { to: '/evidence', icon: FileSearch, title: 'Claim → source', ar: 'الادعاء ومصدره', tag: 'The passage behind every claim', tagAr: 'النص الذي يسند كل ادعاء' },
      { to: '/podcast', icon: Podcast, title: 'Paper podcast', ar: 'بودكاست الأوراق', tag: 'Two hosts discuss your papers', tagAr: 'مذيعان يناقشان أوراقك' },
    ],
  },
  {
    id: 'data', step: 3, icon: ClipboardList,
    title: 'Data collection', ar: 'جمع البيانات',
    tag: 'Forms, entry and clean imports', tagAr: 'النماذج والإدخال واستيراد البيانات',
    components: [
      { to: '/data', icon: ClipboardList, title: 'Forms & data entry', ar: 'النماذج وإدخال البيانات', tag: 'Build a survey form, enter records', tagAr: 'صمم استبيانًا وأدخل السجلات' },
      { to: '/data', icon: FileUp, title: 'Import Excel, CSV or SPSS', ar: 'استيراد Excel أو SPSS', tag: 'Bring in a sheet you already have', tagAr: 'أدخل جدولًا لديك من قبل' },
      { to: '/child-health', icon: Ruler, title: 'Child measurements', ar: 'قياسات الطفل', tag: 'WHO z-scores as you measure', tagAr: 'مؤشرات WHO أثناء القياس' },
    ],
  },
  {
    id: 'analysis', step: 4, icon: BarChart3,
    title: 'Data analysis', ar: 'تحليل البيانات',
    tag: 'Clean, test and pool the results', tagAr: 'التنظيف والاختبار ودمج النتائج',
    components: [
      { to: '/analysis', icon: Sigma, title: 'Statistical analysis', ar: 'التحليل الإحصائي', tag: 'Plan, check quality, clean, test, tables', tagAr: 'الخطة والجودة والتنظيف والاختبارات والجداول' },
      { to: '/meta?tab=meta', icon: BarChart3, title: 'Meta-analysis', ar: 'التحليل التلوي', tag: 'Pool studies, forest and funnel plots', tagAr: 'دمج الدراسات ومخططات الغابة والقمع' },
      { to: '/meta?tab=advanced', icon: Network, title: 'DTA, TSA & network', ar: 'تحليلات متقدمة', tag: 'Diagnostic accuracy, sequential, network', tagAr: 'دقة التشخيص والتحليل المتتابع والشبكي' },
      { to: '/child-health', icon: Activity, title: 'MCH indicators', ar: 'مؤشرات صحة الأم والطفل', tag: 'Growth and maternal and child health rates', tagAr: 'النمو ومعدلات صحة الأم والطفل' },
    ],
  },
  {
    id: 'writing', step: 5, icon: PenLine,
    title: 'Writing', ar: 'الكتابة',
    tag: 'Draft, cite and check your manuscript', tagAr: 'الكتابة والاستشهاد ومراجعة المخطوطة',
    components: [
      { to: '/studio?tab=voice', icon: Wand2, title: 'Human voice', ar: 'الصياغة الطبيعية', tag: 'Natural academic English', tagAr: 'إنجليزية أكاديمية طبيعية' },
      { to: '/studio?tab=analysis', icon: Layers, title: 'Critical appraisal', ar: 'التقييم النقدي', tag: 'Appraise a paper, frame the PICO', tagAr: 'تقييم الورقة وصياغة PICO' },
      ...(ENGLISH_ONLY ? [] : [{ to: '/arabic-writing', icon: Languages, title: 'Arabic writing assistant', ar: 'مساعد الكتابة بالعربية', tag: 'Think in Arabic, write in academic English', tagAr: 'فكّر بالعربية واكتب بإنجليزية أكاديمية' }]),
      { to: '/citation', icon: Quote, title: 'Citation studio', ar: 'الاستشهاد والمراجع', tag: 'DOI or PMID to any style', tagAr: 'من DOI أو PMID إلى أي نمط' },
      { to: '/verify', icon: ShieldCheck, title: 'Verify references', ar: 'التحقق من المراجع', tag: 'Every reference checked against the index', tagAr: 'فحص كل مرجع في قواعد البيانات' },
      { to: '/studio?tab=originality', icon: EyeOff, title: 'Originality check', ar: 'فحص الأصالة', tag: 'Check yourself before you submit', tagAr: 'افحص نصك قبل الإرسال' },
      { to: '/figures?tab=diagrams', icon: Workflow, title: 'Study diagrams', ar: 'مخططات الدراسة', tag: 'CONSORT, STROBE, framework, DAG, timeline', tagAr: 'CONSORT وSTROBE والإطار المفاهيمي والمخطط السببي والجدول الزمني' },
      { to: '/figures?tab=icons', icon: Shapes, title: 'Medical icons', ar: 'الأيقونات الطبية', tag: 'Over 700 free icons for figures and posters', tagAr: 'أكثر من 700 أيقونة مجانية للأشكال والملصقات' },
      { to: '/case-report', icon: FileText, title: 'Case report', ar: 'تقرير حالة', tag: 'A guided CARE draft', tagAr: 'مسودة موجهة وفق CARE' },
      { to: '/thesis', icon: GraduationCap, title: 'Thesis formatter', ar: 'تنسيق الرسالة', tag: 'Chapters out as a Word document', tagAr: 'الفصول في ملف Word منسق' },
    ],
  },
  {
    id: 'publishing', step: 6, icon: Send,
    title: 'Publishing', ar: 'النشر',
    tag: 'Pick the journal and see it through', tagAr: 'اختيار المجلة ومتابعة النشر',
    components: [
      { to: '/publishing?tab=journals', icon: Compass, title: 'Journal finder', ar: 'اختيار المجلة', tag: 'Fit, fees, waivers and speed', tagAr: 'الملاءمة والرسوم والإعفاءات والسرعة' },
      { to: '/publishing?tab=manuscript', icon: BookOpenCheck, title: 'Manuscript ready', ar: 'تجهيز المخطوطة', tag: 'Check your manuscript is ready to submit', tagAr: 'تأكد أن مخطوطتك جاهزة للإرسال' },
      { to: '/figures?tab=abstract', icon: Palette, title: 'Graphical abstract', ar: 'الملخص المصور', tag: 'Your study as one journal-ready picture', tagAr: 'دراستك في صورة واحدة جاهزة للمجلة' },
      { to: '/trust', icon: BadgeCheck, title: 'Trust report', ar: 'تقرير الموثوقية', tag: 'What was checked, and the AI-use statement', tagAr: 'ما الذي فُحص وبيان استخدام الذكاء الاصطناعي' },
      { to: '/submit-check', icon: ListChecks, title: 'Before you submit', ar: 'قبل الإرسال', tag: 'References, citations and Scopus in one report', tagAr: 'المراجع والاستشهادات وScopus في تقرير واحد' },
      { to: '/comment-round', icon: MessageSquareText, title: 'Supervisor comments in Word', ar: 'ملاحظات المشرف في Word', tag: 'Every comment beside the words it points at, then the tracked file and the letter', tagAr: 'كل ملاحظة بجانب النص الذي تشير إليه، ثم الملف بالتعديلات وخطاب الرد' },
      { to: '/response-builder', icon: MessageSquareReply, title: 'Response to reviewers', ar: 'الرد على المراجعين', tag: 'Every comment answered, as one letter', tagAr: 'الرد على كل ملاحظة في رسالة واحدة' },
      { to: '/supervisor', icon: UserCheck, title: 'Supervisor sign-off', ar: 'اعتماد المشرف', tag: 'A final read before you submit', tagAr: 'قراءة أخيرة قبل الإرسال' },
      { to: '/publishing?tab=tracker', icon: Timer, title: 'Submission tracker', ar: 'متابعة الإرسال', tag: 'Where each paper stands', tagAr: 'أين وصلت كل ورقة' },
      { to: '/portfolio', icon: Award, title: 'ORCID & portfolio', ar: 'ملفك البحثي', tag: 'Your research CV from your record', tagAr: 'سيرتك البحثية من سجلك العام' },
    ],
  },
  {
    id: 'learning', step: 7, icon: GraduationCap,
    title: 'Learning & training', ar: 'التعلم والتدريب',
    tag: 'Courses, sprints and teaching cards', tagAr: 'دورات وتمارين وبطاقات تعليمية',
    components: [
      { to: '/learn?tab=path', icon: Compass, title: 'Learning path', ar: 'مسار التعلم', tag: 'What to learn, in what order', tagAr: 'ماذا تتعلم وبأي ترتيب' },
      { to: '/learn?tab=books', icon: BookCopy, title: 'Books & courses', ar: 'كتب ودورات', tag: 'Open books and free courses', tagAr: 'كتب مفتوحة ودورات مجانية' },
      { to: '/learn?tab=sprint', icon: Timer, title: 'Systematic review sprint', ar: 'تحدي المراجعة المنهجية', tag: 'Short daily tasks to a finished review', tagAr: 'مهام يومية قصيرة حتى تكتمل المراجعة' },
      { to: '/learn?tab=checklists', icon: ListChecks, title: 'Checklists & forms', ar: 'قوائم التحقق والنماذج', tag: 'Proposal, manuscript and review checklists, consent form', tagAr: 'قوائم المقترح والمخطوطة والمراجعة ونموذج الموافقة' },
      { to: '/gallery', icon: Image, title: 'Illustration gallery', ar: 'بطاقات تعليمية مصورة', tag: 'Research concepts as teaching cards', tagAr: 'مفاهيم البحث في بطاقات' },
      { to: '/limits', icon: EyeOff, title: 'What this cannot see', ar: 'حدود الأداة', tag: 'The limits of every result, in plain words', tagAr: 'حدود كل نتيجة بوضوح' },
    ],
  },
];

export const moduleById = (id) => MODULES.find((m) => m.id === id);

// Which module a tool page belongs to, for its back button. Prefers the module the
// person came from, then the first module that lists the path.
export function moduleForPath(pathname, search = '') {
  const full = pathname + search;
  const lists = (m) => m.components.some((c) => c.to === full || c.to.split('?')[0] === pathname);
  let last = '';
  try { last = sessionStorage.getItem('era:module') || ''; } catch { /* storage blocked */ }
  const fromLast = moduleById(last);
  if (fromLast && lists(fromLast)) return fromLast;
  return MODULES.find(lists);
}

// The tab a page should open on, from ?tab= in the address, when it is one the page has.
export function tabFromUrl(ids, fallback) {
  const query = window.location.hash.split('?')[1] || window.location.search.slice(1);
  const tab = new URLSearchParams(query).get('tab');
  return ids.includes(tab) ? tab : fallback;
}
