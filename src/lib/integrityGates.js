// Integrity gates: two stops where the user confirms, one by one, that the
// seven ways an AI-assisted thesis or paper most often goes wrong are not in
// the text. Stage 1 is before the thesis is downloaded as Word; stage 2 is
// before submission (Before you submit). Where the app already has a check
// for a failure mode, its result is shown next to it as a hint. The hint is
// never the decision: the user ticks each line, or marks it does not apply.
//
// Gold-set calibration (how often the checks miss a real problem, FNR, and
// raise a false one, FPR, on a set the user labels) is written here but
// switched off: testing is closed, so nothing here runs a counting test.
// Pure: no network and no storage here.

export const STAGES = {
  export: { en: 'Before you download the thesis', ar: 'قبل تنزيل الرسالة' },
  submit: { en: 'Before you submit', ar: 'قبل الإرسال' },
};

/** The seven failure modes. `stages` says where each is asked. */
export const FAILURE_MODES = [
  { id: 'results', stages: ['export', 'submit'],
    en: 'No invented results', ar: 'لا نتائج مختلقة',
    ask: 'Every number in the results and the abstract comes from your own analysis output.',
    askAr: 'كل رقم في النتائج والملخص مأخوذ من مخرجات تحليلك أنت.' },
  { id: 'citations', stages: ['export', 'submit'],
    en: 'No invented or broken citations', ar: 'لا استشهادات مختلقة أو معطوبة',
    ask: 'Every citation points to a reference in the list, and every reference is a real paper you have checked.',
    askAr: 'كل استشهاد يشير إلى مرجع في القائمة، وكل مرجع ورقة حقيقية تحققت منها.' },
  { id: 'claims', stages: ['export', 'submit'],
    en: 'No claim without its source', ar: 'لا ادعاء بلا مصدر',
    ask: 'Each fact from the literature is cited, and the cited paper says it.',
    askAr: 'كل معلومة من الأدبيات موثقة، والورقة المستشهد بها تقولها فعلًا.' },
  { id: 'overclaim', stages: ['export', 'submit'],
    en: 'No overclaiming', ar: 'لا مبالغة في الاستنتاج',
    ask: 'The conclusions do not claim more than the design allows (no cause from a cross-sectional study).',
    askAr: 'الاستنتاجات لا تدّعي أكثر مما يسمح به التصميم (لا سببية من دراسة مقطعية).' },
  { id: 'frame', stages: ['export', 'submit'],
    en: 'No drift from the question', ar: 'لا خروج عن سؤال البحث',
    ask: 'The conclusion answers the objectives you set, not a different question.',
    askAr: 'الخاتمة تجيب عن الأهداف التي وضعتها، لا عن سؤال آخر.' },
  { id: 'methods', stages: ['export', 'submit'],
    en: 'No methods you did not do', ar: 'لا طرق لم تقم بها',
    ask: 'The methods describe only what was actually done: sample size, sampling, tools, ethics approval, software.',
    askAr: 'الطرق تصف فقط ما تم فعلًا: حجم العينة، والمعاينة، والأدوات، والموافقة الأخلاقية، والبرنامج.' },
  { id: 'sources', stages: ['submit'],
    en: 'No retracted or unchecked sources', ar: 'لا مصادر مسحوبة أو غير مفحوصة',
    ask: 'No reference is retracted, and any preprint is named as one.',
    askAr: 'لا يوجد مرجع مسحوب، وأي نسخة أولية مذكورة على أنها كذلك.' },
];

export const modesFor = (stage) => FAILURE_MODES.filter((m) => m.stages.includes(stage));

const CAUSAL = /\b(caused?|causes|causing|leads? to|led to|results? in|resulted in|proves?|proven|due to|because of|determines?)\b/gi;
const OBSERVATIONAL = /\b(cross[-\s]?sectional|case[-\s]?control|cohort|observational|descriptive|survey|retrospective|record review)\b/i;

