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

const pc = (x) => (x == null ? '' : `${Math.round(x)}%`);
const sec = (id) => NORMS.sections?.[id] || {};

/** What each part of a paper does in the library's papers, in one or two sentences. */
export const SECTION_RULES = {
  introduction: () => `Move from the problem to what is not yet known (the gap) to the aim, and end on the aim. In the library, ${pc(NORMS.introduction?.gap)} of introductions name a gap and ${pc(NORMS.introduction?.aim)} state the aim; ${pc(NORMS.introduction?.aimInLastPart)} of those put the aim in the last part.`,
  methods: () => `Say what was done in the past tense, in the order it was done, with enough detail to repeat it. Sentences average ${sec('methods').meanSentenceWords || 'about 20'} words here.`,
  results: () => `Report, do not interpret: numbers with their measure (n, %, 95% CI, p). Leave comparison with other studies to the discussion (${pc(sec('results').passagesWithMove?.compare)} of the library's results passages compare, against ${pc(sec('discussion').passagesWithMove?.compare)} of its discussions).`,
  discussion: () => `Open with the main finding (${pc(NORMS.discussion?.opensWithMainFinding)} of the library's discussions do). Each paragraph: the finding, how it compares with other studies, why it may have happened, what it means. Only ${pc(NORMS.discussion?.describeOnlyPassages)} of their discussion passages give numbers with no explanation, comparison or implication. Name limitations, then what follows for practice or research.`,
  conclusion: () => 'Answer the question in one or two sentences, with no new results, and say what follows from it. Keep the caution of an observational design.',
  abstract: () => `Background, methods, results with the numbers, conclusion. The library's abstracts have a median of ${NORMS.abstract?.medianWords || 250} words.`,
};

/**
 * The model's brief for the text engine: the paragraph shape, the part's own rule and the cut,
 * in under 1,000 characters, so a rewrite carries it at no real cost.
 */
export function modelBrief(section = '', { rewrite = true } = {}) {
  const id = sectionId(section);
  const own = SECTION_RULES[id] ? SECTION_RULES[id]() : '';
  return [
    'Write the way Q1/Q2 journal papers do (from the app\'s library of published papers):',
    '- Each paragraph makes one point: its first sentence states the point, then the evidence, then what it means, and its last sentence concludes or links to the next paragraph or to earlier studies.',
    rewrite
      ? '- Interpretation is the value, but it must be the author\'s: never add a reason, comparison or source they did not write.'
      : '- Interpretation is the value: a paragraph should say why a result may have happened, not only what it was.',
    '- Cut any sentence the paragraph does not need; prefer a short, exact sentence to a long one.',
    ...(own ? [`- In this part: ${own}`] : []),
  ].join('\n');
}

/** The part of a paper a heading or a line id names. */
export function sectionId(name = '') {
  const s = String(name || '').toLowerCase();
  if (/abstract|summary|الملخص/.test(s)) return 'abstract';
  if (/introduc|background|literature|rationale|justification|problem|objective|المقدمة/.test(s)) return 'introduction';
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
 * together as one block, up to about 250 words. paras: [{ id, text, line, node }] in order.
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
    if (cur && (cur.line !== p.line || cur.node !== p.node || words(cur.text) >= 250)) flush();
    if (!cur) cur = { id: p.id, ids: [], parts: [], text: '', line: p.line, node: p.node };
    cur.ids.push(p.id);
    cur.parts.push({ id: p.id, text: t });
    cur.text = cur.text ? `${cur.text} ${t}` : t;
  }
  flush();
  return out.map(({ node, ...b }) => b);
}

/** The blocks of a whole text, each with its chapter line, read the way "Check my document" reads it. */
export function blocksOfText(text = '') {
  const doc = newDoc(String(text || ''), { lines: true });
  const tree = outline(doc);
  const line = chaptersOf(doc, tree).of;
  const node = nodeKeys(tree);
  const paras = doc.paras.map((p) => ({ id: p.id, text: p.t === undefined ? p.o : p.t, line: line.get(p.id) || '', node: node.get(p.id) || '' }))
    .filter((p) => p.text.trim() && !isHeading(p.text.trim()) && !p.text.trim().startsWith('|') && !mostlyArabic(p.text) && !['references', 'front'].includes(p.line));
  return modelBlocks(paras);
}

const firstSentence = (t) => splitSentences(String(t || ''))[0] || String(t || '').slice(0, 160);

/**
 * The model's findings for "Check my document". paras: [{ id, text, line }], line being the
 * chapter line (introduction, literature, methods, results, discussion, conclusion, front).
 * Each finding has the shape of onecheck.js's: id, line, level, kind, en, ar, whyEn, whyAr,
 * quote, paraId. They are all "look": advice with the library's numbers, never a fix the app
 * makes for the author.
 */
export function writingModelFindings(paras = [], { kind = 'draft' } = {}) {
  const out = [];
  const blocks = modelBlocks(paras);
  const of = (line) => blocks.filter((p) => p.line === line && words(p.text) >= 25);
  const introOnly = of('introduction');
  const intro = [...introOnly, ...of('literature')];
  const disc = of('discussion');
  const results = of('results');
  // The words shown: the first real sentence of the block's first paragraph of six words or more, so the quote stands in one paragraph of the document.
  const at = (b) => { const part = (b.parts || [b]).find((x) => words(x.text) >= 6) || (b.parts || [b])[0]; return { quote: firstSentence(part.text), paraId: part.id }; };
  const push = (id, p, en, ar, whyEn, whyAr, extra = {}) => out.push({ id: `model:${id}`, line: p.line === 'literature' ? 'introduction' : p.line, level: 'look', kind: 'model', en, ar, whyEn, whyAr, ...at(p), ...extra });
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
        `Papers in the library move from the problem to the gap and then to the aim (${pc(I.inOrderOfThoseWithAll)} of those with all three). Put the gap first, so the aim answers it.`,
        `تنتقل أوراق المكتبة من المشكلة إلى الفجوة ثم إلى الهدف (${pc(I.inOrderOfThoseWithAll)} من التي تذكر الثلاثة). قدّم الفجوة ليجيب عنها الهدف.`);
    }
    // A thesis states its aims in a chapter of their own, so only a paper's introduction is held to ending on the aim.
    const long = intro.reduce((n, b) => n + words(b.text), 0) > 2500;
    if (kind !== 'proposal' && !long && aim >= 0 && aim < intro.length - 2 && intro.length >= 4) {
      push('intro-aim-end', intro[aim], 'The aim is not where the introduction ends', 'الهدف ليس في نهاية المقدمة',
        `${pc(I.aimInLastPart)} of the library's introductions that state an aim put it in their last part, so the reader turns to the methods knowing the question.`,
        `${pc(I.aimInLastPart)} من مقدمات المكتبة التي تذكر الهدف تضعه في آخرها، فيصل القارئ إلى المنهجية وهو يعرف السؤال.`);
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
  return out;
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
