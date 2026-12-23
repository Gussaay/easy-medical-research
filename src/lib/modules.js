// Every function of the app, once, under the one place it belongs to (23 Dec 2026: "the app
// modules and functions are redundant, many function conflict and the flow is not clear").
// The places are the project's five stages and the four tabs, so there is one map, not two.
// A project's stage page offers its place's functions; the Tools tab finds any of them.
import {
  Activity, Award, BadgeCheck, BarChart3, Bell, BookCopy, BookMarked, BookOpen, BookOpenCheck, Calculator, ClipboardList,
  Compass, CreditCard, EyeOff, FileSearch, FileText, Filter, GraduationCap, Image, Languages, Layers, Lightbulb,
  ListChecks, MessageCircleQuestion, MessageSquareReply, MessageSquareText, MonitorPlay, Network, Palette, PenLine, Podcast,
  Quote, Scale, ScanSearch, ScrollText, Send, Settings, Shapes, ShieldCheck, Sigma, Stethoscope, Target, Terminal, Timer,
  UserCheck, Users, Wand2, Workflow,
} from 'lucide-react';
import { ENGLISH_ONLY } from './store.js';

const f = (to, icon, title, ar, tag, tagAr) => ({ to, icon, title, ar, tag, tagAr });

export const PLACES = [
  {
    id: 'question', stage: 'question', tone: 'proposal', icon: Lightbulb, title: 'Question', ar: 'السؤال',
    tools: [
      f('/council', Users, 'Research council', 'مجلس البحث', 'A research team that reads and checks, or four minds on hypotheses', 'فريق بحث يقرأ ويراجع، أو أربعة آراء في الفرضيات'),
    ],
  },
  {
    id: 'proposal', stage: 'proposal', tone: 'proposal', icon: ScrollText, title: 'Proposal', ar: 'المقترح',
    tools: [
      f('/proposal', ScrollText, 'Proposal builder', 'بناء المقترح', 'Build it, strengthen it, size the sample', 'كتابة المقترح وتقويته وحساب حجم العينة'),
      f('/specific-aims', Target, 'Specific aims', 'الأهداف المحددة', 'A one-page aims page, with what is still missing', 'صفحة الأهداف في صفحة واحدة، مع ما ينقصها'),
      f('/sample-size', Calculator, 'Sample size', 'حجم العينة', 'Eight designs, with the sentence for your methods', 'ثمانية تصاميم، مع الجملة الجاهزة للمنهجية'),
    ],
  },
  {
    id: 'data', stage: 'data', tone: 'data', icon: ClipboardList, title: 'Data and results', ar: 'البيانات والنتائج',
    tools: [
      f('/data', ClipboardList, 'Forms & data entry', 'النماذج وإدخال البيانات', 'Build a form, enter records, or import Excel, CSV or SPSS', 'صمم نموذجًا وأدخل السجلات أو استورد Excel أو CSV أو SPSS'),
      f('/analysis', Sigma, 'Statistical analysis', 'التحليل الإحصائي', 'Plan, check quality, clean, test, tables', 'الخطة والجودة والتنظيف والاختبارات والجداول'),
      f('/child-health', Activity, 'Child measurements', 'قياسات الطفل', 'WHO growth z-scores, and maternal and child health rates', 'مؤشرات النمو من WHO، ومعدلات صحة الأم والطفل'),
    ],
  },
  {
    id: 'studies', stage: 'data', tone: 'literature', icon: Workflow, title: 'Studies, for a review', ar: 'الدراسات، للمراجعات',
    tools: [
      f('/pipeline', Workflow, 'Literature pipeline', 'مسار الأدبيات', 'Gather from 4 databases and Arabic studies, screen, PRISMA, open PDFs, the review chapter', 'اجمع من 4 قواعد ومن الدراسات العربية، وافرز، وPRISMA، والملفات المفتوحة، وفصل الدراسات السابقة'),
      f('/screening', Filter, 'Screening', 'فرز الدراسات', 'Screening that learns, with a second reviewer', 'فرز يتعلم، مع مراجع ثانٍ'),
      f('/meta?tab=prisma', ListChecks, 'PRISMA & extraction', 'مخطط PRISMA والاستخلاص', 'Flow diagram and data extraction', 'مخطط التدفق واستخلاص البيانات'),
      f('/meta?tab=rob', Scale, 'Risk of bias & GRADE', 'خطر التحيز وGRADE', 'Judge each study and the certainty', 'تقييم كل دراسة ودرجة اليقين'),
      f('/meta?tab=meta', BarChart3, 'Meta-analysis', 'التحليل التلوي', 'Pool studies, forest and funnel plots', 'دمج الدراسات ومخططات الغابة والقمع'),
      f('/meta?tab=advanced', Network, 'DTA, TSA & network', 'تحليلات متقدمة', 'Diagnostic accuracy, sequential, network', 'دقة التشخيص والتحليل المتتابع والشبكي'),
    ],
  },
  {
    id: 'write', stage: 'write', tone: 'writing', icon: PenLine, title: 'Write', ar: 'الكتابة',
    tools: [
      f('/thesis', GraduationCap, 'My document', 'مستندي', 'Your thesis or paper, every chapter on one page, in a university or journal format', 'رسالتك أو ورقتك، كل الفصول في صفحة واحدة، بتنسيق الجامعة أو المجلة'),
      f('/case-report', FileText, 'Case report', 'تقرير حالة', 'A guided CARE draft', 'مسودة موجهة وفق CARE'),
      f('/studio?tab=voice', Wand2, 'Human voice', 'الصياغة الطبيعية', 'Improve a paragraph in natural academic English', 'حسّن فقرة بإنجليزية أكاديمية طبيعية'),
      f('/verify', ShieldCheck, 'Verify references', 'التحقق من المراجع', 'Every reference in a list checked against the index', 'فحص كل مرجع في القائمة في قواعد البيانات'),
      f('/citation', Quote, 'Citation studio', 'الاستشهاد والمراجع', 'Cite a DOI or PMID in any style', 'استشهد من DOI أو PMID بأي نمط'),
      f('/evidence', FileSearch, 'Claim → source', 'الادعاء ومصدره', 'The passage behind every claim', 'النص الذي يسند كل ادعاء'),
      f('/studio?tab=analysis', Layers, 'Critical appraisal', 'التقييم النقدي', 'Appraise a paper, frame the PICO', 'تقييم الورقة وصياغة PICO'),
      f('/studio?tab=originality', EyeOff, 'Originality check', 'فحص الأصالة', 'Check pasted text before you submit it', 'افحص نصًا قبل إرساله'),
      f('/figures?tab=diagrams', Workflow, 'Study diagrams', 'مخططات الدراسة', 'CONSORT, STROBE, framework, DAG, timeline', 'CONSORT وSTROBE والإطار المفاهيمي والمخطط السببي والجدول الزمني'),
      f('/figures?tab=icons', Shapes, 'Medical icons', 'الأيقونات الطبية', 'Over 700 free icons for figures and posters', 'أكثر من 700 أيقونة مجانية للأشكال والملصقات'),
      ...(ENGLISH_ONLY ? [] : [f('/arabic-writing', Languages, 'Arabic writing assistant', 'مساعد الكتابة بالعربية', 'Think in Arabic, write in academic English', 'فكّر بالعربية واكتب بإنجليزية أكاديمية')]),
    ],
  },
  {
    id: 'publish', stage: 'publish', tone: 'publishing', icon: Send, title: 'Publish', ar: 'النشر',
    tools: [
      f('/publishing?tab=journals', Compass, 'Journal finder', 'اختيار المجلة', 'Fit, fees, waivers and speed', 'الملاءمة والرسوم والإعفاءات والسرعة'),
      f('/journal-fit', Target, 'Where to publish', 'أين تنشر', 'Your paper against each journal’s own rules', 'ورقتك مقابل قواعد كل مجلة'),
      f('/publishing?tab=manuscript', BookOpenCheck, 'Manuscript ready', 'تجهيز المخطوطة', 'Check your manuscript is ready to submit', 'تأكد أن مخطوطتك جاهزة للإرسال'),
      f('/submit-check', ListChecks, 'Before you submit', 'قبل الإرسال', 'References, citations and Scopus in one report', 'المراجع والاستشهادات وScopus في تقرير واحد'),
      f('/trust', BadgeCheck, 'Trust report', 'تقرير الموثوقية', 'What was checked, and the AI-use statement', 'ما الذي فُحص وبيان استخدام الذكاء الاصطناعي'),
      f('/figures?tab=abstract', Palette, 'Graphical abstract', 'الملخص المصور', 'Your study as one journal-ready picture', 'دراستك في صورة واحدة جاهزة للمجلة'),
      f('/publishing?tab=tracker', Timer, 'Submission tracker', 'متابعة الإرسال', 'Where each paper stands', 'أين وصلت كل ورقة'),
      f('/portfolio', Award, 'ORCID & portfolio', 'ملفك البحثي', 'Your research CV from your record', 'سيرتك البحثية من سجلك العام'),
    ],
  },
  {
    id: 'comments', stages: ['proposal', 'write', 'publish'], tone: 'proposal', icon: MessageSquareText, title: 'Comments', ar: 'الملاحظات',
    tools: [
      f('/supervisor', UserCheck, 'Supervisor review', 'مراجعة المشرف', 'Send your work, get comments and a sign-off', 'أرسل عملك واستلم الملاحظات والاعتماد'),
      f('/comment-round', MessageSquareText, 'Supervisor comments in Word', 'ملاحظات المشرف في Word', 'Every comment beside the words it points at, then the tracked file and the letter', 'كل ملاحظة بجانب النص الذي تشير إليه، ثم الملف بالتعديلات وخطاب الرد'),
      f('/response-builder', MessageSquareReply, 'Response to reviewers', 'الرد على المراجعين', 'Every comment answered, as one letter', 'الرد على كل ملاحظة في رسالة واحدة'),
    ],
  },
  {
    id: 'find', tab: '/literature', tone: 'literature', icon: ScanSearch, title: 'Find', ar: 'بحث',
    tools: [
      f('/literature', ScanSearch, 'Literature search', 'البحث في الأدبيات', 'PubMed and Semantic Scholar, never invented', 'من PubMed وSemantic Scholar مباشرة'),
      f('/ask', Scale, 'Ask the evidence', 'اسأل الأدلة', 'What the papers agree on, strongest first', 'ما تتفق عليه الأوراق، الأقوى أولًا'),
      f('/ask?mode=clinical', Stethoscope, 'Clinical answers', 'إجابات سريرية', 'Guidelines and reviews first, cited', 'الأدلة الإرشادية والمراجعات أولًا، موثقة'),
      f('/ask?mode=library', BookOpen, 'Child health library', 'مكتبة صحة الطفل', 'Answers from checked open papers only', 'إجابات من أوراق مفتوحة متحقق منها فقط'),
      f('/snowball', Network, 'Citation snowballing', 'تتبع الاستشهادات', 'Papers a study cites, and papers that cite it', 'ما استشهدت به الدراسة ومن استشهد بها'),
      f('/alerts', Bell, 'Alerts', 'التنبيهات', 'New papers and trials on your topics, with a reading list', 'أوراق وتجارب جديدة في مواضيعك، مع قائمة قراءة'),
    ],
  },
  {
    id: 'library', tab: '/library', tone: 'literature', icon: BookMarked, title: 'Library', ar: 'المكتبة',
    tools: [
      f('/library', BookMarked, 'Library & review', 'المكتبة والمراجعة', 'Saved papers, evidence tables', 'الأوراق المحفوظة وجداول الأدلة'),
      f('/read', BookOpenCheck, 'Read papers with AI', 'اقرأ الأوراق بالذكاء الاصطناعي', 'Extraction table, summaries, answers with the page', 'جدول استخلاص وملخصات وإجابات بالصفحة'),
      f('/pdf', MessageCircleQuestion, 'Chat with PDF', 'حاور ملف PDF', 'Upload a paper and ask it', 'ارفع ورقة واسألها'),
      f('/podcast', Podcast, 'Paper podcast', 'بودكاست الأوراق', 'Two hosts discuss your papers', 'مذيعان يناقشان أوراقك'),
    ],
  },
  {
    id: 'learn', tone: 'learning', icon: GraduationCap, title: 'Learning', ar: 'التعلم',
    tools: [
      f('/learn?tab=path', Compass, 'Learning path', 'مسار التعلم', 'What to learn, in what order', 'ماذا تتعلم وبأي ترتيب'),
      f('/learn?tab=videos', MonitorPlay, 'Video lessons', 'دروس مصورة', 'Short lessons for each step of a review', 'دروس قصيرة لكل خطوة في المراجعة'),
      f('/learn?tab=books', BookCopy, 'Books & courses', 'كتب ودورات', 'Open books and free courses', 'كتب مفتوحة ودورات مجانية'),
      f('/learn?tab=sprint', Timer, 'Systematic review sprint', 'تحدي المراجعة المنهجية', 'Short daily tasks to a finished review', 'مهام يومية قصيرة حتى تكتمل المراجعة'),
      f('/learn?tab=checklists', ListChecks, 'Checklists & forms', 'قوائم التحقق والنماذج', 'Proposal, manuscript and review checklists, consent form', 'قوائم المقترح والمخطوطة والمراجعة ونموذج الموافقة'),
      f('/gallery', Image, 'Illustration gallery', 'بطاقات تعليمية مصورة', 'Research concepts as teaching cards', 'مفاهيم البحث في بطاقات'),
    ],
  },
  {
    id: 'settings', tone: 'learning', icon: Settings, title: 'Settings', ar: 'الإعدادات',
    tools: [
      f('/settings', Settings, 'Settings', 'الإعدادات', 'Your account, AI keys, language and where files live', 'حسابك ومفاتيح الذكاء الاصطناعي ومكان ملفاتك'),
      f('/plans', CreditCard, 'Plans', 'الخطط', 'What each plan includes', 'ما تتضمنه كل خطة'),
      f('/hub', Terminal, 'Commands & connections', 'الأوامر والاتصالات', 'Type /lit-search and go, saved recipes, what is connected', 'اكتب أمرًا وانطلق، ووصفات محفوظة، وما هو متصل'),
      f('/mcp-connect', Network, 'Connect an AI program', 'اربط برنامج ذكاء اصطناعي', 'Use your library from Claude or another program', 'استخدم مكتبتك من Claude أو برنامج آخر'),
      f('/limits', EyeOff, 'What this cannot see', 'حدود الأداة', 'The limits of every result, in plain words', 'حدود كل نتيجة بوضوح'),
    ],
  },
];

