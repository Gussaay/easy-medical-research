// Research services: what a person can ask the team to do (Dr Qusay, 27 Dec 2026: "The research services
// include request to write proposal, collect and analyse data, revise thesis, publish thesis").
// One list of services and their questions; the request page, the person's own list and Admin > Requests read it.
import { BarChart3, FilePenLine, ScrollText, Send } from 'lucide-react';

const text = (id, en, ar, more = {}) => ({ id, kind: 'text', en, ar, ...more });
const area = (id, en, ar, more = {}) => ({ id, kind: 'area', en, ar, ...more });
const one = (id, en, ar, options, more = {}) => ({ id, kind: 'one', en, ar, options, ...more });
const many = (id, en, ar, options, more = {}) => ({ id, kind: 'many', en, ar, options, ...more });

const DEGREES = [
  ['masters', 'Master’s', 'ماجستير'], ['doctorate', 'MD or PhD', 'دكتوراه'], ['board', 'Fellowship or board', 'زمالة أو بورد'],
  ['bachelor', 'Bachelor’s', 'بكالوريوس'], ['other', 'Not for a degree', 'ليس لدرجة علمية'],
];

export const SERVICES = [
  {
    id: 'proposal', icon: ScrollText, en: 'Write a proposal', ar: 'كتابة مقترح بحثي',
    say: 'From your idea to a full proposal for your university or ethics committee.',
    sayAr: 'من فكرتك إلى مقترح كامل لجامعتك أو للجنة الأخلاقيات.',
    ask: [
      area('topic', 'What do you want to study?', 'ماذا تريد أن تدرس؟', { need: true, hint: 'For example: anaemia in children under five in Khartoum', hintAr: 'مثال: فقر الدم لدى الأطفال دون الخامسة في الخرطوم' }),
      one('degree', 'What is it for?', 'لأي غرض؟', DEGREES),
      one('have', 'What do you have so far?', 'ماذا لديك حتى الآن؟', [['idea', 'Only an idea', 'فكرة فقط'], ['title', 'An approved title', 'عنوان معتمد'], ['draft', 'A draft', 'مسودة']]),
    ],
  },
  {
    id: 'data', icon: BarChart3, en: 'Collect and analyse data', ar: 'جمع البيانات وتحليلها',
    say: 'Questionnaire, data collection, statistics, and results ready for your chapter.',
    sayAr: 'الاستبيان وجمع البيانات والإحصاء، ونتائج جاهزة لفصلك.',
    ask: [
      area('topic', 'What is your study about?', 'ما موضوع دراستك؟', { need: true, hint: 'The title, or your main objective', hintAr: 'العنوان أو هدفك الرئيسي' }),
      one('work', 'What do you need?', 'ماذا تحتاج؟', [['both', 'Collection and analysis', 'الجمع والتحليل'], ['collect', 'Collection only', 'الجمع فقط'], ['analyse', 'Analysis only', 'التحليل فقط']], { need: true }),
      text('size', 'How many participants or records?', 'كم عدد المشاركين أو السجلات؟', { hint: 'For example: 300, or not known yet', hintAr: 'مثال: ٣٠٠، أو غير معروف بعد' }),
      text('place', 'Where will the data come from?', 'من أين ستأتي البيانات؟', { hint: 'Hospital, city or country', hintAr: 'المستشفى أو المدينة أو البلد', when: (a) => a.work !== 'analyse' }),
    ],
  },
  {
    id: 'revise', icon: FilePenLine, en: 'Revise a thesis', ar: 'مراجعة رسالة',
    say: 'Language, methods, statistics, references and layout, or your supervisor’s comments.',
    sayAr: 'اللغة والمنهجية والإحصاء والمراجع والتنسيق، أو ملاحظات مشرفك.',
    ask: [
      area('topic', 'What is the title of your thesis?', 'ما عنوان رسالتك؟', { need: true }),
      many('parts', 'What should we revise?', 'ماذا نراجع؟', [
        ['language', 'Language', 'اللغة'], ['methods', 'Methods', 'المنهجية'], ['statistics', 'Statistics', 'الإحصاء'], ['references', 'References', 'المراجع'],
        ['layout', 'Layout', 'التنسيق'], ['comments', 'Supervisor’s comments', 'ملاحظات المشرف'], ['all', 'All of it', 'كل ما سبق'],
      ], { need: true }),
      one('degree', 'Which degree?', 'لأي درجة؟', DEGREES.slice(0, 4)),
      text('size', 'About how many pages?', 'كم صفحة تقريبًا؟'),
    ],
  },
  {
    id: 'publish', icon: Send, en: 'Publish a thesis', ar: 'نشر رسالة',
    say: 'Turn your thesis into a journal paper, choose the journal and submit it.',
    sayAr: 'تحويل رسالتك إلى ورقة علمية واختيار المجلة وإرسالها.',
    ask: [
      area('topic', 'What is the title of your thesis?', 'ما عنوان رسالتك؟', { need: true }),
      one('stage', 'Where is it now?', 'أين وصلت؟', [['writing', 'Still being written', 'قيد الكتابة'], ['submitted', 'Waiting for the defence', 'بانتظار المناقشة'], ['passed', 'Defended', 'نوقشت'], ['paper', 'Already a paper', 'صارت ورقة علمية']]),
      many('parts', 'What do you need?', 'ماذا تحتاج؟', [['paper', 'Write the paper', 'كتابة الورقة'], ['journal', 'Choose the journal', 'اختيار المجلة'], ['submit', 'Submit it', 'إرسالها'], ['reviewers', 'Answer the reviewers', 'الرد على المحكمين']], { need: true }),
      text('journal', 'A journal you have in mind', 'مجلة تفكر فيها'),
    ],
  },
];

