// After a paper is uploaded, Enhance and Publish show different work.
// Enhance is about the research itself (evidence, methods, results, wording);
// Publish is about getting it accepted (declarations, journal rules, references).
// Each pathway shows its own points first and keeps the other kind in a
// smaller, folded list, so nothing found is lost.

// Points that only matter when submitting to a journal.
const SUBMIT = (id) => (id.startsWith('ready-') && id !== 'ready-limitations') || id === 'abstract-long';
// Points about the research content itself.
const CONTENT = new Set(['design', 'objectives', 'sample', 'ci', 'analysis-plan', 'workplan', 'budget',
  'old-refs', 'few-refs', 'originality', 'ready-limitations']);

const order = { high: 0, medium: 1, low: 2 };
const bySeverity = (a, b) => (order[a.severity] ?? 3) - (order[b.severity] ?? 3);

/** Split the paper's gaps for a pathway: { main, side }, each sorted by severity. */
export function planFor(pathway, gaps = []) {
  const publish = pathway === 'publish';
  const main = [];
  const side = [];
  for (const g of gaps) {
    const other = publish ? CONTENT.has(g.id) : SUBMIT(g.id);
    (other ? side : main).push(g);
  }
  return { main: main.sort(bySeverity), side: side.sort(bySeverity) };
}

/** The pathway's own next steps after the upload: tools to open, in order. */
export function nextSteps(pathway, analysis = {}, gaps = []) {
  const has = (id) => gaps.some((g) => g.id === id);
  if (pathway === 'publish') {
    return [
      { id: 'go-journal', to: '/publishing?tab=journals', en: 'Find journals that fit your abstract', ar: 'ابحث عن مجلات تناسب ملخصك' },
      { id: 'go-letter', to: '/publishing?tab=manuscript', en: 'Write the cover letter and check journal rules', ar: 'اكتب خطاب التقديم وافحص قواعد المجلة' },
      { id: 'go-graphic', to: '/figures?tab=abstract', en: 'Make a graphical abstract', ar: 'اصنع ملخصًا مرئيًا' },
      { id: 'go-track', to: '/publishing?tab=tracker', en: 'Track the submission and reviewer comments', ar: 'تابع التقديم وتعليقات المراجعين' },
    ];
  }
  const proposal = analysis.kind === 'proposal';
  return [
    !has('old-refs') && !has('few-refs') && { id: 'go-newer', to: '/literature', en: 'Look for newer studies to cite', ar: 'ابحث عن دراسات أحدث للاستشهاد بها' },
    { id: 'go-claims', to: '/evidence', en: 'Check each claim against its source', ar: 'طابق كل ادعاء مع مصدره' },
    proposal
      ? { id: 'go-critique', to: '/proposal', en: 'Get a reviewer\'s critique of the proposal', ar: 'احصل على نقد مراجع للمقترح' }
      : { id: 'go-appraise', to: '/studio?tab=analysis', en: 'Appraise the methods as a reviewer would', ar: 'قيّم الطريقة كما يفعل المراجع' },
    { id: 'go-language', to: '/studio?tab=voice', en: 'Polish the language', ar: 'حسّن اللغة' },
    !has('originality') && { id: 'go-original', to: '/studio?tab=originality', en: 'Check originality', ar: 'افحص الأصالة' },
  ].filter(Boolean);
}