export const placeById = (id) => PLACES.find((p) => p.id === id);

/** The quick jobs that need no project, for the top of the Tools tab, in the order people ask for them. */
export const QUICK_JOBS = [
  ['/verify', 'Check a list of references', 'افحص قائمة مراجع'],
  ['/citation', 'Cite a DOI or PMID', 'استشهد من DOI أو PMID'],
  ['/sample-size', 'Work out a sample size', 'احسب حجم العينة'],
  ['/studio?tab=originality', 'Check pasted text is original', 'افحص أصالة نص'],
  ['/studio?tab=voice', 'Improve a paragraph', 'حسّن فقرة'],
  ['/child-health', 'Child growth z-scores', 'مؤشرات نمو الطفل'],
  ['/figures?tab=icons', 'Medical icons for a figure', 'أيقونات طبية لشكل'],
  ['/learn?tab=path', 'Learn a research skill', 'تعلّم مهارة بحثية'],
].map(([to, job, jobAr]) => ({ ...PLACES.flatMap((p) => p.tools).find((t) => t.to === to), job, jobAr }));

/** What a stage page offers under "More tools": its own place, then the places that serve it too. */
export const placesForStage = (stage) => PLACES.filter((p) => p.stage === stage || p.stages?.includes(stage));

/** The one place a page belongs to, for its back button and the line above its title. */
export function placeForPath(pathname, search = '') {
  const full = pathname + search;
  return PLACES.find((p) => p.tools.some((t) => t.to === full))
    || PLACES.find((p) => p.tools.some((t) => t.to.split('?')[0] === pathname));
}

