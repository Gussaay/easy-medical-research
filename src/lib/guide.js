// A guideline of a faculty, a council or a committee (for a proposal or a thesis), read into the rules
// it states: letter, size, line spacing, margins, page numbers, length of the abstract, reference
// style and the parts it asks for. Each rule keeps the words it was read from, so the author can check
// it; what the guideline does not say is left out, never filled with a guess. Pure, tested.
import { getStore, setStore } from './store.js';
import { cleanLook, FONTS } from './doclook.js';
import { headingName, outline } from './outline.js';
import { sectionEnd, insertAfter } from './tracked.js';

const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const digits = (s) => String(s || '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/٫/g, '.');

// The parts of a proposal or a thesis, as guidelines name them, in the order they usually stand.
export const PARTS = [
  ['title', 'Title page', /\b(title|cover)\s+page\b|صفحة\s+(?:العنوان|الغلاف)/i, null],
  ['declaration', 'Declaration', /\bdeclaration\b|إقرار/i, /declaration|إقرار/i],
  ['ack', 'Acknowledgement', /\backnowledge?ments?\b|شكر/i, /acknowledg|شكر/i],
  ['abstract', 'Abstract', /\b(abstract|summary)\b|ملخص|مستخلص/i, /abstract|summary|ملخص|مستخلص/i],
  ['arabic', 'Arabic abstract', /\barabic\s+(abstract|summary)\b|(?:abstract|summary)[^.\n]{0,40}\b(?:in\s+)?arabic\b|ملخص[^.\n]{0,20}(?:بالعربية|عربي|باللغة العربية)/i, /ملخص|مستخلص/],
  ['contents', 'Table of contents', /\b(table of )?contents\b|المحتويات|الفهرس/i, null],
  ['tables', 'List of tables', /\blists? of tables\b|قائمة الجداول/i, null],
  ['figures', 'List of figures', /\blist of figures\b|lists of tables and figures|قائمة الأشكال/i, null],
  ['abbreviations', 'List of abbreviations', /\b(list of )?(abbreviations|acronyms)\b|الاختصارات/i, /abbreviations|acronyms|الاختصارات/i],
  ['introduction', 'Introduction', /\b(introduction|background)\b|المقدمة/i, /introduction|background|المقدمة/i],
  ['problem', 'Problem statement', /\b(problem statement|statement of the problem|research problem)\b|مشكلة (?:البحث|الدراسة)/i, /problem|مشكلة/i],
  ['justification', 'Justification', /\b(justification|rationale|significance of the study)\b|مبررات|أهمية (?:البحث|الدراسة)/i, /justification|rationale|significance|مبررات|أهمية/i],
  ['question', 'Research question', /\bresearch questions?\b|أسئلة (?:البحث|الدراسة)/i, /question|أسئلة|سؤال/i],
  ['hypothesis', 'Hypothesis', /\bhypothes[ie]s\b|فرضي/i, /hypothes|فرضي/i],
  ['objectives', 'Objectives', /\b(objectives?|aims?)\b|أهداف/i, /objective|aims?\b|أهداف/i],
  ['literature', 'Literature review', /\b(literature review|review of (?:the )?literature)\b|الدراسات السابقة/i, /literature|الدراسات السابقة/i],
  ['methods', 'Methods', /\b(methods?|methodology)\b|المنهجية|منهج البحث/i, /method|المنهجية|منهج/i],
  ['ethics', 'Ethical considerations', /\bethic(s|al)\b|أخلاقي/i, /ethic|أخلاقي/i],
  ['workplan', 'Work plan', /\b(work ?plan|time ?(?:table|line|frame)|gantt)\b|خطة العمل|الجدول الزمني/i, /work ?plan|time ?(?:table|line|frame)|gantt|خطة العمل|الجدول الزمني/i],
  ['budget', 'Budget', /\bbudget\b|الميزانية/i, /budget|الميزانية/i],
  ['results', 'Results', /\b(results|findings)\b|النتائج/i, /results|findings|النتائج/i],
  ['discussion', 'Discussion', /\bdiscussion\b|المناقشة/i, /discussion|المناقشة/i],
  ['limitations', 'Limitations', /\blimitations\b|حدود (?:البحث|الدراسة)|القيود/i, /limitation|حدود|القيود/i],
  ['conclusion', 'Conclusion', /\bconclusions?\b|الخلاصة|الخاتمة/i, /conclusion|الخلاصة|الخاتمة/i],
  ['recommendations', 'Recommendations', /\brecommendations?\b|التوصيات/i, /recommendation|التوصيات/i],
  ['references', 'References', /\b(references|bibliography)\b|المراجع/i, /references|bibliography|المراجع/i],
  ['appendices', 'Appendices', /\b(appendi(?:x|ces)|annex(?:es)?|questionnaire)\b|الملاحق/i, /appendi|annex|questionnaire|الملاحق/i],
];
const STYLES = [['Vancouver', /\bvancouver\b/i], ['APA', /\bAPA\b/], ['Harvard', /\bharvard\b/i], ['AMA', /\bAMA\b/], ['IEEE', /\bIEEE\b/], ['Chicago', /\bchicago\b/i], ['MLA', /\bMLA\b/]];

const TW = { cm: 566.93, centimet: 566.93, mm: 56.693, inch: 1440, in: 1440, '"': 1440, سم: 566.93 };
const length = (n, unit) => Math.round(Number(n) * (TW[Object.keys(TW).find((k) => String(unit).toLowerCase().startsWith(k))] || 0));

/** The guideline's text as short statements, a line or a sentence each. */
const statements = (text) => String(text || '').split(/\r?\n/).flatMap((l) => l.split(/(?<=[.;؛])\s+(?=[A-Z\u0600-\u06FF•-])/)).map(squash).filter((l) => l.length > 2 && !/\.{4,}/.test(l));

/**
 * What a guideline asks for: { rules: [{ key, en, ar, value, quote }], look, abstractWords, words, pages, style, parts: [{ id, name, quote }], asks: [lines] }.
 */
export function readGuide(text) {
  const list = statements(text);
  const rules = [];
  const look = {};
  const out = { rules, look, abstractWords: 0, words: 0, pages: 0, style: '', parts: [], asks: [] };
  const add = (key, en, ar, value, quote) => { if (!rules.some((r) => r.key === key)) rules.push({ key, en, ar, value, quote: quote.slice(0, 220) }); };
  const margins = {};
  for (const raw of list) {
    const s = digits(raw);
    const heading = /\b(heading|title|chapter|sub-?title|caption|cover)s?\b|عنوان|العناوين/i.test(s);
    if (!look.font) {
      const f = FONTS.find((x) => new RegExp(`\\b${x}\\b`, 'i').test(s));
      if (f && !(heading && !/text|body|font type|throughout/i.test(s))) { look.font = f; add('font', 'Font', 'الخط', f, raw); }
    }
    // "12-point", "size 14 for headings and 12 for text", "حجم الخط 14"
    if (/\b(font|size|point|pt|typed)\b|الخط|حجم/i.test(s)) {
      for (const part of s.split(/[,;،]|\band\b|\bwhile\b|و(?=\s*\d|العناوين|عناوين|النص|المتن)/i)) {
        const m = part.match(/(?:size|font|حجم(?: الخط)?|بنط)\D{0,24}(\d{1,2})(?!\d|\s*(?:cm|mm|words|pages))|(\d{1,2})\s*-?\s*(?:point|pt|font)\b/i) || (/text|body|heading|title|متن|النص|عنوان|عناوين/i.test(part) ? part.match(/\b(\d{1,2})\b(?!\s*(?:cm|mm|words|pages)|\.\d)/) : null);
        const n = m && Number(m[1] || m[2]);
        if (!n || n < 8 || n > 36) continue;
        const forHead = /\b(heading|title|chapter)s?\b|عنوان|العناوين/i.test(part) && !/\b(text|body)\b|متن/i.test(part);
        if (forHead) { if (!look.heading) { look.heading = n; add('heading', 'Heading size', 'حجم العناوين', `${n}`, raw); } } else if (!look.size && n <= 16 && !/table|footnote|caption|جدول/i.test(part)) { look.size = n; add('size', 'Text size', 'حجم النص', `${n}`, raw); }
      }
    }
    if (!look.line && (/spac(?:e|ed|ing)\b|تباعد|مسافة|المسافة/i.test(s) && !/table|reference|footnote|quotation|جدول/i.test(s))) {
      const n = /\bdouble\b|مزدوج|مضاعف/i.test(s) ? 2 : /\b(one and a half|1\.5)\b|سطر ونصف/i.test(s) ? 1.5 : /\b1\.15\b/.test(s) ? 1.15 : /\bsingle\b|مفرد/i.test(s) ? 1 : Number(s.match(/spacing\D{0,12}([12](?:\.\d+)?)\b/i)?.[1]) || 0;
      if (n >= 1 && n <= 3) { look.line = n; add('line', 'Line spacing', 'تباعد الأسطر', `${n}`, raw); }
    }
    if (/\bmargins?\b|هامش|هوامش|الهوامش/i.test(s) || (Object.keys(margins).length && Object.keys(margins).length < 4 && /^(?:[•*-]\s*)?(top|bottom|left|right)\b/i.test(s))) {
      const U = '(cm|centimet\\w*|mm|inch\\w*|in\\b|"|سم)';
      const every = s.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${U}[^.;]{0,30}\\b(?:all|every|each)\\b|\\b(?:all|every|each)\\b[^.;]{0,30}?(\\d+(?:\\.\\d+)?)\\s*${U}`, 'i'));
      if (every) { const v = length(every[1] || every[3], every[2] || every[4]); ['top', 'bottom', 'left', 'right'].forEach((k) => { margins[k] ??= v; }); }
      const unit = s.match(new RegExp(`\\d\\s*${U}`, 'i'))?.[1];
      for (const [k, re] of [['left', 'left|binding|يسار|الأيسر'], ['right', 'right|يمين|الأيمن'], ['top', 'top|upper|أعلى|العلوي'], ['bottom', 'bottom|lower|أسفل|السفلي']]) {
        const m = s.match(new RegExp(`(?:${re})(?:\\s*(?:margin|side|and\\s+\\w+|هامش))*\\s*[:=(-]?\\s*(?:of\\s+|is\\s+|are\\s+|should be\\s+)?(\\d+(?:\\.\\d+)?)`, 'i')) || s.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${U}?\\s*(?:on|at|from|for)?\\s*(?:the\\s+)?(?:${re})`, 'i'));
        if (m && unit) margins[k] = length(m[1], unit);
      }
      const rest = s.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${U}[^.;]{0,20}(?:other|remaining)|(?:other|remaining)[^.;\\d]{0,30}(\\d+(?:\\.\\d+)?)\\s*${U}`, 'i'));
      if (rest) { const v = length(rest[1] || rest[3], rest[2] || rest[4]); ['top', 'bottom', 'left', 'right'].forEach((k) => { margins[k] ??= v; }); }
      margins.quote ||= raw;
    }
    if (!look.numbers && /page numbers?|numbering of pages|pages? (?:should|must|are) (?:be )?numbered|ترقيم الصفحات|أرقام الصفحات/i.test(s)) {
      const v = /\b(bottom|foot)|أسفل/i.test(s) ? 'bottom' : /\b(top|upper)|أعلى/i.test(s) ? 'top' : '';
      const h = /cent|middle|وسط/i.test(s) ? 'center' : /right|يمين/i.test(s) ? 'right' : '';
      if (v && (h || v === 'bottom')) { look.numbers = `${v}-${h || 'center'}`; add('numbers', 'Page numbers', 'أرقام الصفحات', `${v}, ${h || 'centre'}`.replace('center', 'centre'), raw); }
    }
    if (!look.align && /\bjustif(?:y|ied)\b(?! (?:the|your|why))/i.test(s) && /text|align|margin|both/i.test(s)) { look.align = 'justify'; add('align', 'Alignment', 'المحاذاة', 'Justified', raw); }
    const words = [...s.replace(/(\d),(\d{3})/g, '$1$2').matchAll(/(\d{2,6})\s*(?:words?|كلمة)/gi)].map((m) => Number(m[1]));
    if (words.length) {
      const max = Math.max(...words);
      if (/abstract|summary|ملخص|مستخلص/i.test(s)) { if (!out.abstractWords && max >= 100 && max <= 1000) { out.abstractWords = max; add('abstract', 'Abstract, at most', 'الملخص، بحد أقصى', `${max} words`, raw); } } else if (!out.words && max >= 1000) { out.words = max; add('words', 'Length', 'الطول', `${max.toLocaleString('en')} words`, raw); }
    }
    const pages = s.match(/(\d{1,3})\s*(?:pages|صفحة)/i);
    if (pages && !out.pages && /\b(proposal|thesis|dissertation|exceed|maximum|length|not more)\b|لا (?:يزيد|تزيد)/i.test(s) && !/abstract|ملخص/i.test(s)) { out.pages = Number(pages[1]); add('pages', 'Length', 'الطول', `${out.pages} pages`, raw); }
    if (!out.style && /referenc|citation|bibliograph|مراجع/i.test(s)) { const st = STYLES.find(([, re]) => re.test(s)); if (st) { out.style = st[0]; add('style', 'Reference style', 'نمط المراجع', st[0], raw); } }
  }
  if (['top', 'bottom', 'left', 'right'].filter((k) => margins[k] > 280 && margins[k] < 4000).length === 4) {
    look.margins = { top: margins.top, bottom: margins.bottom, left: margins.left, right: margins.right };
    const cm = (x) => `${Math.round(x / 56.693) / 10}`;
    add('margins', 'Margins', 'الهوامش', `top ${cm(margins.top)}, bottom ${cm(margins.bottom)}, left ${cm(margins.left)}, right ${cm(margins.right)} cm`, margins.quote || '');
  }
  // A part is asked for where it stands as an item of its own or in a list of parts, not where a sentence only mentions it.
  for (const [id, name, re] of PARTS) {
    const hit = list.find((l) => {
      const bare = l.replace(/^(?:[•*\u2022\uF0B7-]|\(?\d{1,2}(?:\.\d+)*[.)]?|\(?[a-z][.)]|chapter\s+\w+\s*[:.-]?)\s*/i, '');
      const m = bare.match(re);
      if (!m) return false;
      if (id === 'abstract' && /arabic|عرب/i.test(bare) && !/english|إنجليزي/i.test(bare)) return false;
      if (m.index <= 4 && bare.split(' ').length <= 8) return true;
      if (m.index <= 4 && /^[^:.]{2,40}[:(–-]/.test(bare)) return true;
      return /\b(include|consist|contain|comprise|following|order|sections?|parts?)\b|يتكون|يشمل|تشمل|الأجزاء/i.test(l) && (l.match(/,|،|;/g) || []).length >= 2;
    });
    if (hit) out.parts.push({ id, name, quote: hit.slice(0, 200) });
  }
  // What it demands in its own words, for the writing help to follow.
  out.asks = [...new Set(list.filter((l) => l.length > 24 && l.length < 260 && /\b(must|should|shall|required|include|state|describe|not exceed|at least|maximum|minimum|written|avoid|use)\b|يجب|ينبغي|لا (?:يزيد|يقل|تزيد|تقل)/i.test(l)))].slice(0, 40);
  out.look = cleanLook(look);
  return out;
}

/** Whether anything usable was read. */
export const guideSays = (g) => Boolean(g && (g.rules.length || g.parts.length >= 3 || g.asks.length >= 3));

// ---------- kept with the project ----------
export const GUIDE_KINDS = { proposal: ['Proposal guideline', 'دليل المقترح'], thesis: ['Thesis guideline', 'دليل الرسالة'] };
export const guideOf = (project, kind) => project?.guides?.[kind] || null;
export function keepGuide(projectId, kind, guide) {
  setStore('projects', (getStore('projects', []) || []).map((p) => {
    if (p.id !== projectId) return p;
    const guides = { ...(p.guides || {}) };
    if (guide) guides[kind] = guide; else delete guides[kind];
    return { ...p, guides, updated: Date.now() };
  }));
}

/** The guideline as a note for the writing help: only what the guideline itself says. '' when there is none. */
export function guideNote(guide, about = '') {
  if (!guide) return '';
  const rules = guide.rules.filter((r) => ['abstract', 'words', 'pages', 'style'].includes(r.key)).map((r) => `${r.en}: ${r.value}`);
  const key = String(about).toLowerCase().match(/[a-z]{5,}/g) || [];
  const asks = [...guide.asks].sort((a, b) => key.filter((k) => b.toLowerCase().includes(k)).length - key.filter((k) => a.toLowerCase().includes(k)).length).slice(0, 12);
  const said = [...rules, ...asks].join('\n- ');
  return said ? `\n\nFollow the author's own institution guideline where it speaks about this part. It says:\n- ${said}\nNever invent a fact to meet it: leave [brackets] for what only the author knows.\n` : '';
}
/** The same, by project: a thesis guideline for a thesis, the proposal's for a proposal. */
export const guideNoteFor = (projectId, kind, about) => guideNote(guideOf((getStore('projects', []) || []).find((p) => p.id === projectId), kind), about);

// ---------- the document against it ----------

/** The names of a document's headings, for checking them against the parts asked for. */
export function headingsOf(doc) {
  const out = [];
  const walk = (n) => { out.push(headingName(n.title || '')); n.children.forEach(walk); };
  outline(doc).forEach(walk);
  return out;
}

/**
 * Each part the guideline asks for: { id, name, quote, found, word }. word: Word makes that part itself
 * (the contents, the lists of tables and figures), so it is only said. has: parts kept elsewhere, { ack: true }.
 */
export function partsAgainst(guide, titles, has = {}) {
  return guide.parts.map((p) => {
    const re = PARTS.find(([id]) => id === p.id)?.[3];
    if (['contents', 'tables', 'figures'].includes(p.id)) return { ...p, word: true, found: true };
    if (has[p.id] !== undefined) return { ...p, found: Boolean(has[p.id]) };
    return { ...p, found: Boolean(re) && titles.some((t) => re.test(t)) };
  });
}

const FRAMES = {
  declaration: 'I declare that this work is my own, that it has not been submitted before for any other degree or award, and that every source I used is cited. Name: [name of the researcher]. Signature: [signature]. Date: [date].',
  abstract: '[Background: why the study was done]. [Methods: design, place, time, participants]. [Results: the main finding with its numbers]. [Conclusion: what it means].',
  problem: '[What the problem is], [how common it is, with a source], and [what is not known about it in the place of this study].',
  justification: '[Why the study is needed here], [who will use its findings] and [what it adds to what is known].',
  question: 'Among [participants], is [exposure or intervention] associated with [outcome]?',
  hypothesis: '[Exposure or intervention] is associated with [outcome] among [participants].',
  objectives: 'General objective: to [general objective]. Specific objectives: 1. To [first objective]. 2. To [second objective].',
  ethics: 'Ethical approval: [name of the committee, reference number and date]. Permission: [who gave permission at the place of the study]. Consent: [how consent was asked for, and from whom]. Privacy: [how names and records are protected].',
  workplan: '[Each phase of the work, with its start and end month].',
  budget: '[Each item, its number, its cost and the total].',
  limitations: '[What could not be measured or controlled], and [how it may have affected the findings].',
  recommendations: '1. [Who] should [do what], because [finding of this study]. 2. [Who] should [do what], because [finding of this study].',
  conclusion: '[The answer to the research question, in one or two sentences, from the results of this study].',
};
/** A starting text for a missing part: only blanks where a fact belongs. */
export const partFrame = (part) => FRAMES[part.id] || `[Write the ${part.name.toLowerCase()} here].`;

const AFTER = { problem: 'introduction', justification: 'introduction', question: 'introduction', hypothesis: 'introduction', objectives: 'introduction', literature: 'introduction', methods: 'introduction', ethics: 'methods', workplan: 'methods', budget: 'methods', results: 'methods', discussion: 'results', limitations: 'discussion', conclusion: 'discussion', recommendations: 'conclusion' };
/** A missing part put in where it belongs, as a heading and its text: a tracked change. */
export function addPart(doc, part, words, meta = {}) {
  const text = String(words || '').trim() || partFrame(part);
  const startOf = (re) => doc.paras.findIndex((p) => p.t !== '' && re.test(headingName(String(p.t ?? p.o))) && String(p.t ?? p.o).trim().length < 60);
  const inPlace = AFTER[part.id] ? sectionEnd(doc, AFTER[part.id]) : -1;
  let after = null;
  if (inPlace >= 0) after = doc.paras[inPlace].id;
  else if (part.id === 'declaration' || part.id === 'abstract') {
    const k = startOf(part.id === 'declaration' ? /^(acknowledg|dedication|abstract|summary|ملخص|مستخلص|شكر|introduction|background)/i : /^(ملخص|مستخلص|list of|introduction|background|chapter)/i);
    after = k > 0 ? doc.paras[k - 1].id : null;
  } else {
    const k = part.id === 'appendices' ? -1 : startOf(/^(references|bibliography|المراجع)$/i);
    after = k > 0 ? doc.paras[k - 1].id : doc.paras.at(-1)?.id || null;
  }
  let d = insertAfter(doc, after, part.name, meta);
  const id = d.id;
  // Before everything else, when the document starts with the part it belongs in front of.
  if (!after && doc.paras.length) d.doc = { ...d.doc, paras: [d.doc.paras.at(-1), ...d.doc.paras.slice(0, -1)] };
  let last = d.id;
  for (const line of text.split(/\n+/).map(squash).filter(Boolean)) { d = insertAfter(d.doc, last, line, meta); last = d.id; }
  return { doc: d.doc, id };
}
