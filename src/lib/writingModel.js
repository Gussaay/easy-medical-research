// The writing model (Dr Qusay, 27 Dec 2026: "From all paper in the library, we need to build
// model that familiar with scientific writing"). Not new model weights: what the library's
// papers do, counted once (scripts/writing/library-patterns.mjs over every passage of the
// live library) and kept here as a few numbers and rules. Nothing is retrieved per call, so
// writing and checking cost what they cost before.
//
// It holds the "unwritten code" of a Q1/Q2 paper in the shape his post gives it:
//   1. the code: a clear problem, a named gap, the aim, strong methods, analysis, order;
//   2. read like a reviewer: the first sentence of a paragraph says its point, the last one
//      concludes or leads to the next;
//   3. one paragraph, four parts: point, evidence, interpretation, link;
//   4. cut: a sentence the paper does not need goes;
//   5. the last test before Submit: the contribution, the answer to the question, what a
//      reviewer will object to, analysis or only description.
// The text engine's lenses take its brief (modelBrief), "Check my document" takes its
// findings (writingModelFindings) and "Before you submit" takes its test (journalTest).
// Every finding says what the library's papers do, with the number, so it is advice with
// its evidence and never a verdict. Pure: no network and no storage.
//
// Four ideas also come from a writing guide Dr Qusay sent the same day (Research-Paper-Writing-
// Skills by Master-cai, MIT licence, drawn from 60 computer-vision and machine-learning papers),
// put in our own words and kept to what fits a medical paper: each sentence follows from the one
// before (cause, contrast, consequence, refinement, example); reverse outlining (the paper read
// in its first and last sentences); a literature review grouped by topic, each topic ending on
// the gap it leaves, not a list of studies; and limitations named as the study's scope, each
// with how it bears on the conclusions. Its parts on figures, baselines, ablations and model
// design are about computer science and are left out.
//
// And from the lectures he sent (Scientific writing and research ethics, after Prof Mustafa Khidir
// Elnimeiri, Alneelain University), in our own words: a paragraph of 100 to 200 words that opens
// and closes strongly; results that give the finding before pointing to a table; a conclusion
// that adds no new evidence or reference; a title that sells one idea without "A study of",
// "novel" or abbreviations; the tense of each section; verbs, not verbs hidden in nouns; and
// alternative explanations in the discussion. Where the lectures and the library differ (the
// lectures suggest 12 to 17 words a sentence; the library's papers run longer), the library's
// number is the one the app reports.
import { splitSentences } from './sentenceSplit.js';
import { MOVES, NUMBER, STAT, DATA_FIRST, LINK_CLOSE, HEDGE } from './writingLexicon.js';
import { NORMS } from './writingModel.data.js';
import { newDoc, isHeading } from './tracked.js';
import { outline, flatten, mostlyArabic } from './outline.js';
import { chaptersOf } from './chapterlines.js';

export { NORMS };

/** The five keys, in his words and in the app's. */
export const PRINCIPLES = [
  { id: 'code', en: 'The code of a Q1/Q2 paper: a clear problem, a named gap, the aim, strong methods, analysis that follows from the data, and an ordered presentation.', ar: 'كود النشر الدولي: مشكلة واضحة، فجوة محددة، هدف، منهجية قوية، تحليل منطقي، وعرض منظم.' },
  { id: 'reviewer', en: 'Read like a reviewer: the first sentence of each paragraph states its point, like a small heading; the last sentence concludes or leads to the next paragraph.', ar: 'فكّر كالمحكّم: أول جملة في الفقرة تعلن فكرتها كعنوان صغير، وآخر جملة استنتاج صغير أو ربط بالفقرة التالية.' },
  { id: 'paragraph', en: 'One paragraph, four parts: the point, the evidence (data or a cited finding), the interpretation (why it happened), and the link back to the larger question or to earlier studies.', ar: 'الفقرة الرباعية: جملة افتتاحية تعلن الفكرة، جملة دليل، جملة تفسير (لماذا حدث ذلك؟)، وجملة ربط بالصورة الكبيرة أو الدراسات السابقة.' },
  { id: 'cut', en: 'Cut with a scalpel: ask of every sentence whether the paper falls without it. If not, it goes.', ar: 'التنقيح بالمشرط: اسأل عن كل جملة: لو حذفتها هل ينهار البحث؟ إن لم ينهر فاحذفها.' },
  { id: 'test', en: 'The last test: what is the real contribution, do the results answer the question, what will a reviewer object to, and is this analysis or only description?', ar: 'الاختبار النهائي: ما الإضافة العلمية؟ هل تجيب النتائج عن سؤال البحث؟ بماذا قد يعترض المحكّم؟ هل هو تحليل أم مجرد وصف؟' },
];