/** Functions whose name, job or place holds the words typed. */
export function findTools(query, arabic = false) {
  const words = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return PLACES.flatMap((place) => place.tools.map((t) => {
    const quick = QUICK_JOBS.find((q) => q.to === t.to);
    const name = `${t.title} ${t.ar}`.toLowerCase();
    const all = `${name} ${t.tag} ${t.tagAr} ${quick ? `${quick.job} ${quick.jobAr}` : ''} ${place.title} ${place.ar}`.toLowerCase();
    return words.every((w) => all.includes(w)) ? { ...t, place, first: words.every((w) => name.includes(w)) } : null;
  })).filter(Boolean).sort((a, b) => b.first - a.first || (arabic ? a.ar.localeCompare(b.ar) : a.title.localeCompare(b.title)));
}

// The addresses of the module pages that this map replaced (23 Dec 2026). Each opens the place
// that holds its functions now, so a saved link or bookmark never lands on an empty page.
const OLD_MODULES = {
  proposal: '/tools?show=proposal', literature: '/literature', data: '/tools?show=data', analysis: '/tools?show=data',
  writing: '/tools?show=write', publishing: '/publishing?tab=journals', learning: '/learn?tab=path',
};
export const oldModuleTo = (id) => OLD_MODULES[id] || '/tools';

// The tab a page should open on, from ?tab= in the address, when it is one the page has.
export function tabFromUrl(ids, fallback) {
  const query = window.location.hash.split('?')[1] || window.location.search.slice(1);
  const tab = new URLSearchParams(query).get('tab');
  return ids.includes(tab) ? tab : fallback;
}
