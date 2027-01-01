// Every function of the app, once, under the one place it belongs to (23 Dec 2026: "the app
// modules and functions are redundant, many function conflict and the flow is not clear").
// The places are the project's six stages and the four tabs, so there is one map, not two.
// A project's stage page offers its place's functions; the Tools tab finds any of them.
import {
  Activity, Award, BarChart3, Bell, BookCopy, BookMarked, BookOpenCheck, Calculator, ClipboardList, ClipboardPen, Compass,
  CreditCard, EyeOff, FileSearch, FileText, GraduationCap, Image, Languages, Lightbulb, ListChecks, MessageSquareText,
  MonitorPlay, Network, Palette, PenLine, Podcast, Quote, Scale, ScanSearch, ScrollText, Send, Settings, Shapes,
  ShieldCheck, Sigma, Target, Terminal, Timer, Users, Wand2, Workflow,
} from 'lucide-react';
import { STAGES } from './pathways.js';
import { ENGLISH_ONLY } from './store.js';

const f = (to, icon, title, ar, tag, tagAr) => ({ to, icon, title, ar, tag, tagAr });

export const PLACES = [
  {
    id: 'question', stage: 'question', tone: 'proposal', icon: Lightbulb, title: 'Research question', ar: 'سؤال البحث',
    tools: [
      f('/council', Users, 'Research council', 'مجلس البحث', 'A research team that reads and checks, or four minds on hypotheses', 'فريق بحث يقرأ ويراجع، أو أربعة آراء في الفرضيات'),
    ],
  },
  {
    id: 'proposal', stage: 'proposal', tone: 'proposal', icon: ScrollText, title: 'Protocol', ar: 'بروتوكول البحث',
    tools: [
      f('/proposal', ScrollText, 'Proposal builder', 'بناء المقترح', 'Build it, strengthen it, size the sample', 'كتابة المقترح وتقويته وحساب حجم العينة'),
      f('/specific-aims', Target, 'Specific aims', 'الأهداف المحددة', 'A one-page aims page, with what is still missing', 'صفحة الأهداف في صفحة واحدة، مع ما ينقصها'),
      f('/sample-size', Calculator, 'Sample size', 'حجم العينة', 'Ten designs, with the sentence for your methods', 'عشرة تصاميم، مع الجملة الجاهزة للمنهجية'),
    ],
  },
  {
    id: 'data', stage: 'data', tone: 'data', icon: ClipboardList, title: 'Data & analysis', ar: 'البيانات والتحليل',
    tools: [
      f('/questionnaire', ClipboardPen, 'Questionnaire', 'الاستبيان', 'Questions made from what you measure, for paper, Kobo or this app', 'أسئلة مما تقيسه دراستك، للورق أو Kobo أو هذا التطبيق'),
      f('/data', ClipboardList, 'Forms & data entry', 'النماذج وإدخال البيانات', 'Build a form, enter records, or import Excel, CSV or SPSS', 'صمم نموذجًا وأدخل السجلات أو استورد Excel أو CSV أو SPSS'),
      f('/analysis', Sigma, 'Statistical analysis', 'التحليل الإحصائي', 'Plan, check quality, clean, test, tables', 'الخطة والجودة والتنظيف والاختبارات والجداول'),
      f('/child-health', Activity, 'Child measurements', 'قياسات الطفل', 'WHO growth z-scores, and maternal and child health rates', 'مؤشرات النمو من WHO، ومعدلات صحة الأم والطفل'),
    ],
  },
  {
    id: 'studies', stage: 'data', tone: 'literature', icon: Workflow, title: 'Studies, for a review', ar: 'الدراسات، للمراجعات',
    tools: [
      f('/studies', Workflow, 'Studies', 'الدراسات', 'A systematic review on one page: gather, screening, PRISMA flow, extraction, risk of bias', 'مراجعة منهجية في صفحة واحدة: الجمع والفرز ومخطط PRISMA والاستخراج وخطر التحيز'),
      f('/studies?at=combine&show=meta', BarChart3, 'Meta-analysis', 'التحليل التلوي', 'Pool study results: forest and funnel plots, GRADE, diagnostic accuracy, network', 'دمج نتائج الدراسات: مخططات الغابة والقمع وGRADE ودقة التشخيص والتحليل الشبكي'),
    ],
  },
  {
    id: 'write', stage: 'write', tone: 'writing', icon: PenLine, title: 'Manuscript', ar: 'المخطوطة',
    tools: [
      f('/thesis', GraduationCap, 'My document', 'مستندي', 'Your thesis or paper, every chapter on one page, in a university or journal format', 'رسالتك أو ورقتك، كل الفصول في صفحة واحدة، بتنسيق الجامعة أو المجلة'),
      f('/check', ListChecks, 'Check my document', 'افحص مستندي', 'References, writing, results and methods, one list and one count', 'المراجع والكتابة والنتائج والمنهجية، قائمة واحدة وعدد واحد'),
      f('/case-report', FileText, 'Case report', 'تقرير حالة', 'A guided CARE draft', 'مسودة موجهة وفق CARE'),
      f('/studio?tab=voice', Wand2, 'Human voice', 'الصياغة الطبيعية', 'Improve a paragraph in natural academic English', 'حسّن فقرة بإنجليزية أكاديمية طبيعية'),
      f('/verify', ShieldCheck, 'Verify references', 'التحقق من المراجع', 'Every reference in a list checked against the index', 'فحص كل مرجع في القائمة في قواعد البيانات'),
      f('/citation', Quote, 'Citation studio', 'الاستشهاد والمراجع', 'Cite a DOI or PMID in any style', 'استشهد من DOI أو PMID بأي نمط'),
      f('/evidence', FileSearch, 'Claim → source', 'الادعاء ومصدره', 'The passage behind every claim', 'النص الذي يسند كل ادعاء'),
      f('/studio?tab=originality', EyeOff, 'Originality check', 'فحص الأصالة', 'Check pasted text before you submit it', 'افحص نصًا قبل إرساله'),
      f('/figures?tab=diagrams', Workflow, 'Study diagrams', 'مخططات الدراسة', 'CONSORT, STROBE, framework, DAG, timeline', 'CONSORT وSTROBE والإطار المفاهيمي والمخطط السببي والجدول الزمني'),
      f('/figures?tab=icons', Shapes, 'Medical icons', 'الأيقونات الطبية', 'Over 700 free icons for figures and posters', 'أكثر من 700 أيقونة مجانية للأشكال والملصقات'),
      ...(ENGLISH_ONLY ? [] : [f('/arabic-writing', Languages, 'Arabic writing assistant', 'مساعد الكتابة بالعربية', 'Think in Arabic, write in academic English', 'فكّر بالعربية واكتب بإنجليزية أكاديمية')]),
    ],
  },
  {
    id: 'publish', stage: 'publish', tone: 'publishing', icon: Send, title: 'Publication', ar: 'النشر',
    tools: [
      f('/publishing?tab=journals', Compass, 'Journal finder', 'اختيار المجلة', 'Where to publish: your paper against each journal’s own rules, fees, waivers and speed', 'أين تنشر: ورقتك مقابل قواعد كل مجلة ورسومها وإعفاءاتها وسرعتها'),
      f('/publishing?tab=manuscript', FileText, 'Submission pack', 'حزمة الإرسال', 'Cover letter, highlights, blind copy and author guidelines', 'خطاب التقديم والنقاط البارزة والنسخة المجهّلة وقواعد المجلة'),
      f('/figures?tab=abstract', Palette, 'Graphical abstract', 'الملخص المصور', 'Your study as one journal-ready picture', 'دراستك في صورة واحدة جاهزة للمجلة'),
      f('/publishing?tab=tracker', Timer, 'Submission tracker', 'متابعة الإرسال', 'Where each paper stands', 'أين وصلت كل ورقة'),
      f('/portfolio', Award, 'ORCID & portfolio', 'ملفك البحثي', 'Your research CV from your record', 'سيرتك البحثية من سجلك العام'),
    ],
  },
  {
    id: 'comments', stages: ['proposal', 'write', 'publish'], tone: 'proposal', icon: MessageSquareText, title: 'Comments', ar: 'الملاحظات',
    tools: [
      f('/comments', MessageSquareText, 'Comments', 'الملاحظات', 'Supervisor review and sign-off, supervisor comments in Word, response to reviewers', 'مراجعة المشرف واعتماده، وملاحظات المشرف في Word، والرد على المراجعين'),
    ],
  },
  {
    id: 'find', stage: 'literature', tab: '/literature', tone: 'literature', icon: ScanSearch, title: 'Find', ar: 'بحث',
    tools: [
      f('/literature', ScanSearch, 'Find papers', 'ابحث عن أوراق', 'Literature search in PubMed and Semantic Scholar, never invented', 'البحث في الأدبيات من PubMed وSemantic Scholar مباشرة'),
      f('/ask', Scale, 'Find an answer', 'ابحث عن إجابة', 'Ask the evidence: a research or clinical question, or only the child health library', 'اسأل الأدلة: سؤال بحثي أو سريري، أو من مكتبة صحة الطفل فقط'),
      f('/snowball', Network, 'Citation snowballing', 'تتبع الاستشهادات', 'Papers a study cites, and papers that cite it', 'ما استشهدت به الدراسة ومن استشهد بها'),
      f('/alerts', Bell, 'Alerts', 'التنبيهات', 'New papers and trials on your topics, with a reading list', 'أوراق وتجارب جديدة في مواضيعك، مع قائمة قراءة'),
    ],
  },
  {
    id: 'library', stage: 'literature', tab: '/library', tone: 'literature', icon: BookMarked, title: 'Library', ar: 'المكتبة',
    tools: [
      f('/library', BookMarked, 'My library', 'مكتبتي', 'Saved papers, evidence tables, a review from them', 'الأوراق المحفوظة وجداول الأدلة ومراجعة منها'),
      f('/read', BookOpenCheck, 'Read and ask papers', 'اقرأ الأوراق واسألها', 'Chat with a PDF, extraction table, summaries, critical appraisal, each answer with its page', 'حاور ملف PDF، وجدول استخلاص، وملخصات، وتقييم نقدي، وكل إجابة بصفحتها'),
      f('/podcast', Podcast, 'Paper podcast', 'بودكاست الأوراق', 'Two hosts discuss your papers', 'مذيعان يناقشان أوراقك'),
    ],
  },
  {
    // Its functions are laid out on the education gate, so they lead back there.
    id: 'learn', home: '/education', tone: 'learning', icon: GraduationCap, title: 'Learning', ar: 'التعلم',
    tools: [
      f('/companion', BookOpenCheck, 'Book companion', 'مرفقات الكتاب', 'Free public chapter resources, worksheets, calculators and synthetic data', 'موارد الفصول المجانية وأوراق العمل والحاسبات وبيانات تدريبية'),
      f('/learn?tab=path', Compass, 'Easy Paediatric Research Guide', 'مسار التعلم', '11 chapters and the guided synthetic neonatal project', 'ماذا تتعلم وبأي ترتيب'),
      f('/learn?tab=videos', MonitorPlay, 'Supplementary video outlines', 'دروس مصورة', 'Systematic-review lesson outlines; videos as completed', 'دروس قصيرة لكل خطوة في المراجعة'),
      f('/learn?tab=books', BookCopy, 'Supplementary books & courses', 'كتب ودورات', 'Open books and free courses', 'كتب مفتوحة ودورات مجانية'),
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
  ['/questionnaire', 'Make a questionnaire', 'أنشئ استبيانًا'],
  ['/studio?tab=originality', 'Check pasted text is original', 'افحص أصالة نص'],
  ['/studio?tab=voice', 'Improve a paragraph', 'حسّن فقرة'],
  ['/child-health', 'Child growth z-scores', 'مؤشرات نمو الطفل'],
  ['/figures?tab=icons', 'Medical icons for a figure', 'أيقونات طبية لشكل'],
].map(([to, job, jobAr]) => ({ ...PLACES.flatMap((p) => p.tools).find((t) => t.to === to), job, jobAr }));

/** What a stage page offers under "More tools": its own place, then the places that serve it too. */
export const placesForStage = (stage, study = '') => {
  const list = PLACES.filter((p) => p.stage === stage || p.stages?.includes(stage));
  // A review extracts studies, not patient records. A cohort uses its own
  // data workspace; the other tools remain available in the global directory.
  if (stage === 'data' && study === 'review') return list.filter(p => p.id === 'studies');
  if (stage === 'data' && study === 'data') return list.filter(p => p.id !== 'studies');
  return list;
};

/** Directory groups: the same research stages, then learning and settings. Shared
 * comments remain accessible from the relevant project stages but are listed once here. */
export const toolGroups = () => [
  ...STAGES.map(stage => {
    const places = PLACES.filter(p => p.stage === stage.id || (stage.id === 'publish' && p.id === 'comments'));
    return { ...stage, title: stage.en, icon: places[0]?.icon, tone: places[0]?.tone, places, tools: places.flatMap(p => p.tools) };
  }),
  ...PLACES.filter(p => ['learn','settings'].includes(p.id)),
];
export function directoryGroup(id) {
  return toolGroups().find(group => group.id === id || group.places?.some(place => place.id === id));
}

/** The one place a page belongs to, for its back button and the line above its title. */
const MOVED = { '/pipeline': '/studies', '/screening': '/studies', '/meta': '/studies', '/supervisor': '/comments', '/comment-round': '/comments', '/response-builder': '/comments', '/journal-fit': '/publishing', '/pdf': '/read' };
export function placeForPath(from, search = '') {
  const pathname = MOVED[from] || from;
  const params = new URLSearchParams(search);
  params.delete('project'); params.delete('text'); params.delete('fromStage');
  const query = params.toString();
  const full = pathname + (query ? '?' + query : '');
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