// A library number, or a mark that takes its sentence out when the numbers are not in this build
// (they are kept in the private library store and joined at build time: Dr Qusay, 28 Dec 2026).
const GONE = '\u0001';
const pc = (x) => (x == null ? GONE : `${Math.round(x)}%`);
/** The text with every bracket, clause or sentence that needed a missing library number taken out. */
export function withoutMissing(text) {
  const t = String(text || '');
  if (!t.includes(GONE)) return t;
  return t.replace(/\s*\([^()]*\u0001[^()]*\)/g, '')
    .replace(/[;؛][^;؛.!?]*\u0001[^;؛.!?]*/g, '')
    .split(/(?<=[.!?؟])\s+/).filter((x) => !x.includes(GONE)).join(' ').trim();
}
const sec = (id) => NORMS.sections?.[id] || {};

/** What each part of a paper does in the library's papers, in one or two sentences. */
export const SECTION_RULES = {
  introduction: () => `Mostly present tense. Move from the problem to what is not yet known (the gap) to the aim, and end on the aim. In the library, ${pc(NORMS.introduction?.gap)} of introductions name a gap and ${pc(NORMS.introduction?.aim)} state the aim; ${pc(NORMS.introduction?.aimInLastPart)} of those put the aim in the last part.`,
  literature: () => 'Group the studies by topic, not one study after another or by year. Each topic paragraph: what the studies show together, where they disagree or fall short, and the gap that leaves for this study.',
  methods: () => `Say what was done in the past tense, in the order it was done, with enough detail to repeat it. Sentences average ${sec('methods').meanSentenceWords || 'about 20'} words here.`,
  results: () => `Past tense. Lead with the most important finding, and give the finding before pointing to its table. Report, do not interpret: numbers with their measure (n, %, 95% CI, p). Leave comparison with other studies to the discussion (${pc(sec('results').passagesWithMove?.compare)} of the library's results passages compare, against ${pc(sec('discussion').passagesWithMove?.compare)} of its discussions).`,
  discussion: () => `Past tense for findings, present for what they mean. Open with the main finding (${pc(NORMS.discussion?.opensWithMainFinding)} of the library's discussions do). Each paragraph: the finding, how it compares with other studies, why it may have happened (alternative explanations too), what it means. Only ${pc(NORMS.discussion?.describeOnlyPassages)} of their discussion passages give numbers with no explanation, comparison or implication. Limitations come in the second half (${pc(NORMS.discussion?.limitationsInSecondHalf)}), named as the study's scope (one centre, the design, the sample) with how each bears on the conclusions, then what follows for practice or research.`,
  conclusion: () => 'In order: the question and the main finding, the strongest evidence for it, what it means for practice, the main limit of scope, and the next step. No new results or references; keep the caution of an observational design.',
  abstract: () => `Background, methods, results with the numbers, conclusion. The library's abstracts have a median of ${NORMS.abstract?.medianWords || 250} words.`,
};

/**
 * The model's brief for the text engine: the paragraph shape, the part's own rule and the cut,
 * in about 1,100 characters at most, so a rewrite carries it at no real cost.
 */
export function modelBrief(section = '', { rewrite = true } = {}) {
  const id = sectionId(section);
  const own = SECTION_RULES[id] ? SECTION_RULES[id]() : '';
  const papers = NORMS.source?.papers;
  return [
    papers ? `Write the way published research papers do (counted across ${papers.toLocaleString('en-US')} research articles in the app's library):` : 'Write the way published research papers do:',
    '- Each paragraph makes one point: its first sentence states the point, then the evidence, then what it means, and its last sentence concludes or links to the next paragraph or to earlier studies.',
    rewrite
      ? '- Interpretation is the value, but it must be the author\'s: never add a reason, comparison or source they did not write.'
      : '- Interpretation is the value: a paragraph should say why a result may have happened, not only what it was.',
    '- Each sentence follows from the one before: a cause, a contrast, a consequence, a refinement or an example.',
    '- Cut any sentence the paragraph does not need; prefer a short, exact sentence to a long one.',
    ...(own && withoutMissing(own) ? [`- In this part: ${withoutMissing(own)}`] : []),
  ].join('\n');
}

/** The part of a paper a heading or a line id names. */
export function sectionId(name = '') {
  const s = String(name || '').toLowerCase();
  if (/abstract|summary|الملخص/.test(s)) return 'abstract';
  if (/literature|previous stud|الدراسات السابقة/.test(s)) return 'literature';
  if (/introduc|background|rationale|justification|problem|objective|المقدمة/.test(s)) return 'introduction';
  if (/method|design|setting|participant|procedure|statistic|المنهجية/.test(s)) return 'methods';
  if (/result|finding|النتائج/.test(s)) return 'results';
  if (/discussion|limitation|strength|المناقشة/.test(s)) return 'discussion';
  if (/conclusion|recommendation|implication|الخلاصة|التوصيات/.test(s)) return 'conclusion';
  return '';
}

