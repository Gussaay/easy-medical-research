// Guided three-pass reading (Musa's package, C1), with no generated text:
// every check question and every flashcard is made from the paper's own
// sentences, and every answer jumps back to its place in the paper.

/** Labels that structured abstracts use, mapped to one plain name. */
const LABELS = [
  ['background', /^(background|introduction|context|rationale)s?\b/i],
  ['objective', /^(objectives?|aims?|purpose|goals?)\b/i],
  ['methods', /^(methods?|design|setting|participants|patients|materials and methods|study design|interventions?|main outcome measures?)\b/i],
  ['results', /^(results?|findings|main results)\b/i],
  ['conclusions', /^(conclusions?|interpretation|implications|discussion)\b/i],
];

const clean = (t) => String(t || '').replace(/\s+/g, ' ').trim();

/**
 * The text split into sentences, each with its page, its place in the list
 * and the abstract section it sits under (when the abstract is labelled).
 */
export function sentencesOf(pages = []) {
  const out = [];
  let section = '';
  (Array.isArray(pages) ? pages : [pages]).forEach((pageText, page) => {
    // PubMed and Europe PMC join labelled parts on one line ("... BACKGROUND: ... RESULTS: ..."),
    // so a label that follows a sentence end starts a new line here.
    const text = String(pageText || '').replace(/\r/g, '')
      .replace(/([.!?)])\s+(?=(?:[A-Z]{3,}(?: (?:AND|[A-Z]{3,}))*|Background|Introduction|Objectives?|Aims?|Purpose|Methods?|Design|Setting|Participants|Results?|Findings|Conclusions?|Interpretation)\s*:\s)/g, '$1\n');
    // A label on its own, or at the start of a line, opens a section ("RESULTS:" or "Results.").
    const pieces = text.split(/\n+/);
    for (const raw of pieces) {
      let line = clean(raw);
      if (!line) continue;
      const head = line.match(/^([A-Z][A-Za-z ]{2,40}?)\s*[:.]\s+/);
      if (head) {
        const hit = LABELS.find(([, re]) => re.test(head[1]));
        if (hit) { section = hit[0]; line = line.slice(head[0].length); }
      } else {
        const alone = LABELS.find(([, re]) => re.test(line) && line.length < 40);
        if (alone) { section = alone[0]; continue; }
      }
      for (const s of splitLine(line)) {
        if (s.length < 25) continue;
        out.push({ i: out.length, page, section, text: s });
      }
    }
  });
  return out;
}

