// Thesis writing helpers that work on the device and write no text for the
// user: questions each chapter should answer, a count of the sources a part
// cites, a check for the "one study after another" literature review, and
// a reference report per chapter. Pure functions, tested.
import { citedNumbers } from './chapters.js';

const lower = (s) => String(s || '').toLowerCase();

// Prompts are questions to answer while writing. Answering them is not a check.
const PROMPTS = {
  introduction: [
    ['What is the problem, and how big is it globally and in Sudan? Cite each figure.', 'ما المشكلة، وما حجمها عالميًا وفي السودان؟ استشهد لكل رقم.'],
    ['What do earlier studies already show?', 'ماذا أظهرت الدراسات السابقة؟'],
    ['What is still not known: the gap?', 'ما الذي لا يزال مجهولًا: الفجوة؟'],
    ['Why is this study needed here and now?', 'لماذا هذه الدراسة مطلوبة هنا والآن؟'],
    ['What are the general and specific objectives?', 'ما الهدف العام والأهداف المحددة؟'],
  ],
  literature: [
    ['What are the two to four themes the studies fall into?', 'ما المحاور الاثنان إلى الأربعة التي تقع فيها الدراسات؟'],
    ['Under each theme, where do the studies agree and where do they differ, and why?', 'تحت كل محور، أين تتفق الدراسات وأين تختلف، ولماذا؟'],
    ['What do studies from Sudan and the region add?', 'ماذا تضيف دراسات السودان والمنطقة؟'],
    ['How strong is the evidence: designs, sample sizes, limits?', 'ما قوة الأدلة: التصاميم وأحجام العينات والقيود؟'],
    ['What gap does all this leave, which your study fills?', 'ما الفجوة التي تبقى، والتي تسدها دراستك؟'],
  ],
  methods: [
    ['Design, setting and study period?', 'التصميم والمكان وفترة الدراسة؟'],
    ['Who was included and excluded, and how were they sampled?', 'من شُمل ومن استُبعد، وكيف اختيرت العينة؟'],
    ['Sample size: the formula and every input?', 'حجم العينة: المعادلة وكل مدخلاتها؟'],
    ['Variables and how each was measured?', 'المتغيرات وكيف قيس كل منها؟'],
    ['Data collection, analysis plan and software?', 'جمع البيانات وخطة التحليل والبرنامج المستخدم؟'],
    ['Ethical approval and consent?', 'الموافقة الأخلاقية والموافقة المستنيرة؟'],
  ],
  results: [
    ['How many were eligible, enrolled and analysed?', 'كم عدد المؤهلين والمسجلين والمحللين؟'],
    ['What are the participants\' characteristics (Table 1)?', 'ما خصائص المشاركين (الجدول 1)؟'],
    ['What is the main result, with its number and confidence interval?', 'ما النتيجة الرئيسية برقمها وفترة الثقة؟'],
    ['Which tables and figures does the text point to?', 'ما الجداول والأشكال التي يشير إليها النص؟'],
  ],
  discussion: [
    ['What is the main finding, in one or two sentences?', 'ما النتيجة الرئيسية في جملة أو جملتين؟'],
    ['How does it compare with other studies, and why might it differ?', 'كيف تقارن بالدراسات الأخرى، ولماذا قد تختلف؟'],
    ['What are the strengths and limitations?', 'ما نقاط القوة والقيود؟'],
    ['What does it mean for practice in Sudan?', 'ماذا تعني للممارسة في السودان؟'],
  ],
  conclusion: [
    ['Does the conclusion answer each objective?', 'هل تجيب الخلاصة عن كل هدف؟'],
    ['Which recommendations follow from the results, and for whom?', 'ما التوصيات التي تنبع من النتائج، ولمن؟'],
  ],
};

/** Which kind of chapter a title is. */
export function chapterKind(title) {
  const t = lower(title);
  if (/literature|review of|مراجعة/.test(t)) return 'literature';
  if (/introduction|background|مقدمة/.test(t)) return 'introduction';
  if (/method|منهج/.test(t)) return 'methods';
  if (/result|نتائج/.test(t)) return 'results';
  if (/discussion|مناقشة/.test(t)) return 'discussion';
  if (/conclusion|recommend|خلاصة|توصيات/.test(t)) return 'conclusion';
  return '';
}

/** The questions for a chapter, or none when the title is not one we know. */
export const sectionPrompts = (title) => PROMPTS[chapterKind(title)] || [];

// Parts of a thesis that should rest on sources, and how many each needs at least.
const NEEDS_SOURCES = { introduction: 3, literature: 5, discussion: 3 };

const AUTHOR_YEAR = /\(([A-Z][A-Za-z'’-]+)(?:\s+(?:et al\.?|and|&)\s*[A-Z]?[A-Za-z'’-]*)?,?\s+((?:19|20)\d{2})[a-z]?\)|\b([A-Z][A-Za-z'’-]+)(?:\s+et al\.?|\s+(?:and|&)\s+[A-Z][A-Za-z'’-]+)?\s+\(((?:19|20)\d{2})[a-z]?\)/g;

/** Author-year citations in a passage, as "Name 2019" keys. */
export function authorYearKeys(text) {
  const out = new Set();
  for (const m of String(text || '').matchAll(AUTHOR_YEAR)) out.add(`${m[1] || m[3]} ${m[2] || m[4]}`);
  return [...out];
}

/** The "not enough sources" line for one chapter. Null when the chapter does not need sources. */
export function sourceLine(title, text) {
  const need = NEEDS_SOURCES[chapterKind(title)];
  if (!need || !String(text || '').trim()) return null;
  const count = citedNumbers(text).length || authorYearKeys(text).length;
  return { count, need, enough: count >= need };
}