export const CONSULTATION = {
  id:'consult',icon:Send,en:'General research inquiry',ar:'استفسار بحثي عام',
  say:'Start a private conversation with the research team.',sayAr:'ابدأ محادثة خاصة مع فريق البحث.',
  ask:[area('topic','How can our research team help?','كيف يمكن لفريق البحث مساعدتك؟',{need:true,hint:'Write your question or what you need help with.',hintAr:'اكتب سؤالك أو ما تحتاج المساعدة فيه.'})],
};
export const serviceById = (id) => id==='consult'?CONSULTATION:SERVICES.find((s) => s.id === id);

/** Where a request stands, in the order it moves. tone: new, open, done or closed. */
export const STATUSES = [
  { id: 'new', en: 'Sent', ar: 'أُرسل', tone: 'new' },
  { id: 'talking', en: 'Being discussed', ar: 'قيد النقاش', tone: 'open' },
  { id: 'working', en: 'Work under way', ar: 'العمل جارٍ', tone: 'open' },
  { id: 'done', en: 'Finished', ar: 'اكتمل', tone: 'done' },
  { id: 'declined', en: 'Not taken on', ar: 'لم يُقبل', tone: 'closed' },
  { id: 'cancelled', en: 'Cancelled', ar: 'أُلغي', tone: 'closed' },
];
export const statusOf = (id) => STATUSES.find((s) => s.id === id) || STATUSES[0];
/** The person may take a request back until the work begins. */
export const canCancel = (r) => ['new', 'talking'].includes(r?.status);

/** The questions of a service that apply to the answers so far. */
export const questionsFor = (service, answers = {}) => (service?.ask || []).filter((q) => !q.when || q.when(answers));

const AR = '٠١٢٣٤٥٦٧٨٩';
/** A phone number as WhatsApp takes it: digits only, with the country code. '' when the country code is missing. */
export function whatsappNumber(phone) {
  const s = String(phone || '').replace(/[٠-٩]/g, (d) => AR.indexOf(d)).replace(/[^\d+]/g, '');
  const digits = s.startsWith('+') ? s.slice(1) : s.startsWith('00') ? s.slice(2) : '';
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : '';
}

const said = (v) => (Array.isArray(v) ? v.length > 0 : String(v ?? '').trim() !== '');

/** What is still missing, as { field: [en, ar] }. Empty when the request can go. */
export function missingIn(service, { answers = {}, by = 'whatsapp', phone = '' } = {}) {
  const out = {};
  for (const q of questionsFor(service, answers)) if (q.need && !said(answers[q.id])) out[q.id] = q.options ? ['Choose an answer.', 'اختر إجابة.'] : ['Please fill this in.', 'يرجى ملء هذه الخانة.'];
  if (by === 'whatsapp' && !whatsappNumber(phone)) out.phone = ['Write the number with its country code, for example +249 912 345 678.', 'اكتب الرقم مع رمز البلد، مثل +249 912 345 678.'];
  return out;
}

/** The record that is sent. Only answers to questions that were asked go with it. */
export function buildRequest(service, { answers = {}, by = 'whatsapp', phone = '', deadline = '', note = '' }, account, now = Date.now()) {
  const kept = {};
  for (const q of questionsFor(service, answers)) if (said(answers[q.id])) kept[q.id] = Array.isArray(answers[q.id]) ? answers[q.id].slice(0, 12) : String(answers[q.id]).trim().slice(0, 1500);
  return {
    uid: account.uid, email: account.email || '', name: String(account.name || '').slice(0, 120), service: service.id, answers: kept,
    by, phone: by==='whatsapp'?String(phone || '').trim().slice(0, 40):'', deadline: String(deadline || '').slice(0, 10), note: String(note || '').trim().slice(0, 3000),
    status: 'new', reply: '', at: now, updatedAt: now,
  };
}

/** A sent request as [question, answer] pairs, in words. */
export function readRequest(r, arabic = false) {
  const word = (q, v) => { const o = q.options?.find(([id]) => id === v); return o ? o[arabic ? 2 : 1] : String(v); };
  const rows = questionsFor(serviceById(r?.service), r?.answers).filter((q) => said(r?.answers?.[q.id]))
    .map((q) => [q[arabic ? 'ar' : 'en'], [].concat(r.answers[q.id]).map((v) => word(q, v)).join(arabic ? '، ' : ', ')]);
  if (r?.deadline) rows.push([arabic ? 'مطلوب قبل' : 'Needed by', r.deadline]);
  if (r?.note) rows.push([arabic ? 'ملاحظات أخرى' : 'Anything else', r.note]);
  return rows;
}

/** Newest first; for the team, what still waits for an answer comes before the rest. */
export function sortRequests(list = [], team = false) {
  const rank = (r) => (team ? { new: 0, talking: 1, working: 1 }[r.status] ?? 2 : 0);
  return [...list].sort((a, b) => rank(a) - rank(b) || (b.at || 0) - (a.at || 0));
}