const plain = (t) => String(t || '').replace(/\[\s*\d[\d,\s–-]*\]/g, ' ').replace(/\s+/g, ' ').trim();
const cited = (t) => /\[\s*\d[\d,\s–-]*\]|\([A-Z][A-Za-z'’-]+(?: et al\.?| and [A-Z][A-Za-z'’-]+)?,? \d{4}[a-z]?\)/.test(String(t || ''));

/**
 * How one paragraph is built, read with the library's own lexicon:
 * { sentences, opens, closes, evidence, interprets, links, describeOnly, dataFirst, moves }.
 */
export function paragraphShape(text) {
  const raw = String(text || '');
  const sents = splitSentences(plain(raw)).filter((s) => s.split(/\s+/).length >= 3);
  const p = plain(raw);
  const moves = Object.fromEntries(Object.entries(MOVES).map(([k, re]) => [k, re.test(p)]));
  const first = sents[0] || '';
  const last = sents[sents.length - 1] || '';
  const evidence = sents.some((s) => NUMBER.test(s) || STAT.test(s)) || cited(raw);
  const interprets = moves.explain || moves.compare || moves.imply;
  return {
    sentences: sents.length, opens: first, closes: last, evidence, interprets,
    links: sents.length > 1 && (LINK_CLOSE.test(last) || MOVES.compare.test(last) || MOVES.imply.test(last)),
    describeOnly: !interprets && sents.some((s) => NUMBER.test(s)),
    dataFirst: DATA_FIRST.test(first),
    hedged: HEDGE.test(p),
    moves,
  };
}

// A paragraph that opens on one study rather than on a point: "A study in Kenya…", "In a study by…", "Smith et al. found…".
const STUDY_OPENING = /^(?:(?:a|another|one|in a|in another|the|this|similar(?:ly)?,? a)\s+(?:\w+\s+){0,3}(?:study|survey|trial|review|report)\b|[A-Z][a-z'’-]+(?: et al\.?| and [A-Z][a-z'’-]+)[\s,(]|(?:a |the )?(?:study|survey) (?:by|from|in|conducted|done|carried))/i;

// A results sentence that names a table or figure and what it holds, before any finding.
const TABLE_POINTER = /^(?:as (?:shown|seen|presented) in\s+)?(?:the\s+)?(?:table|figure|fig\.)\s*\d+\s*(?:\([^)]*\)\s*)?(?:shows?|presents?|summari[sz]es|illustrates?|describes?|displays?|gives?|lists?|demonstrates?)\b/i;
const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);

const words = (t) => (String(t || '').match(/\S+/g) || []).length;

/** Each paragraph's smallest section, from the outline: paragraph id -> node key. */
export function nodeKeys(tree = []) {
  const at = new Map();
  for (const n of flatten(tree)) for (const id of n.ids || []) at.set(id, n.key);
  return at;
}

/**
 * The paragraphs the model reads. A Word file gives real paragraphs; a PDF comes in sentences,
 * one a line (tracked.js), so sentences that follow one another under the same heading are read
 * together as one block, up to about 400 words (a library passage is about 375). paras: [{ id, text, line, node }] in order.
 * Returns [{ id, ids, text, line }].
 */
export function modelBlocks(paras = []) {
  const out = [];
  let cur = null;
  const flush = () => { if (cur) out.push(cur); cur = null; };
  for (const p of paras) {
    const t = String(p.text || '').trim();
    if (!t) continue;
    const whole = words(t) >= 25 && splitSentences(t).length >= 2;
    if (whole) { flush(); out.push({ id: p.id, ids: [p.id], parts: [{ id: p.id, text: t }], text: t, line: p.line }); continue; }
    if (cur && (cur.line !== p.line || cur.node !== p.node || words(cur.text) >= 400)) flush();
    if (!cur) cur = { id: p.id, ids: [], parts: [], text: '', line: p.line, node: p.node };
    cur.ids.push(p.id);
    cur.parts.push({ id: p.id, text: t });
    cur.text = cur.text ? `${cur.text} ${t}` : t;
  }
  flush();
  return out.map(({ node, ...b }) => b);
}