// Sentences that begin with a study rather than an idea: "Ahmed (2019) found…", "قال فلان…".
const REPORTING = 'found|reported|showed|shown|stated|noted|observed|concluded|revealed|demonstrated|described|studied|conducted|examined|investigated|assessed|evaluated|indicated|suggested|documented|recorded';
const STARTS_EN = new RegExp(`^(?:in\\s+(?:a|his|her|their)\\s+(?:study|review|trial)[^,]{0,60},\\s*)?(?:a\\s+study\\s+(?:by|in|from)\\s+[A-Z]|[A-Z][A-Za-z'’-]+(?:\\s+(?:et al\\.?|and|&)\\s*[A-Za-z'’-]*)?\\s*(?:\\(\\s*(?:19|20)\\d{2}[a-z]?\\s*\\)|\\[\\d[\\d,\\s–-]*\\])?\\s+(?:${REPORTING}|in\\s+(?:19|20)\\d{2}))`);
const STARTS_AR = /^(?:و?(?:قال|ذكر|أشار|وجد|أوضح|بيّن|بين|أكد|توصل|أجرى|درس|أفاد|لاحظ)\s|و?في\s+دراسة\s+(?:قام\s+بها|أجراها|ل))/;

function sentences(text) {
  return String(text || '')
    .replace(/\b(et al|e\.g|i\.e|vs|Dr|Fig)\./gi, '$1§')
    .split(/(?<=[.!?؟])\s+|\n+/)
    .map((s) => s.replace(/§/g, '.').trim())
    .filter((s) => s.length > 12);
}

/**
 * The catalogue check: how much of a literature review is a list of studies,
 * one sentence per author, rather than a discussion by theme.
 */
export function catalogueCheck(text) {
  const paras = String(text || '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const out = paras.map((p, i) => {
    const list = sentences(p);
    const starts = list.filter((s) => STARTS_EN.test(s) || STARTS_AR.test(s));
    return { i, sentences: list.length, authorFirst: starts.length, examples: starts.slice(0, 2), catalogue: list.length >= 3 && starts.length / list.length >= 0.5 };
  });
  const total = out.reduce((a, p) => a + p.sentences, 0);
  const first = out.reduce((a, p) => a + p.authorFirst, 0);
  return { paragraphs: out, total, authorFirst: first, share: total ? first / total : 0, catalogueParas: out.filter((p) => p.catalogue).length };
}

/**
 * Regroup by theme: the user gives each paragraph a theme; this returns the
 * themes in order of first use, each with its paragraphs, then the gap last.
 */
export function themeOutline(paragraphs = [], tags = {}) {
  const order = [];
  const groups = new Map();
  paragraphs.forEach((p, i) => {
    const theme = String(tags[i] || '').trim();
    if (!theme) return;
    if (!groups.has(theme)) { groups.set(theme, []); order.push(theme); }
    groups.get(theme).push(i);
  });
  const gap = order.find((t) => /^(the )?gap$|الفجوة/i.test(t));
  const themes = order.filter((t) => t !== gap).map((t) => ({ theme: t, paragraphs: groups.get(t) }));
  if (gap) themes.push({ theme: gap, paragraphs: groups.get(gap), gap: true });
  return { themes, untagged: paragraphs.map((_, i) => i).filter((i) => !String(tags[i] || '').trim()) };
}

/** Split a pasted reference list into entries, keeping the number each line gives. */
export function parseReferenceList(text) {
  return String(text || '').split(/\n+/).map((l) => l.trim()).filter((l) => l.length > 3).map((line, i) => {
    const m = line.match(/^\s*(?:\[(\d{1,3})\]|(\d{1,3})[.)]|(\d{1,3})\s+(?=[A-Z]))\s*/);
    const number = m ? Number(m[1] || m[2] || m[3]) : null;
    const raw = m ? line.slice(m[0].length).trim() : line;
    const year = (raw.match(/\b(19|20)\d{2}\b/) || [])[0] || '';
    const first = (raw.match(/^([A-Z][A-Za-z'’-]+)/) || [])[1] || '';
    const doi = (raw.match(/\b10\.\d{4,9}\/[^\s,;]+/i) || [])[0]?.replace(/[.)]+$/, '') || '';
    return { index: i + 1, number: number ?? i + 1, numbered: number != null, raw, year: year ? Number(year) : null, first, doi, key: first && year ? `${first} ${year}` : '' };
  });
}

/**
 * Reference report per chapter: which references each chapter cites, which
 * references no chapter cites, and which citations point to no reference.
 */
export function refsPerPart(chapters = [], referencesText = '') {
  const refs = parseReferenceList(referencesText);
  const numbers = new Set(refs.map((r) => r.number));
  const keys = new Map(refs.filter((r) => r.key).map((r) => [lower(r.key), r]));
  const usedNumbers = new Set();
  const usedKeys = new Set();
  const parts = chapters.filter((c) => String(c.body || '').trim()).map((c) => {
    const nums = citedNumbers(c.body);
    const ay = authorYearKeys(c.body);
    nums.forEach((n) => usedNumbers.add(n));
    ay.forEach((k) => usedKeys.add(lower(k)));
    return {
      id: c.id, title: c.title, cited: nums.length + ay.length,
      missing: [...nums.filter((n) => !numbers.has(n)).map(String), ...ay.filter((k) => !keys.has(lower(k)))],
    };
  });
  const uncited = refs.filter((r) => !usedNumbers.has(r.number) && !(r.key && usedKeys.has(lower(r.key))));
  return { refs: refs.length, parts, uncited };
}