/** Splits a line into sentences without breaking "et al.", "e.g.", "vs." or decimals like 0.05. */
function splitLine(line) {
  const guarded = line
    .replace(/\b(et al|e\.g|i\.e|vs|approx|Fig|Figs|No|ref|Ref|Dr)\./g, (m) => m.replace(/\./g, '§'))
    .replace(/(\d)\.(\d)/g, '$1§$2');
  return guarded
    .split(/(?<=[.!?])\s+(?=[A-Z(“"0-9])/)
    .map((s) => s.replace(/§/g, '.').trim())
    .filter(Boolean);
}

// A number worth asking about: percentages, ratios with intervals, p values, counts of children.
const NUMBER = /(\d+(?:\.\d+)?\s?%|\b(?:OR|RR|HR|aOR|aRR|MD|SMD)\s?[=:]?\s?\d+(?:\.\d+)?|\bp\s?[<=>≤]\s?0?\.\d+|\bn\s?=\s?\d[\d,]*|\b\d[\d,]{1,}(?:\.\d+)?\b)/i;

/**
 * True for text that is not a sentence of the paper: a contents line
 * ("5.2 Recommendations ...... 31"), a reference ("Smith J. (2019). ... doi:"),
 * a link, or a page header or footer ("| P a g e", "Page 3 of 40").
 */
export function isJunkSentence(text) {
  const t = String(text || '');
  if (/\.{3,}|…{2,}|(?:\.\s){3,}/.test(t)) return true; // dot leaders in a contents list
  if (/^\s*\d+(?:\.\d+)*\.?\s+\S.{0,80}?\s\d{1,3}\s*$/.test(t)) return true; // numbered heading ending in a page number
  if (/\bdoi\s*[:.]|\b10\.\d{4,9}\/|https?:\/\/|www\./i.test(t)) return true;
  if (/P\s?a\s?g\s?e\b/.test(t) && /\|/.test(t)) return true;
  if (/\bPage\s+\d+\s+(?:of|\/)\s+\d+/i.test(t)) return true;
  // APA-style reference: "Surname, A. B., Surname, C. (2019)." near the start.
  if (/^[A-Z][A-Za-z'’-]+,\s(?:[A-Z]\.\s?){1,3}.{0,200}?\((?:19|20)\d{2}[a-z]?\)\./.test(t)) return true;
  if (/^[A-Z][A-Za-z'’-]+\s(?:[A-Z]{1,3}|[A-Z]\.){1,2}[,.]\s.{0,200}?\b(?:19|20)\d{2};\s?\d+/.test(t)) return true; // Vancouver
  return false;
}

/**
 * Up to `count` fill-in questions from the paper's own sentences. Each hides one
 * number from a Results or Conclusions sentence (or any sentence with a number
 * when the abstract is not labelled). The answer is the exact hidden text.
 */
export function checkQuestions(sentences = [], count = 5) {
  const ranked = sentences
    .map((s) => ({ s, m: s.text.match(NUMBER) }))
    .filter(({ m, s }) => m && !/^\d{4}$/.test(m[0].trim()) && s.text.length <= 400 && !isJunkSentence(s.text))
    .sort((a, b) => weight(b.s) - weight(a.s) || a.s.i - b.s.i);
  const picked = [];
  // Spread the questions through the paper rather than taking five neighbours.
  const step = Math.max(1, Math.floor(ranked.length / count));
  for (let k = 0; k < ranked.length && picked.length < count; k += step) picked.push(ranked[k]);
  for (const r of ranked) { if (picked.length >= count) break; if (!picked.includes(r)) picked.push(r); }
  return picked
    .sort((a, b) => a.s.i - b.s.i)
    .map(({ s, m }) => ({
      id: `q${s.i}`,
      sentence: s.i,
      page: s.page,
      section: s.section,
      before: s.text.slice(0, m.index),
      answer: m[0].trim(),
      after: s.text.slice(m.index + m[0].length),
      text: s.text,
    }));
}

const weight = (s) => ({ results: 3, conclusions: 2, methods: 1 }[s.section] || 0);

const flat = (t) => String(t || '').toLowerCase().replace(/[\s,]/g, '').replace(/·/g, '.');

/** True when what the reader typed is the hidden text (spaces, commas and a leading zero do not count). */
export function isRightAnswer(typed, answer) {
  const a = flat(answer).replace(/^0(?=\.)/, '');
  const t = flat(typed).replace(/^0(?=\.)/, '');
  if (!t) return false;
  if (t === a) return true;
  // "45" for "45%" counts; "45" for "4.5" does not.
  return a.endsWith('%') && t === a.slice(0, -1);
}

/**
 * Flashcards from the reader's own highlights: each card's back is the exact
 * quote and its place. With no highlights yet, the abstract's labelled Results
 * and Conclusions sentences are offered as starting cards.
 */
export function flashcards(sentences = [], highlights = []) {
  const byIndex = new Map(sentences.map((s) => [s.i, s]));
  const chosen = highlights.length
    ? highlights.map((i) => byIndex.get(i)).filter(Boolean)
    : sentences.filter((s) => (s.section === 'results' || s.section === 'conclusions') && !isJunkSentence(s.text)).slice(0, 6);
  return chosen.map((s) => ({
    id: `c${s.i}`, sentence: s.i, page: s.page, section: s.section || 'text', quote: s.text, starter: !highlights.length,
  }));
}

/** The three passes and the prompts the reader answers in their own words (Keshav's method). */
export const PASSES = [
  {
    id: 1,
    en: 'First look (5 to 10 minutes)',
    ar: 'النظرة الأولى (5 إلى 10 دقائق)',
    howEn: 'Read the title, the abstract, the headings and the conclusions only. Then answer the five Cs in a few words each.',
    howAr: 'اقرأ العنوان والملخص والعناوين الفرعية والخلاصة فقط. ثم أجب عن الأسئلة الخمسة بكلمات قليلة لكل منها.',
    prompts: [
      ['category', 'Category: what kind of paper is it (trial, cohort, review, guideline)?', 'النوع: ما نوع هذه الورقة (تجربة، دراسة أترابية، مراجعة، دليل)؟'],
      ['context', 'Context: which earlier work or question does it build on?', 'السياق: على أي عمل أو سؤال سابق تُبنى؟'],
      ['correctness', 'Correctness: do its starting assumptions look sound?', 'الصحة: هل تبدو افتراضاتها الأولى سليمة؟'],
      ['contributions', 'Contributions: what does it claim to add?', 'الإضافة: ماذا تقول إنها تضيف؟'],
      ['clarity', 'Clarity: is it clearly written? Is it worth reading further?', 'الوضوح: هل هي مكتوبة بوضوح؟ وهل تستحق قراءة أعمق؟'],
    ],
  },
  {
    id: 2,
    en: 'Read the content (up to an hour)',
    ar: 'قراءة المحتوى (حتى ساعة)',
    howEn: 'Read it through, skipping proofs and fine detail. Look hard at tables and figures. Tap sentences worth keeping: they become your flashcards.',
    howAr: 'اقرأها كاملة متجاوزًا التفاصيل الدقيقة. تأمل الجداول والأشكال جيدًا. اضغط على الجمل التي تستحق الحفظ: تصبح بطاقاتك.',
    prompts: [
      ['points', 'The main points, in your own words', 'النقاط الرئيسية بكلماتك أنت'],
      ['tables', 'What the main table or figure shows', 'ما يُظهره الجدول أو الشكل الرئيسي'],
      ['toread', 'References you want to read next', 'مراجع تريد قراءتها بعد ذلك'],
    ],
  },
  {
    id: 3,
    en: 'Rebuild it (for papers you will cite or review)',
    ar: 'إعادة البناء (للأوراق التي ستستشهد بها أو تراجعها)',
    howEn: 'Imagine doing the study yourself with the same aim. Compare your version with theirs.',
    howAr: 'تخيّل أنك تجري الدراسة بنفسك للهدف نفسه. قارن نسختك بنسختهم.',
    prompts: [
      ['assumptions', 'Hidden assumptions', 'افتراضات غير معلنة'],
      ['weaknesses', 'Weak points in the design or analysis', 'نقاط ضعف في التصميم أو التحليل'],
      ['sudan', 'Would it hold for children in Sudan? Why or why not?', 'هل تنطبق على الأطفال في السودان؟ لماذا؟'],
    ],
  },
];

/** How far the reader has got: passes with every prompt answered, out of three. */
export function passesDone(entry = {}) {
  return PASSES.filter((p) => p.prompts.every(([id]) => clean(entry?.answers?.[id]).length >= 2)).length;
}