/** The paragraphs of a whole text with their chapter lines, read the way "Check my document" reads it. */
export function paragraphsOfText(text = '') {
  const doc = newDoc(String(text || ''), { lines: true });
  const tree = outline(doc);
  const line = chaptersOf(doc, tree).of;
  const node = nodeKeys(tree);
  return doc.paras.map((p) => ({ id: p.id, text: p.t === undefined ? p.o : p.t, line: line.get(p.id) || '', node: node.get(p.id) || '' }))
    .filter((p) => p.text.trim() && !isHeading(p.text.trim()) && !p.text.trim().startsWith('|') && !mostlyArabic(p.text) && !['references', 'front'].includes(p.line));
}

/** The blocks of a whole text, each with its chapter line, read the way "Check my document" reads it. */
export function blocksOfText(text = '') {
  return modelBlocks(paragraphsOfText(text));
}

/**
 * What a rewrite cannot do for the author: the model's findings that need the author's own
 * words (a gap, a reason, a comparison, a meaning), read again on the rewritten text. The
 * Journal style lens never adds these, so they are listed after it, each with its paragraph.
 */
const OWN_WORDS = /^model:(intro-gap|disc-main|disc-compare|disc-explain|disc-describe|disc-list)/;
export function stillToWrite(text = '') {
  return writingModelFindings(paragraphsOfText(text)).filter((f) => OWN_WORDS.test(f.id));
}

const firstSentence = (t) => splitSentences(String(t || ''))[0] || String(t || '').slice(0, 160);

/**
 * The model's findings for "Check my document". paras: [{ id, text, line }], line being the
 * chapter line (introduction, literature, methods, results, discussion, conclusion, front).
 * Each finding has the shape of onecheck.js's: id, line, level, kind, en, ar, whyEn, whyAr,
 * quote, paraId. They are all "look": advice with the library's numbers, never a fix the app
 * makes for the author.
 */