/** Causal words in conclusion-like text when the design is observational. */
export function overclaimHits(text) {
  const t = String(text || '');
  if (!OBSERVATIONAL.test(t)) return [];
  const tail = t.slice(Math.floor(t.length * 0.6));
  return [...new Set((tail.match(CAUSAL) || []).map((w) => w.toLowerCase()))];
}

const KEY = /\b[a-z]{5,}\b/g;
const STOP = new Set('about after among based between children could their there these those which while would within study studies using results findings conclusion objective objectives determine assess describe identify research'.split(' '));

/** Objective words that the conclusion never uses (a rough sign of drift, for the user to judge). */
export function frameGap(objectives, conclusion) {
  const want = [...new Set((String(objectives || '').toLowerCase().match(KEY) || []).filter((w) => !STOP.has(w)))];
  const have = String(conclusion || '').toLowerCase();
  if (!want.length || !have.trim()) return null;
  const missing = want.filter((w) => !have.includes(w.slice(0, 6)));
  return { want: want.length, missing: missing.slice(0, 8), share: 1 - missing.length / want.length };
}

/**
 * Hints from checks the app already ran. Input: { health (citationHealth result),
 * report (submitReport result), objectives, conclusion, fullText }. Each hint:
 * { tone: 'good'|'look'|'none', en, ar }. 'none' means no check covers it here.
 */
export function gateHints({ health = null, report = null, objectives = '', conclusion = '', fullText = '' } = {}) {
  const item = (id) => report?.items?.find((i) => i.id === id) || null;
  const h = {};
  const missing = health ? health.items.filter((i) => i.kind === 'missing').length : item('match')?.match?.missing?.length;
  h.citations = missing == null ? { tone: 'none', en: 'No reference list to compare yet.', ar: 'لا توجد قائمة مراجع للمقارنة بعد.' }
    : missing ? { tone: 'look', en: `${missing} citation${missing === 1 ? '' : 's'} with no reference in the list.`, ar: `${missing} استشهادًا بلا مرجع في القائمة.` }
      : { tone: 'good', en: 'Every citation has a reference in the list. That the references are real is what Verify references checks.', ar: 'لكل استشهاد مرجع في القائمة. أما أن المراجع حقيقية فهذا ما يفحصه التحقق من المراجع.' };
  const claims = health ? health.items.filter((i) => i.kind === 'claim').length : null;
  const trustClaims = item('trust-claims');
  h.claims = claims != null
    ? (claims ? { tone: 'look', en: `${claims} sentence${claims === 1 ? '' : 's'} state a figure or finding with no citation.`, ar: `${claims} جملة تذكر رقمًا أو نتيجة بلا استشهاد.` }
      : { tone: 'good', en: 'No uncited figures found outside the results. Whether each source says it is yours to check.', ar: 'لم تُوجد أرقام بلا استشهاد خارج النتائج. أما أن كل مصدر يقولها فعلًا فهذا عليك التحقق منه.' })
    : trustClaims ? { tone: trustClaims.state === 'good' ? 'good' : 'look', en: trustClaims.value, ar: trustClaims.valueAr || trustClaims.value }
      : { tone: 'none', en: 'No check covers this here.', ar: 'لا يوجد فحص يغطي هذا هنا.' };
  const over = overclaimHits(fullText);
  h.overclaim = !String(fullText).trim() ? { tone: 'none', en: 'No text yet.', ar: 'لا نص بعد.' }
    : over.length ? { tone: 'look', en: `Observational design with causal words near the end: ${over.join(', ')}.`, ar: `تصميم رصدي مع كلمات سببية قرب النهاية: ${over.join('، ')}.` }
      : { tone: 'good', en: 'No causal wording found next to an observational design.', ar: 'لم تُوجد صياغة سببية مع تصميم رصدي.' };
  const gap = frameGap(objectives, conclusion);
  h.frame = !gap ? { tone: 'none', en: 'Write the objectives and the conclusion, and the app compares their words.', ar: 'اكتب الأهداف والخاتمة، فيقارن التطبيق كلماتهما.' }
    : gap.missing.length > gap.want / 2 ? { tone: 'look', en: `The conclusion never uses these objective words: ${gap.missing.join(', ')}.`, ar: `الخاتمة لا تستخدم كلمات الأهداف هذه: ${gap.missing.join('، ')}.` }
      : { tone: 'good', en: 'The conclusion uses most of the objectives\' words. Whether it answers them is yours to judge.', ar: 'الخاتمة تستخدم معظم كلمات الأهداف. أما أنها تجيب عنها فهذا حكمك أنت.' };
  const retracted = health ? health.items.filter((i) => i.kind === 'retracted').length : null;
  const trustRetr = item('trust-retractions');
  h.sources = retracted != null
    ? (retracted ? { tone: 'look', en: `${retracted} reference${retracted === 1 ? '' : 's'} marked retracted in your Library.`, ar: `${retracted} مرجعًا عليه علامة سحب في مكتبتك.` }
      : { tone: 'good', en: 'None of the references linked to your Library is marked retracted.', ar: 'لا يوجد مرجع مرتبط بمكتبتك عليه علامة سحب.' })
    : trustRetr ? { tone: trustRetr.state === 'good' ? 'good' : 'look', en: trustRetr.value, ar: trustRetr.valueAr || trustRetr.value }
      : { tone: 'none', en: 'Run the retraction check in the Library.', ar: 'شغّل فحص السحب في المكتبة.' };
  h.results = { tone: 'none', en: 'Compare each number with your analysis output; the Analysis page keeps it.', ar: 'قارن كل رقم بمخرجات تحليلك؛ صفحة التحليل تحتفظ بها.' };
  h.methods = { tone: 'none', en: 'Only you know what was done. Read the methods once more with that in mind.', ar: 'وحدك تعرف ما الذي تم. اقرأ الطرق مرة أخرى بهذا في ذهنك.' };
  return h;
}

/** Where the gate stands: every mode for the stage confirmed or marked not applicable. */
export function gateState(stage, answers = {}) {
  const modes = modesFor(stage);
  const done = modes.filter((m) => answers[m.id] === 'ok' || answers[m.id] === 'na').length;
  return { total: modes.length, done, open: done < modes.length };
}

// ---- Gold-set calibration: switched off while testing is closed ----

/** Off while testing is closed. Turning it on is a separate decision. */
export const CALIBRATION_ENABLED = false;

/**
 * FNR and FPR of a check against a labelled set: each case is
 * { flagged: did the check raise it, real: did the user label it a real problem }.
 * Null rates when the set has no real (or no clean) cases.
 */
export function calibration(cases = []) {
  const tp = cases.filter((c) => c.flagged && c.real).length;
  const fn = cases.filter((c) => !c.flagged && c.real).length;
  const fp = cases.filter((c) => c.flagged && !c.real).length;
  const tn = cases.filter((c) => !c.flagged && !c.real).length;
  return {
    n: cases.length, tp, fn, fp, tn,
    fnr: tp + fn ? fn / (tp + fn) : null,
    fpr: fp + tn ? fp / (fp + tn) : null,
  };
}

/** The objectives and the conclusion of a text, as well as they can be found, for the drift hint. */
export function framePieces(text) {
  const t = String(text || '');
  const lines = t.split(/\n+/);
  const objectives = lines.filter((l) => /\b(objectives?|aims?|we aimed|this study aim(?:s|ed)|to determine|to assess)\b|أهداف|هدف/i.test(l)).join(' ').slice(0, 2000);
  const at = t.search(/^\s*#*\s*(?:\d+(?:\.\d+)*\.?\s*)?(conclusions?|conclusion and recommendations)\b/im);
  const conclusion = at >= 0 ? t.slice(at, at + 3000) : t.slice(Math.floor(t.length * 0.85));
  return { objectives, conclusion };
}