export function writingModelFindings(paras = [], { kind = 'draft', title = '' } = {}) {
  const out = [];
  const blocks = modelBlocks(paras);
  const of = (line) => blocks.filter((p) => p.line === line && words(p.text) >= 25);
  const introOnly = of('introduction');
  const intro = [...introOnly, ...of('literature')];
  const disc = of('discussion');
  const results = of('results');
  // The words shown: the first real sentence of the block's first paragraph of six words or more, so the quote stands in one paragraph of the document.
  const at = (b) => { const all = b.parts || [b];
    const part = all.find((x) => words(x.text) >= 6 && /^[\p{Lu}\d"'(]/u.test(x.text)) || all.find((x) => words(x.text) >= 6) || all[0]; return { quote: firstSentence(part.text), paraId: part.id }; };
  // The sentence that carries a move (the aim, the gap...), where the finding is about that sentence.
  const atMove = (b, k) => {
    for (const part of b.parts || [b]) {
      const hit = splitSentences(part.text).find((x) => MOVES[k].test(x));
      if (hit) return { quote: hit, paraId: part.id };
    }
    return at(b);
  };
  const push = (id, p, en, ar, whyEn, whyAr, extra = {}) => out.push({ id: `model:${id}`, line: p.line === 'literature' && !extra.keepLine ? 'introduction' : p.line, level: 'look', kind: 'model', en, ar, whyEn: withoutMissing(whyEn), whyAr: withoutMissing(whyAr), ...at(p), ...Object.fromEntries(Object.entries(extra).filter(([k]) => k !== 'keepLine')) });
  const D = NORMS.discussion || {};
  const I = NORMS.introduction || {};

  // Introduction: problem -> gap -> aim. A proposal states its aim in its own objectives part.
  if (intro.length >= 2) {
    const shapes = intro.map((p) => paragraphShape(p.text));
    const gap = shapes.findIndex((s) => s.moves.gap);
    const aim = shapes.findIndex((s) => s.moves.aim);
    if (gap < 0) {
      push('intro-gap', (introOnly.length ? introOnly : intro)[(introOnly.length ? introOnly : intro).length - 1], 'The introduction does not say what is not yet known', 'لا تذكر المقدمة ما لم يُعرف بعد',
        `A reviewer looks for the gap your study fills ("little is known about…", "no study has…"). ${pc(I.gap)} of the introductions in the library name one.`,
        `يبحث المحكّم عن الفجوة التي تسدها دراستك ("لا يُعرف إلا القليل عن…"، "لم تتناول أي دراسة…"). ${pc(I.gap)} من مقدمات المكتبة تذكرها.`);
    }
    if (aim >= 0 && gap > aim) {
      push('intro-order', intro[aim], 'The aim comes before the gap', 'يأتي الهدف قبل الفجوة',
        `Papers in the library move from the problem to the gap and then to the aim (${pc(I.inOrderOfThoseWithAll)} of those with all three). Put the gap first, so the aim answers it. In a thesis, where the problem statement follows the objectives, this order can stay; the journal paper needs the gap first.`,
        `تنتقل أوراق المكتبة من المشكلة إلى الفجوة ثم إلى الهدف (${pc(I.inOrderOfThoseWithAll)} من التي تذكر الثلاثة). قدّم الفجوة ليجيب عنها الهدف. في الرسالة الجامعية، حيث تأتي مشكلة البحث بعد الأهداف، يمكن أن يبقى هذا الترتيب؛ أما ورقة المجلة فتحتاج الفجوة أولًا.`, atMove(intro[aim], 'aim'));
    }
    // A thesis states its aims in a chapter of their own, so only a paper's introduction is held to ending on the aim.
    const long = intro.reduce((n, b) => n + words(b.text), 0) > 2500;
    if (kind !== 'proposal' && !long && aim >= 0 && aim < intro.length - 2 && intro.length >= 4) {
      push('intro-aim-end', intro[aim], 'The aim is not where the introduction ends', 'الهدف ليس في نهاية المقدمة',
        `${pc(I.aimInLastPart)} of the library's introductions that state an aim put it in their last part, so the reader turns to the methods knowing the question.`,
        `${pc(I.aimInLastPart)} من مقدمات المكتبة التي تذكر الهدف تضعه في آخرها، فيصل القارئ إلى المنهجية وهو يعرف السؤال.`, atMove(intro[aim], 'aim'));
    }
  }

  // A literature review that goes one study after another (the writing guide's "not a citation dump").
  const lit = of('literature');
  if (lit.length >= 4) {
    const byStudy = lit.filter((b) => STUDY_OPENING.test(at(b).quote));
    if (byStudy.length / lit.length >= 0.4) {
      push('lit-by-study', byStudy[0], 'The literature review goes study by study', 'الدراسات السابقة معروضة دراسةً دراسة',
        `${byStudy.length} of its ${lit.length} paragraphs open on one study ("A study in…", "In a study by…"). Group the studies by topic: say what they show together, where they disagree, and the gap that leaves for your study.`,
        `${byStudy.length} من ${lit.length} فقرات تبدأ بدراسة واحدة ("دراسة في…"، "في دراسة…"). جمّع الدراسات حسب الموضوع: ماذا تُظهر معًا، وأين تختلف، وما الفجوة التي تتركها لدراستك.`, { keepLine: true });
    }
  }

  // Discussion: the main finding first; each paragraph interprets.
  if (disc.length) {
    const shapes = disc.map((p) => paragraphShape(p.text));
    if (!shapes[0].moves.main && !shapes.slice(0, 1).some((s) => s.moves.aim)) {
      push('disc-main', disc[0], 'The discussion does not open with your main finding', 'لا تبدأ المناقشة بنتيجتك الرئيسية',
        `${pc(D.opensWithMainFinding)} of the discussions in the library open with what the study found ("This study found…"). The reader then knows what the rest interprets.`,
        `${pc(D.opensWithMainFinding)} من مناقشات المكتبة تبدأ بما وجدته الدراسة ("وجدت هذه الدراسة…")، فيعرف القارئ ما يفسّره ما بعدها.`);
    }
    if (!shapes.some((s) => s.moves.compare)) {
      push('disc-compare', disc[0], 'The discussion never compares your results with other studies', 'لا تقارن المناقشة نتائجك بدراسات أخرى',
        `${pc(D.comparePassages)} of discussion passages in the library compare with earlier work ("consistent with…", "in contrast to…"). Say where yours agree and where they differ, with citations.`,
        `${pc(D.comparePassages)} من فقرات المناقشة في المكتبة تقارن بدراسات سابقة ("يتفق مع…"، "على خلاف…"). اذكر أين تتفق نتائجك وأين تختلف، مع الاستشهاد.`);
    }
    if (!shapes.some((s) => s.moves.explain)) {
      push('disc-explain', disc[0], 'The discussion does not explain why the results came out as they did', 'لا تفسر المناقشة سبب ظهور النتائج كما ظهرت',
        `Interpretation is what a reviewer reads a discussion for. ${pc(D.explainPassages)} of discussion passages in the library offer a reason ("this may reflect…", "one explanation is…").`,
        `التفسير هو ما يقرأ المحكّم المناقشة من أجله. ${pc(D.explainPassages)} من فقرات المناقشة في المكتبة تقدم سببًا ("قد يعكس هذا…"، "أحد التفسيرات…").`);
    }
    // Paragraphs that only describe: numbers with no reason, comparison or meaning. Four at most, the longest first.
    const only = disc.map((p, k) => ({ p, s: shapes[k] })).filter(({ s }) => s.describeOnly && s.sentences >= 2)
      .sort((a, b) => b.p.text.length - a.p.text.length).slice(0, 4);
    for (const { p } of only) {
      push(`disc-describe:${p.id}`, p, 'A discussion paragraph that reports without interpreting', 'فقرة في المناقشة تصف ولا تفسر',
        `It gives numbers but no reason, comparison or meaning, so it reads as results again. Only ${pc(D.describeOnlyPassages)} of discussion passages in the library do this. Add why it may have happened and how it compares with other studies.`,
        `تذكر أرقامًا بلا سبب ولا مقارنة ولا دلالة، فتبدو تكرارًا للنتائج. ${pc(D.describeOnlyPassages)} فقط من فقرات المناقشة في المكتبة كذلك. أضف لماذا قد يكون حدث ذلك وكيف يقارن بدراسات أخرى.`);
    }
    // Paragraphs that line results up with other studies but never say why they agree or differ.
    const ratio = D.comparePassages ? Math.round((100 * (D.explainAndCompare || 0)) / D.comparePassages) : null;
    const listOnly = disc.map((p, k) => ({ p, s: shapes[k] })).filter(({ s }) => s.moves.compare && !s.moves.explain && !s.moves.imply && s.sentences >= 2 && words(s.opens + s.closes) >= 30)
      .sort((a, b) => b.p.text.length - a.p.text.length).slice(0, 3);
    for (const { p } of listOnly) {
      push(`disc-list:${p.id}`, p, 'A paragraph compares with other studies but does not explain', 'فقرة تقارن بدراسات أخرى ولا تفسر',
        `It lines your result up with other studies without saying why they agree or differ (setting, sample, measure, time). The value is in that reason.${ratio != null ? ` In the library, ${ratio}% of discussion passages that compare also explain.` : ''}`,
        `تضع نتيجتك بجانب دراسات أخرى دون أن تقول لماذا تتفق أو تختلف (المكان، العينة، أداة القياس، الزمن). القيمة في هذا السبب.${ratio != null ? ` في المكتبة ${ratio}% من فقرات المناقشة التي تقارن تفسر أيضًا.` : ''}`);
    }
    // A paragraph that opens on a number or a table instead of its point.
    const data = disc.filter((p, k) => shapes[k].dataFirst).slice(0, 2);
    for (const p of data) {
      push(`disc-open:${p.id}`, p, 'A paragraph opens with a number, not its point', 'فقرة تبدأ برقم لا بفكرتها',
        `In the library only ${pc(sec('discussion').paragraphOpen?.dataFirst)} of discussion paragraphs open with a number or a table. Open with the point the number supports.`,
        `في المكتبة ${pc(sec('discussion').paragraphOpen?.dataFirst)} فقط من فقرات المناقشة تبدأ برقم أو جدول. ابدأ بالفكرة التي يدعمها الرقم.`);
    }
  }

  // Results that discuss: comparison with cited studies belongs to the discussion.
  const discussing = results.filter((p) => { const s = paragraphShape(p.text); return s.moves.compare && cited(p.text); }).slice(0, 2);
  for (const p of discussing) {
    push(`results-discuss:${p.id}`, p, 'A results paragraph compares with other studies', 'فقرة في النتائج تقارن بدراسات أخرى',
      `Results report what this study found; the comparison with other studies reads better in the discussion. In the library, ${pc(sec('results').passagesWithMove?.compare)} of results passages compare, against ${pc(sec('discussion').passagesWithMove?.compare)} in discussions.`,
      `تعرض النتائج ما وجدته هذه الدراسة؛ والمقارنة بالدراسات الأخرى مكانها المناقشة. في المكتبة ${pc(sec('results').passagesWithMove?.compare)} من فقرات النتائج تقارن، مقابل ${pc(sec('discussion').passagesWithMove?.compare)} في المناقشات.`);
  }
  // Results that point to a table before saying what it shows ("Table 2 shows the characteristics…").
  const pointers = [];
  const anyOf = (line) => blocks.filter((p) => p.line === line && words(p.text) >= 8);
  for (const b of anyOf('results')) {
    for (const part of b.parts || [b]) {
      const hit = splitSentences(part.text).find((x) => TABLE_POINTER.test(x.trim()) && !/\d/.test(x.replace(/\b(?:table|figure|fig\.)\s*\d+/gi, '')));
      if (hit) { pointers.push({ b, quote: hit, paraId: part.id }); break; }
    }
  }
  if (pointers.length) {
    const p = pointers[0];
    push(`results-pointer:${p.paraId}`, p.b, 'A sentence points to a table without its finding', 'جملة تحيل إلى جدول دون أن تذكر نتيجته',
      `${pointers.length === 1 ? 'This sentence says' : `${pointers.length} sentences say`} what a table holds, not what it found. Lead with the finding, with its number, and put the table in brackets after it ("Most infants were under four months old (Table 2)").`,
      `${pointers.length === 1 ? 'تقول هذه الجملة' : `تقول ${pointers.length} جمل`} ما يحتويه الجدول لا ما وجده. ابدأ بالنتيجة مع رقمها، وضع الجدول بين قوسين بعدها ("كان أغلب الرضع دون أربعة أشهر (جدول 2)").`, { quote: p.quote, paraId: p.paraId });
  }

  // A conclusion adds no new evidence or reference.
  const concl = anyOf('conclusion').find((b) => cited(b.text));
  if (concl) {
    push('conclusion-cites', concl, 'The conclusion cites a source', 'الخلاصة تستشهد بمصدر',
      'A conclusion answers the question from your own findings, with no new evidence or reference. Move the comparison with other studies to the discussion.',
      'تجيب الخلاصة عن سؤال البحث من نتائجك وحدها، دون دليل أو مرجع جديد. انقل المقارنة بالدراسات الأخرى إلى المناقشة.');
  }

  // A paragraph far longer than one message needs (100 to 200 words is the usual length). Real paragraphs only, not sentences read together.
  const long = blocks.filter((b) => (b.parts || [b]).length === 1 && ['introduction', 'discussion'].includes(b.line) && words(b.text) > 260)
    .sort((a, b) => words(b.text) - words(a.text)).slice(0, 2);
  for (const b of long) {
    push(`long:${b.id}`, b, `A paragraph of ${words(b.text)} words`, `فقرة من ${words(b.text)} كلمة`,
      'One paragraph carries one message, usually in 100 to 200 words. This one likely holds two: split it where the second point starts, and give each its own first sentence.',
      'تحمل الفقرة رسالة واحدة، عادة في 100 إلى 200 كلمة. هذه تحمل على الأرجح فكرتين: اقسمها حيث تبدأ الثانية، واجعل لكل منهما جملتها الأولى.');
  }

  // The title: one idea, words a search finds, no filler.
  const t = String(title || '').trim();
  const titleWhy = [];
  if (t) {
    if (/^(?:a|an)\s+(?:study|investigation|survey|analysis|assessment|evaluation)\s+(?:of|on|into)\b|^(?:observations|studies|notes)\s+on\b/i.test(t)) titleWhy.push(['it opens with words that add nothing ("A study of…"); put the most important word first', 'يبدأ بكلمات لا تضيف شيئًا ("دراسة عن…")؛ ضع الكلمة الأهم أولًا']);
    if (/\b(?:novel|new|improved|significant)\b/i.test(t)) titleWhy.push(['it claims "new" or "significant"; let the findings say so', 'يدّعي "جديد" أو "مهم"؛ دع النتائج تقول ذلك']);
    const abbr = (t.match(/\b[A-Z]{2,}[A-Za-z]*\b/g) || []).filter((a) => !/^(?:HIV|AIDS|COVID|WHO|UNICEF|DNA|RNA|USA|UK)$/.test(a) && a !== t.toUpperCase().trim());
    if (abbr.length && t !== t.toUpperCase()) titleWhy.push([`it uses ${abbr.slice(0, 2).join(', ')}; write the full term in a title`, `يستخدم ${abbr.slice(0, 2).join('، ')}؛ اكتب المصطلح كاملًا في العنوان`]);
    if (words(t) > 20) titleWhy.push([`it runs to ${words(t)} words; most journal titles stay under 15`, `يبلغ ${words(t)} كلمة؛ تبقى أغلب العناوين دون 15`]);
  }
  if (titleWhy.length) {
    out.push({ id: 'model:title', line: 'front', level: 'look', kind: 'model', en: 'The title could sell its one idea better', ar: 'يمكن للعنوان أن يعرض فكرته بوضوح أكبر',
      whyEn: `${cap(titleWhy.map((x) => x[0]).join('; '))}.`, whyAr: `${titleWhy.map((x) => x[1]).join('؛ ')}.`, quote: t });
  }
  return out;
}

/**
 * Reverse outline (the post's circle around the first and the last sentence of each paragraph):
 * each chapter read in the first and last sentences of its paragraphs, in order. A reader can see
 * at a glance whether the first sentences carry the argument. [{ line, items: [{ first, last }] }]
 */
export function reverseOutline(body = '', { lines = ['introduction', 'discussion', 'conclusion'], max = 12 } = {}) {
  const blocks = blocksOfText(body).filter((b) => words(b.text) >= 25 && lines.includes(b.line));
  return lines.map((line) => ({
    line,
    items: blocks.filter((b) => b.line === line).slice(0, max).map((b) => {
      // A citation left at the start of a sentence by the split ("[2].The terms…") belongs to the sentence before.
      const ss = splitSentences(b.text).map((x) => x.replace(/^\s*\[[\d,\s–-]+\]\.?\s*/, '')).filter((x) => words(x) >= 3);
      return { first: ss[0] || '', last: ss.length > 1 ? ss[ss.length - 1] : '' };
    }),
  })).filter((x) => x.items.length);
}

/**
 * The last test before Submit, as one "Before you submit" line: the four questions of the
 * post, each answered from the paper's own text by the same reading. good, warn or bad;
 * 'unchecked' when there is no discussion to read.
 */
export function journalTest(body = '') {
  const tagged = blocksOfText(body).filter((b) => words(b.text) >= 25);
  const disc = tagged.filter((p) => p.line === 'discussion');
  if (!tagged.length || !disc.length) {
    return { id: 'journal-test', en: 'The journal reader\'s test', ar: 'اختبار قارئ المجلة', state: 'unchecked', value: 'No discussion found to read', valueAr: 'لم يُعثر على مناقشة لقراءتها', questions: [] };
  }
  const intro = new Set(['introduction', 'literature']);
  const all = tagged.map((p) => ({ ...p, shape: paragraphShape(p.text) }));
  const anyMove = (lines, k) => all.some((p) => (lines.includes(p.line) || (lines.includes('introduction') && intro.has(p.line))) && p.shape.moves[k]);
  const ds = all.filter((p) => p.line === 'discussion');
  const describe = ds.filter((p) => p.shape.describeOnly).length;
  const share = Math.round((100 * describe) / ds.length);
  const libShare = NORMS.discussion?.describeOnlyPassages;
  const q = [
    { id: 'contribution', en: 'The real contribution is said', ar: 'الإضافة العلمية مذكورة', ok: anyMove(['introduction'], 'gap') && anyMove(['discussion', 'conclusion'], 'main'), hintEn: 'Name the gap in the introduction and say in the discussion what your finding adds to it.', hintAr: 'اذكر الفجوة في المقدمة وقل في المناقشة ماذا تضيف نتيجتك إليها.' },
    { id: 'answers', en: 'The results answer the question', ar: 'النتائج تجيب عن سؤال البحث', ok: anyMove(['introduction'], 'aim') && anyMove(['discussion', 'conclusion'], 'main'), hintEn: 'State the aim, and open the discussion with the finding that answers it.', hintAr: 'اذكر الهدف، وابدأ المناقشة بالنتيجة التي تجيب عنه.' },
    { id: 'reviewer', en: 'What a reviewer will object to is met', ar: 'ما قد يعترض عليه المحكّم مُجاب عنه', ok: anyMove(['discussion', 'conclusion'], 'limit'), hintEn: 'Name your limitations and how they bear on the conclusions, before a reviewer does.', hintAr: 'اذكر حدود دراستك وأثرها في الاستنتاجات قبل أن يذكرها المحكّم.' },
    { id: 'analysis', en: 'The discussion analyses, not only describes', ar: 'المناقشة تحلل ولا تكتفي بالوصف', ok: share <= Math.max(25, (libShare || 15) * 2) && anyMove(['discussion'], 'explain'), hintEn: `${describe} of ${ds.length} discussion paragraphs give numbers with no explanation or comparison${libShare != null ? ` (library: ${pc(libShare)} of passages)` : ''}.`, hintAr: `${describe} من ${ds.length} فقرات في المناقشة تذكر أرقامًا بلا تفسير أو مقارنة${libShare != null ? ` (المكتبة: ${pc(libShare)})` : ''}.` },
  ];
  const met = q.filter((x) => x.ok).length;
  return {
    id: 'journal-test', en: 'The journal reader\'s test', ar: 'اختبار قارئ المجلة',
    state: met === 4 ? 'good' : met >= 2 ? 'warn' : 'bad',
    value: `${met} of 4 met${met < 4 ? `: ${q.filter((x) => !x.ok).map((x) => x.en.toLowerCase()).join('; ')} not yet` : ''}`,
    valueAr: `تحقق ${met} من 4${met < 4 ? `؛ لم يتحقق بعد: ${q.filter((x) => !x.ok).map((x) => x.ar).join('، ')}` : ''}`,
    fix: q.filter((x) => !x.ok).map((x) => x.hintEn).join(' '),
    fixAr: q.filter((x) => !x.ok).map((x) => x.hintAr).join(' '),
    questions: q,
  };
}
