// From an idea to a full proposal (24 Dec 2026: "make all functions interlinked, meaning each step
// leads to the next one with output, ending in full research proposal documents").
// One chain of short steps. Each step starts filled in from what the steps before it saved, and its
// own output goes on to the next; the last step is the proposal document itself.
//
// The chain lives inside the project's proposal (proposal.chain), so there is one proposal, not two:
// the section editor, the data form, the supervisor pack and the figures all read the same record.
//   chain.f     what each field holds, { field: value }
//   chain.auto  what the app filled in, { field: value }. A field that still holds it follows the
//               steps before it; a field you changed is yours and is never overwritten.
//   chain.ok    { step: fingerprint of what it was built on }, set when you confirm the step
//   chain.made  { section: text the steps wrote into the proposal }, by the same rule as auto
// Nothing here calls an AI or invents a fact: a blank only you can fill stays in [square brackets].
import { DEFAULT_PHASES, TEMPLATES, assembleDocument, buildTimeline } from './proposal.js';

const str = (v) => (v === false ? '' : String(v ?? '').trim());
const list = (v) => (Array.isArray(v) ? v : []);
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const stop = (s) => { const t = str(s); return !t || /[.!?؟]$/.test(t) ? t : `${t}.`; };
/** A phrase in the middle of a sentence: no full stop, and no capital unless it is a name or a short form. */
const mid = (s) => { const t = str(s).replace(/[.!?؟]+$/, ''); return /^[A-Z][a-z]+(\s|$|-)/.test(t) && !/^(Sudan|Egypt|Arab|Africa|Khartoum|Cairo)/.test(t) ? t[0].toLowerCase() + t.slice(1) : t; };
const cap = (s) => { const t = str(s); return t ? t[0].toUpperCase() + t.slice(1) : t; };
const cut = (s, max = 110) => { const t = str(s).replace(/\s+/g, ' '); return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t; };
const print = (v) => { const t = JSON.stringify(v ?? null); let h = 5381; for (let i = 0; i < t.length; i += 1) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0; return `${t.length}.${h.toString(36)}`; };

// ---------- the steps ----------

const s = (id, stage, en, ar, say, sayAr) => ({ id, stage, en, ar, say, sayAr });
const IDEA = s('idea', 'question', 'Your idea', 'فكرتك', 'Say it in your own words. The next step turns it into a question.', 'اكتبها بكلماتك. الخطوة التالية تحولها إلى سؤال.');
const QUESTION = s('question', 'question', 'The question', 'السؤال', 'One question you can answer. The search, the objectives and the analysis are all built from it.', 'سؤال واحد يمكن الإجابة عنه. منه يُبنى البحث والأهداف والتحليل.');
const KNOWN = s('known', 'known', 'What is known', 'ما هو معروف', 'Search with your question and keep the papers that matter. They become your literature review and references.', 'ابحث بسؤالك واحتفظ بالأوراق المهمة. تصبح مراجعة الأدبيات وقائمة المراجع.');
const GAP = s('gap', 'known', 'The gap', 'الفجوة', 'What your papers do not answer. Your objectives fill it.', 'ما لا تجيب عنه أوراقك. أهدافك تسدّه.');
const AIMS = s('aims', 'proposal', 'Objectives', 'الأهداف', 'What the study will do about the gap, one measurable line each.', 'ما ستفعله الدراسة تجاه الفجوة، سطر قابل للقياس لكل هدف.');
const PLAN = s('plan', 'proposal', 'Ethics, time and budget', 'الأخلاقيات والوقت والميزانية', 'What a committee asks for before it says yes.', 'ما تطلبه اللجنة قبل الموافقة.');
const DOC = s('document', 'proposal', 'The full proposal', 'المقترح الكامل', 'Everything above, as one document.', 'كل ما سبق في مستند واحد.');

const DATA_STEPS = [IDEA, QUESTION, KNOWN, GAP, AIMS,
  s('design', 'proposal', 'Design and participants', 'التصميم والمشاركون', 'How you will answer the question, where, and with whom. The sample size follows the design.', 'كيف ستجيب عن السؤال، وأين، ومع من. حجم العينة يتبع التصميم.'),
  s('sample', 'proposal', 'Sample size', 'حجم العينة', 'The calculator is set to your design. Put in numbers from your papers.', 'الحاسبة مضبوطة على تصميمك. أدخل أرقامًا من أوراقك.'),
  s('measures', 'proposal', 'Variables and analysis', 'المتغيرات والتحليل', 'What you will record. It becomes your data form after approval.', 'ما ستسجله. يصبح نموذج البيانات بعد الموافقة.'),
  PLAN, DOC];
const REVIEW_STEPS = [IDEA, QUESTION, KNOWN, GAP, AIMS,
  s('criteria', 'proposal', 'Which studies count', 'أي الدراسات تُقبل', 'The rules every record is screened against.', 'القواعد التي يُفرز بها كل سجل.'),
  s('search', 'proposal', 'Search and selection', 'البحث والاختيار', 'Where you will look, with which words, and who screens.', 'أين ستبحث، وبأي كلمات، ومن يفرز.'),
  s('synth', 'proposal', 'Bias and synthesis', 'التحيز والدمج', 'How each study is judged and how the results are put together.', 'كيف تُقيَّم كل دراسة وكيف تُجمع النتائج.'),
  PLAN, DOC];

export const isReview = (p) => p?.templateId === 'sr';
export const stepsOf = (p) => (isReview(p) ? REVIEW_STEPS : DATA_STEPS);
export const stepById = (p, id) => stepsOf(p).find((x) => x.id === id) || null;

// ---------- designs ----------

const d = (id, en, ar, calc, guide, say) => ({ id, en, ar, calc, guide, say });
export const DESIGNS = [
  d('cross', 'Cross-sectional study', 'دراسة مقطعية', 'prevalence', 'STROBE', 'Measures everyone once. Good for how common something is and what goes with it.'),
  d('casecontrol', 'Case-control study', 'دراسة الحالات والشواهد', 'proportions', 'STROBE', 'Starts from people with and without the outcome and looks back. Good for a rare outcome.'),
  d('cohort', 'Cohort study', 'دراسة أترابية', 'proportions', 'STROBE', 'Follows people with and without the exposure. Shows what came first.'),
  d('rct', 'Randomised controlled trial', 'تجربة عشوائية مضبوطة', 'proportions', 'CONSORT', 'Chance decides who gets what. The strongest answer to whether something works.'),
  d('beforeafter', 'Before-and-after study', 'دراسة قبل وبعد', 'proportions', 'TREND', 'Measures the same place before and after a change. Weaker than a trial, often the only one possible.'),
  d('diagnostic', 'Diagnostic accuracy study', 'دراسة دقة التشخيص', 'diagnostic', 'STARD', 'Compares a test with a reference standard in the same people.'),
  d('qualitative', 'Qualitative study', 'دراسة نوعية', '', 'COREQ', 'Interviews or groups, to understand experience and reasons.'),
];
export const designById = (id) => DESIGNS.find((x) => x.id === id) || null;

/** The design the question points to, with the reason in words. A suggestion: you choose. */
export function suggestDesign(f = {}) {
  const text = `${str(f.question)} ${str(f.idea)} ${str(f.I)} ${str(f.O)}`.toLowerCase();
  if (/sensitivity|specificity|accura|diagnos(e|tic)|screening test/.test(text)) return { id: 'diagnostic', why: 'your question is about how well a test finds a condition' };
  if (/experience|perception|perceive|barrier|attitude|why do|views of/.test(text)) return { id: 'qualitative', why: 'your question asks about experience or reasons' };
  if (!str(f.I)) return { id: 'cross', why: 'your question has no intervention or exposure, so it asks how common something is' };
  if (/risk factor|associat|factors|related to|determinant|predict/.test(text)) return { id: 'cross', why: 'your question asks what goes with the outcome' };
  if (/effect|does |reduce|improve|shorten|prevent|supplement|treat|therapy|training|intervention|versus|compared/.test(text)) return { id: 'rct', why: 'your question asks whether something works' };
  return { id: 'cohort', why: 'your question compares people with and without an exposure' };
}

// ---------- what each step starts with ----------

/** The question, from its four parts. */
export function questionFrom({ P, I, C, O } = {}) {
  if (!str(P) || !str(O)) return '';
  if (!str(I)) return `What is the ${mid(O).replace(/^the /, '')} among ${mid(P)}?`;
  return `Among ${mid(P)}, does ${mid(I)}${str(C) ? `, compared with ${mid(C)},` : ''} change ${mid(O)}?`;
}
export function titleFrom({ P, I, O } = {}) {
  if (!str(P) || !str(O)) return '';
  return str(I) ? `${cap(mid(I))} and ${mid(O)} among ${mid(P)}` : `${cap(mid(O))} among ${mid(P)}`;
}
const JOIN = /[,;/]|\bor\b|\band\b/i;
const SKIP = /^(a|an|the|of|in|on|with|for|to|from|under|over|among|between|aged?|who|have|has|had|no|not|than|their|at|by|or|and|years?|months?)$/i;
/** The words the databases are searched with. Each part of the question becomes one bracket. */
export function searchFrom({ P, I, O } = {}) {
  const part = (v) => str(v).split(JOIN)[0].split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}-]/gu, '')).filter((w) => w && !SKIP.test(w)).slice(0, 4).join(' ');
  return [I, O, P].map(part).filter(Boolean).map((x) => `(${x})`).join(' AND ');
}
const CHILD = /child|infant|neonat|newborn|under[- ]?five|toddler|adolesc|paediatric|pediatric|طفل|أطفال|رضيع|رضع|مواليد/i;
export const aboutChildren = (f = {}) => CHILD.test(`${str(f.P)} ${str(f.question)}`);
export const isTrial = (f = {}) => f.design === 'rct' || f.design === 'beforeafter';

const v = (name, role, type, how = '') => ({ name, role, type, how });
export const VAR_ROLES = [['outcome', 'Outcome', 'النتيجة'], ['exposure', 'Exposure or treatment', 'التعرض أو العلاج'], ['confounder', 'May confuse the result', 'قد يشوش النتيجة'], ['background', 'Background', 'بيانات أساسية']];
export const VAR_TYPES = [['number', 'Number', 'رقم'], ['yesno', 'Yes / No', 'نعم / لا'], ['choice', 'Choice', 'اختيار'], ['date', 'Date', 'تاريخ'], ['text', 'Text', 'نص']];
/** An outcome with an amount in its name is a number; anything else starts as yes or no. */
const typeOf = (name) => (/duration|length|score|level|weight|height|count|number|age\b|days|hours|mean|time|concentration|z-?score|rate of growth|gain/i.test(name) ? 'number' : 'yesno');

function analysisFrom(f) {
  const vars = list(f.vars).filter((x) => str(x.name));
  const outcome = vars.find((x) => x.role === 'outcome');
  const exposure = vars.find((x) => x.role === 'exposure');
  const others = vars.filter((x) => x.role === 'confounder').map((x) => mid(x.name));
  if (f.design === 'qualitative') return 'Interviews will be recorded, transcribed and read more than once. Two people will code them separately, agree on the codes, and group them into themes. Quotations will be given under each theme without names.';
  if (!outcome) return '';
  const number = outcome.type === 'number';
  const out = [`Numbers will be described with the mean and standard deviation, or the median and interquartile range when they are skewed. Categories will be given as counts and percentages.`];
  if (f.design === 'diagnostic') out.push('Sensitivity, specificity and predictive values will be calculated against the reference standard, each with its 95% confidence interval.');
  else if (exposure) {
    const groups = str(f.C) ? `those with ${mid(f.I)} and those with ${mid(f.C)}` : `the groups defined by ${mid(exposure.name)}`;
    out.push(number
      ? `The main outcome, ${mid(outcome.name)}, will be compared between ${groups} with the t test, or the Mann-Whitney test when it is skewed, and given as a difference with its 95% confidence interval.`
      : `The main outcome, ${mid(outcome.name)}, will be compared between ${groups} with the chi-square test, or Fisher's exact test when the numbers are small, and given as a ${f.design === 'casecontrol' || f.design === 'cross' ? 'odds ratio' : 'risk ratio'} with its 95% confidence interval.`);
    if (others.length && f.design !== 'rct') out.push(`${number ? 'Linear' : 'Logistic'} regression will adjust for ${others.join(', ')}.`);
  } else out.push(number ? `The main outcome, ${mid(outcome.name)}, will be given as a mean with its 95% confidence interval.` : `The main outcome, ${mid(outcome.name)}, will be given as a percentage with its 95% confidence interval.`);
  if (f.design === 'rct') out.push('Everyone will be analysed in the group they were allocated to (intention to treat).');
  out.push('Missing values will be counted and reported for each variable. A two-sided p value below 0.05 will be taken as significant.');
  return out.join(' ');
}

function samplingFrom(f) {
  const who = mid(f.P) || 'participants';
  return {
    cross: `Everyone among ${who} who comes to the study site and meets the criteria will be invited, one after another, until the sample size is reached.`,
    casecontrol: `Cases will be ${who} with the outcome. Controls will come from the same place and time, without the outcome.`,
    cohort: `${cap(who)} with and without the exposure will be enrolled in the same period and followed for the same time.`,
    rct: 'Participants who meet the criteria will be allocated at random to one of the two groups from a computer-generated list, kept hidden from the person enrolling them.',
    beforeafter: 'The same sites will be measured in the same way before and after the change.',
    diagnostic: `${cap(who)} suspected of having the condition will be enrolled one after another, and each will have both the test and the reference standard.`,
    qualitative: 'Participants will be chosen on purpose, to cover different experiences, until new interviews add nothing new.',
  }[f.design] || '';
}

function ethicsFrom(f, p) {
  if (isReview(p)) return 'This review uses published studies only, so no ethics approval is needed. The protocol will be registered on PROSPERO before screening begins, and any later change will be dated and explained.';
  const out = ['The proposal will be submitted to [name of the ethics committee] and no data will be collected before its approval.'];
  out.push(aboutChildren(f)
    ? 'A parent or guardian will give written consent for each child, and children old enough to understand will be asked for their own agreement.'
    : 'Each participant will give written consent after the study is explained in their own language.');
  out.push('Taking part is voluntary, and refusing will not change the care anyone receives.');
  if (isTrial(f)) out.push('Harms will be recorded at every visit and reported to the committee, and the study will stop if the harm outweighs the benefit.');
  out.push('Records will carry a study number and no name. Only the research team will have access to them.');
  return out.join(' ');
}

/** What a step starts with, worked out from the steps before it. */
export function draftOf(stepId, p) {
  const f = p?.chain?.f || {};
  const I = mid(f.I); const C = mid(f.C); const O = mid(f.O).replace(/^the /, ''); const P = mid(f.P);
  switch (stepId) {
    case 'question': return { question: questionFrom(f), title: titleFrom(f) };
    case 'known': return { search: searchFrom(f) };
    case 'aims': {
      if (!O || !P) return {};
      if (isReview(p)) return {
        general: `To review the evidence on ${I ? `${I} and ${O}` : O} among ${P}.`,
        aims: [`To find every study of ${I ? `${I} and ${O}` : O} among ${P}.`, 'To judge the risk of bias of each study.', `To combine the results for ${O} where the studies allow it.`],
      };
      return I ? {
        general: `To find out whether ${I}${C ? `, compared with ${C},` : ''} changes ${O} among ${P}.`,
        aims: [`To measure ${O} among ${P}.`, `To compare ${O} between those with ${I} and those with ${C || `no ${I}`}.`, `To describe what else goes with ${O}.`],
        hypothesis: `${cap(I)} changes ${O} among ${P}${C ? `, compared with ${C}` : ''}.`,
      } : { general: `To measure the ${O} among ${P}.`, aims: [`To measure the ${O} among ${P}.`, `To describe how the ${O} differs by age and sex.`] };
    }
    case 'design': return { design: suggestDesign(f).id, include: P ? `${cap(P)} at the study site during the study period.` : '', sampling: samplingFrom(f) };
    case 'measures': {
      if (f.design === 'qualitative') return { vars: [v('Age', 'background', 'number'), v('Sex', 'background', 'choice')], analysis: analysisFrom(f) };
      const vars = [O && v(cap(O), 'outcome', typeOf(O)), I && v(cap(I), 'exposure', 'yesno'), v(aboutChildren(f) ? 'Age in months' : 'Age in years', I ? 'confounder' : 'background', 'number'), v('Sex', I ? 'confounder' : 'background', 'choice')].filter(Boolean);
      return { vars, analysis: analysisFrom(f) };
    }
    case 'criteria': return {
      include: [P && `Participants: ${P}.`, I && `Intervention or exposure: ${I}.`, C && `Comparison: ${C}.`, O && `Outcome: ${O}.`].filter(Boolean).join('\n'),
      exclude: 'Case reports, editorials, animal studies, and studies whose numbers for the outcome cannot be taken out.',
      limits: 'No limit on language or year.',
    };
    case 'search': return {
      sources: 'PubMed, Europe PMC, Cochrane Library and Embase, with trial registers and the reference lists of included studies.',
      strategy: str(f.search) || searchFrom(f),
      selection: 'Two people will screen titles and abstracts separately, then the full texts. They will settle disagreements by discussion, or with a third person. The flow of studies will be shown in a PRISMA diagram.',
      items: ['Author and year', 'Country and setting', 'Design', 'Number of participants', I && cap(I), O && cap(O), 'Funding'].filter(Boolean).join('\n'),
    };
    case 'synth': return {
      rob: 'RoB 2 for randomised trials, ROBINS-I for other intervention studies and the Newcastle-Ottawa Scale for observational studies. Two people will judge each study separately. GRADE will rate how sure we are of each result.',
      analysis: `Where the studies measured ${O || 'the same outcome'} in the same way, their results will be combined in a random-effects meta-analysis and shown in a forest plot. Differences between studies will be measured with I² and explored in subgroups. Where they cannot be combined, they will be described side by side.`,
    };
    case 'plan': return { ethics: ethicsFrom(f, p) };
    default: return {};
  }
}

// What each step is built on: the fields of earlier steps it reads.
const BUILT_ON = {
  idea: [], question: ['idea'], known: ['question'], gap: ['question', 'papers'], aims: ['question', 'gap'],
  design: ['question', 'general'], sample: ['design', 'P', 'O'], measures: ['design', 'I', 'C', 'O'],
  criteria: ['question'], search: ['search', 'question'], synth: ['O', 'include'], plan: ['design', 'P'], document: [],
};
// The fields a step holds. title, sample size, timeline and budget stay where the proposal always kept them.
const FIELDS = {
  idea: ['idea', 'why'], question: ['P', 'I', 'C', 'O', 'question', 'title'], known: ['search', 'known'], gap: ['gap'],
  aims: ['general', 'aims', 'hypothesis', 'benefit'], design: ['design', 'setting', 'include', 'exclude', 'sampling', 'given', 'collect'],
  sample: [], measures: ['vars', 'analysis'], criteria: ['include', 'exclude', 'limits'], search: ['sources', 'strategy', 'selection', 'items'],
  synth: ['rob', 'analysis'], plan: ['ethics', 'team'], document: [],
};
export const fieldsOf = (id) => FIELDS[id] || [];

const basis = (id, p, papers) => print((BUILT_ON[id] || []).map((k) => (k === 'papers' ? papers.map((x) => x.id).sort() : p.chain?.f?.[k] ?? '')));

export const emptyChain = () => ({ f: {}, auto: {}, ok: {}, made: {}, seen: ['idea'], papers: [] });

/** A proposal with a chain. One written before the chain existed keeps its text, and the steps start from it. */
export function withChain(p, project = null) {
  if (p.chain) return p;
  const pico = p.pico || {};
  const f = {
    P: str(pico.population), I: str(pico.intervention), C: str(pico.comparator), O: str(pico.outcome),
    question: str(project?.question), title: str(p.title), gap: str(p.sections?.gap),
    ...(p.variables ? { vars: str(p.variables).split('\n').map(str).filter(Boolean).map((name) => v(name, 'background', typeOf(name) === 'number' ? 'number' : 'text')) } : {}),
  };
  const kept = Object.fromEntries(Object.entries(f).filter(([, x]) => (Array.isArray(x) ? x.length : x)));
  if (project && !project.question && project.name) kept.idea = str(project.name);
  if (project?.question) kept.idea = str(project.question);
  return { ...p, chain: { ...emptyChain(), f: kept } };
}

export function newProposal({ id, templateId = 'thesis', projectId = null, now = Date.now() }) {
  return {
    id, projectId, templateId, title: '', sections: {}, pico: { population: '', intervention: '', comparator: '', outcome: '' }, variables: '',
    timeline: buildTimeline(DEFAULT_PHASES, new Date(now)).map((x) => ({ ...x, start: x.start.toISOString(), end: x.end.toISOString() })),
    budget: [], sampleSizeText: '', createdAt: now,
  };
}

/** The papers of a proposal: its project's, and those ticked for it. */
export function papersOf(p, library = []) {
  const ticked = new Set(list(p?.chain?.papers));
  return list(library).filter((x) => x && ((p?.projectId && x.projectId === p.projectId) || ticked.has(x.id)));
}

// ---------- keeping the chain together ----------

/**
 * Carries every change forward. A field the app filled in and you did not touch follows the steps
 * before it; a field you wrote stays. Then the sections of the proposal are written from the steps,
 * by the same rule: a section you rewrote in the editor is yours.
 */
export function settle(p, papers = []) {
  if (!p?.chain) return p;
  const c = { ...emptyChain(), ...p.chain };
  let next = { ...p, chain: { ...c, f: { ...c.f }, auto: { ...c.auto }, ok: { ...c.ok }, made: { ...c.made } } };
  const ch = next.chain;
  for (const step of stepsOf(next)) {
    if (!ch.seen.includes(step.id)) continue;
    // A field drafted from another of the same step (the title, the analysis) is worked out after it.
    for (let turn = 0; turn < 2; turn += 1) {
      const draft = draftOf(step.id, next);
      for (const [k, value] of Object.entries(draft)) {
        const have = ch.f[k];
        const untouched = k in ch.auto ? same(have, ch.auto[k]) : !(Array.isArray(have) ? have.length : str(have));
        if (untouched) { ch.f[k] = value; ch.auto[k] = value; }
      }
    }
    // Nothing of yours in it: it was carried forward whole, so there is nothing for you to look at again.
    if (ch.ok[step.id] && !ownFields(step.id, next).length && step.id !== 'sample') ch.ok[step.id] = basis(step.id, next, papers);
  }
  const f = ch.f;
  next.title = str(f.title) || str(next.title);
  next.pico = { population: str(f.P), intervention: str(f.I), comparator: str(f.C), outcome: str(f.O) };
  if (list(f.vars).length) next.variables = f.vars.map((x) => str(x.name)).filter(Boolean).join('\n');
  next.sections = { ...(next.sections || {}) };
  const now = sectionsFrom(next);
  for (const [id, text] of Object.entries(ch.made)) if (!now[id] && str(next.sections[id]) === str(text)) { delete next.sections[id]; delete ch.made[id]; }
  for (const [id, text] of Object.entries(now)) {
    const have = str(next.sections[id]);
    if (!have || have === str(ch.made[id])) { next.sections[id] = text; ch.made[id] = text; }
  }
  return next;
}

/** The fields of a step that hold your own words, not the app's draft. */
export function ownFields(id, p) {
  const c = p?.chain || {};
  return fieldsOf(id).filter((k) => { const x = c.f?.[k]; return (Array.isArray(x) ? x.length : str(x)) && !(k in (c.auto || {}) && same(x, c.auto[k])); });
}

/** What a step still needs before it can hand on its output, in plain words. */
export function needs(id, p, papers = []) {
  const f = p?.chain?.f || {};
  const out = [];
  const want = (ok, en, ar) => { if (!ok) out.push({ en, ar }); };
  if (id === 'idea') want(str(f.idea), 'your idea', 'فكرتك');
  if (id === 'question') { want(str(f.P), 'who it is about', 'الفئة'); want(str(f.O), 'the outcome', 'النتيجة'); want(str(f.question), 'the question', 'السؤال'); }
  if (id === 'known') { want(papers.length >= 3, `at least 3 papers (you have ${papers.length})`, `ثلاث أوراق على الأقل (لديك ${papers.length})`); want(str(f.known), 'the review of what they say', 'مراجعة ما تقوله'); }
  if (id === 'gap') want(str(f.gap), 'the gap', 'الفجوة');
  if (id === 'aims') { want(str(f.general), 'the general objective', 'الهدف العام'); want(list(f.aims).some(str), 'one specific objective', 'هدف محدد واحد'); }
  if (id === 'design') { want(designById(f.design), 'the design', 'التصميم'); want(str(f.setting), 'the place', 'المكان'); want(str(f.include), 'who can take part', 'من يشارك'); }
  if (id === 'sample') want(str(p?.sampleSizeText), 'the sample size', 'حجم العينة');
  if (id === 'measures') { want(list(f.vars).filter((x) => str(x.name)).length >= 2, 'two variables', 'متغيران'); want(str(f.analysis), 'the analysis plan', 'خطة التحليل'); }
  if (id === 'criteria') want(str(f.include), 'what counts', 'معايير القبول');
  if (id === 'search') { want(str(f.sources), 'the databases', 'قواعد البيانات'); want(str(f.strategy), 'the search words', 'كلمات البحث'); }
  if (id === 'synth') { want(str(f.rob), 'how bias is judged', 'تقييم التحيز'); want(str(f.analysis), 'how results are combined', 'طريقة الدمج'); }
  if (id === 'plan') { want(str(f.ethics), 'the ethics paragraph', 'فقرة الأخلاقيات'); want(list(p?.timeline).length, 'the timeline', 'الجدول الزمني'); }
  return out;
}

/**
 * Where each step stands: 'done', 'check' (something before it changed after you confirmed it, and it
 * holds your own words), 'now' (the first one open) or 'later'.
 */
export function chainState(p, papers = []) {
  const c = p?.chain || emptyChain();
  const body = stepsOf(p).filter((x) => x.id !== 'document');
  const steps = body.map((x) => {
    const left = needs(x.id, p, papers);
    const okd = Boolean(c.ok?.[x.id]) && !left.length;
    const state = !okd ? 'later' : c.ok[x.id] !== basis(x.id, p, papers) ? 'check' : 'done';
    return { ...x, left, state, out: outputOf(x.id, p, papers) };
  });
  const at = steps.findIndex((x) => x.state === 'later');
  if (at !== -1) steps[at].state = 'now';
  const all = at === -1;
  steps.push({ ...DOC, left: [], state: all ? 'now' : 'later', out: '' });
  const done = steps.filter((x) => x.state === 'done' || x.state === 'check').length;
  return { steps, done, total: body.length, all, next: at === -1 ? 'document' : steps[at].id, check: steps.filter((x) => x.state === 'check').map((x) => x.id) };
}

/** One line of what a step hands on. */
export function outputOf(id, p, papers = []) {
  const f = p?.chain?.f || {};
  const n = (k, one, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
  switch (id) {
    case 'idea': return cut(f.idea);
    case 'question': return cut(f.question);
    case 'known': return papers.length ? `${n(papers.length, 'paper')} kept${str(f.known) ? ', review written' : ''}` : '';
    case 'gap': return cut(f.gap);
    case 'aims': return str(f.general) ? cut(f.general) : '';
    case 'design': return [designById(f.design)?.en, str(f.setting) && `at ${str(f.setting)}`].filter(Boolean).join(' ');
    case 'sample': return cut(p?.sampleSizeText, 90);
    case 'measures': { const k = list(f.vars).filter((x) => str(x.name)).length; return k ? `${n(k, 'variable')}, analysis planned` : ''; }
    case 'criteria': return cut(f.include);
    case 'search': return cut(f.strategy);
    case 'synth': return cut(f.analysis);
    case 'plan': { const m = list(p?.timeline).reduce((a, x) => a + (Number(x.months) || 0), 0); return m ? `${n(m, 'month')}${list(p.budget).length ? `, budget ${budgetTotal(p).toLocaleString('en')}` : ''}` : ''; }
    default: return '';
  }
}

const touch = (p, id) => ({ ...p, chain: { ...emptyChain(), ...p.chain, seen: [...new Set([...list(p.chain?.seen), 'idea', id])] } });
/** Opens a step: its first draft is filled in from the steps before it. */
export const openStep = (p, id, papers = []) => settle(touch(p, id), papers);
/** Changes fields of the chain, and carries the change forward. */
export const setFields = (p, change, papers = []) => settle({ ...p, chain: { ...emptyChain(), ...p.chain, f: { ...(p.chain?.f || {}), ...change } } }, papers);
/** Confirms a step: its output is handed to the next one. */
export function confirmStep(p, id, papers = []) {
  const at = touch(p, id);
  const ready = settle(at, papers);
  return { ...ready, chain: { ...ready.chain, ok: { ...ready.chain.ok, [id]: basis(id, ready, papers) } } };
}
/** Puts the app's draft back into a step, from the steps before it as they are now. */
export function redraft(p, id, papers = []) {
  const f = { ...p.chain.f }; const auto = { ...p.chain.auto };
  for (const [k, value] of Object.entries(draftOf(id, p))) { f[k] = value; auto[k] = value; }
  return confirmStep({ ...p, chain: { ...p.chain, f, auto } }, id, papers);
}
/** The step after this one. */
export function after(p, id) { const all = stepsOf(p); return all[all.findIndex((x) => x.id === id) + 1] || null; }

/** The lines a step shows at its top: what it was built on, with the step each came from. */
export function builtOn(id, p, papers = []) {
  const from = { question: ['idea'], known: ['question'], gap: ['question', 'known'], aims: ['question', 'gap'], design: ['question', 'aims'], sample: ['design'], measures: ['design', 'aims'], criteria: ['question', 'gap'], search: ['question', 'criteria'], synth: ['criteria'], plan: isReview(p) ? ['synth'] : ['design', 'sample'] }[id] || [];
  return from.map((x) => ({ ...stepById(p, x), out: outputOf(x, p, papers) })).filter((x) => x.id && x.out);
}

// ---------- the sections of the proposal, from the steps ----------

const paras = (...x) => x.map(str).filter(Boolean).join('\n\n');
const sub = (head, body) => (str(body) ? `### ${head}\n\n${str(body)}` : '');
const bullets = (x) => list(x).map(str).filter(Boolean).map((t) => `- ${stop(t)}`).join('\n');

function variableTable(f) {
  const vars = list(f.vars).filter((x) => str(x.name));
  if (!vars.length) return '';
  const role = (id) => VAR_ROLES.find((x) => x[0] === id)?.[1] || '';
  const type = (id) => VAR_TYPES.find((x) => x[0] === id)?.[1] || '';
  return ['| Variable | Role | Type | How it is measured |', '|---|---|---|---|', ...vars.map((x) => `| ${[x.name, role(x.role), type(x.type), x.how].map((t) => str(t).replace(/\|/g, '/')).join(' | ')} |`)].join('\n');
}

export function sectionsFrom(p) {
  const f = p?.chain?.f || {};
  const seen = new Set(list(p?.chain?.seen));
  const design = designById(f.design);
  const aims = paras(f.question && `The research question is: ${str(f.question)}`, sub('General objective', stop(f.general)), sub('Specific objectives', bullets(f.aims)), sub('Hypothesis', stop(f.hypothesis)));
  const designText = design && seen.has('design') ? `This will be a ${mid(design.en)}, reported with the ${design.guide} checklist.` : '';
  const people = paras(sub('Who can take part', f.include), sub('Who cannot', f.exclude), sub('How they are chosen', f.sampling));
  const measures = paras(sub('Variables', variableTable(f)), sub('How the data are collected', f.collect));
  const methods = paras(sub('Study design', designText), sub('Place and time', f.setting && stop(f.setting)), sub('What is given', isTrial(f) ? f.given : ''), people, sub('Sample size', p?.sampleSizeText), measures, sub('Analysis', f.analysis));
  const out = {
    thesis: { background: str(f.why), gap: str(f.gap), question: aims, litreview: str(f.known), methods, ethics: str(f.ethics), significance: str(f.benefit) },
    sr: {
      rationale: paras(f.why, f.known, f.gap), question: aims, eligibility: paras(sub('Included', f.include), sub('Excluded', f.exclude), sub('Limits', f.limits)),
      sources: paras(f.sources, f.strategy && `Search words for PubMed: ${str(f.strategy)}`), selection: paras(f.selection, sub('Taken from each study', bullets(str(f.items).split('\n')))),
      rob: str(f.rob), synthesis: str(f.analysis), registration: str(f.ethics),
    },
    clinical: {
      background: paras(f.why, f.known, f.gap), objectives: aims, design: paras(designText, f.setting && `The study will take place at ${stop(f.setting)}`), participants: people,
      intervention: paras(f.I && `Intervention: ${stop(f.I)}`, f.C && `Comparison: ${stop(f.C)}`, f.given), samplesize: str(p?.sampleSizeText), analysis: paras(measures, f.analysis), ethics: str(f.ethics),
    },
    grant: { summary: paras(f.why, f.general, f.benefit), need: paras(f.why, f.known, f.gap), aims, methods, impact: str(f.benefit), team: str(f.team) },
  }[p?.templateId] || {};
  return Object.fromEntries(Object.entries(out).filter(([, x]) => x));
}

/** Sections you rewrote in the editor, which no longer follow the steps. */
export const ownSections = (p) => Object.keys(sectionsFrom(p)).filter((id) => str(p.sections?.[id]) && str(p.sections[id]) !== str(p.chain?.made?.[id]));
/** Gives a section back to the steps. */
export function followSteps(p, id, papers = []) { const sections = { ...p.sections }; delete sections[id]; return settle({ ...p, sections }, papers); }

/** Which step a section is written in, so an empty one says where to go. */
const SECTION_STEP = {
  background: 'idea', rationale: 'idea', need: 'idea', summary: 'idea', gap: 'gap', question: 'aims', objectives: 'aims', aims: 'aims', litreview: 'known', significance: 'aims', impact: 'aims',
  methods: 'design', design: 'design', participants: 'design', intervention: 'design', samplesize: 'sample', analysis: 'measures', ethics: 'plan', team: 'plan',
  eligibility: 'criteria', sources: 'search', selection: 'search', rob: 'synth', synthesis: 'synth', registration: 'plan',
};

/** What stands between the proposal and a committee: empty sections, and blanks only you can fill. */
export function openPoints(p, papers = []) {
  const t = TEMPLATES.find((x) => x.id === p?.templateId) || TEMPLATES[0];
  const out = [];
  if (!str(p?.title)) out.push({ step: 'question', en: 'The title is empty', ar: 'العنوان فارغ' });
  for (const x of t.sections) if (x.id !== 'title' && !str(p?.sections?.[x.id])) out.push({ step: SECTION_STEP[x.id] || 'document', en: `“${x.name}” is empty`, ar: `«${x.name}» فارغ` });
  if (!isReview(p) && !str(p?.sampleSizeText)) out.push({ step: 'sample', en: 'There is no sample size', ar: 'لا يوجد حجم عينة' });
  if (!papers.length && !list(p?.litRefs).length) out.push({ step: 'known', en: 'There are no references', ar: 'لا توجد مراجع' });
  for (const x of t.sections) for (const blank of blanksIn(p?.sections?.[x.id])) out.push({ step: SECTION_STEP[x.id] || 'document', en: `Fill in ${blank} in “${x.name}”`, ar: `املأ ${blank} في «${x.name}»`, blank: true });
  for (const id of chainState(p, papers).check) { const x = stepById(p, id); out.push({ step: id, en: `“${x.en}” was written before a change above it. Look at it once more`, ar: `كُتبت «${x.ar}» قبل تغيير في خطوة سابقة. راجعها مرة أخرى` }); }
  return out;
}
/** Placeholders left in a text, such as [name of the ethics committee]. A citation number like [3] is not one, nor is a formula. */
export const blanksIn = (text) => [...new Set(str(text).match(/\[[^\]\d\n][^\]\n]{1,80}\]/g) || [])].filter((x) => !/[√=²±×]/.test(x));
/** The calculator a design needs: comparing two groups on a number needs means, not percentages. */
export function calcFor(f = {}) {
  const calc = designById(f.design)?.calc || '';
  const outcome = list(f.vars).find((x) => x.role === 'outcome');
  return calc === 'proportions' && f.design !== 'casecontrol' && str(f.O) && (outcome?.type || typeOf(str(f.O))) === 'number' ? 'means' : calc;
}

// ---------- the documents ----------

export const budgetTotal = (p) => list(p?.budget).reduce((a, x) => a + (Number(x.qty) || 0) * (Number(x.cost) || 0), 0);
const day = (x) => { const t = new Date(x); return Number.isNaN(t.getTime()) ? '' : t.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }); };
const cell = (x) => str(x).replace(/\s*\n\s*/g, ' ').replace(/\|/g, '/');
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n');

/** The whole proposal as one document: cover, summary, numbered sections, plan, budget, references, appendices. */
export function fullProposal(p, references = [], { appendices = true, now = Date.now() } = {}) {
  const t = TEMPLATES.find((x) => x.id === p.templateId) || TEMPLATES[0];
  const f = p.chain?.f || {};
  const c = p.cover || {};
  const out = [`# ${str(p.title) || 'Research proposal'}`, '', t.name, ''];
  for (const [k, label] of [['author', 'Researcher'], ['supervisor', 'Supervisor'], ['institution', 'Institution']]) if (str(c[k])) out.push(`**${label}:** ${str(c[k])}`, '');
  out.push(`**Date:** ${new Date(now).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}`, '', '[pagebreak]', '');
  const months = list(p.timeline).reduce((a, x) => a + (Number(x.months) || 0), 0);
  const facts = [
    ['Question', f.question], ['General objective', f.general], ['Design', isReview(p) ? 'Systematic review' : designById(f.design)?.en], ['Place', f.setting], ['Participants', p.pico?.population],
    ['Sample size', str(p.sampleSizeText).replace(/^Sample size:\s*/i, '').split(/\.\s/)[0]], ['Main outcome', p.pico?.outcome], ['Duration', months ? `${months} months` : ''], ['Budget', budgetTotal(p) ? budgetTotal(p).toLocaleString('en') : ''],
  ].filter(([, x]) => str(x));
  let n = 0;
  const head = (name) => { n += 1; out.push(`## ${n}. ${name}`, ''); };
  if (facts.length) { head('Summary'); out.push(table(['Item', 'This study'], facts), ''); }
  for (const x of t.sections) {
    const body = str(p.sections?.[x.id]);
    if (x.id === 'title' || !body) continue;
    head(x.name); out.push(body, '');
  }
  const written = t.sections.map((x) => str(p.sections?.[x.id])).join('\n');
  if (str(p.sampleSizeText) && !written.includes(str(p.sampleSizeText))) { head('Sample size'); out.push(str(p.sampleSizeText), ''); }
  if (list(p.timeline).length) { head('Timeline'); out.push(table(['Work', 'Months', 'From', 'To'], p.timeline.map((x) => [x.name, x.months, day(x.start), day(x.end)])), ''); }
  if (list(p.budget).filter((x) => str(x.name)).length) {
    head('Budget');
    out.push(table(['Item', 'Number', 'Unit cost', 'Total'], [...p.budget.filter((x) => str(x.name)).map((x) => [x.name, x.qty, x.cost, ((Number(x.qty) || 0) * (Number(x.cost) || 0)).toLocaleString('en')]), ['Total', '', '', budgetTotal(p).toLocaleString('en')]]), '');
  }
  // The review checked sentence by sentence brings its own numbered list; papers kept but not cited follow it unnumbered.
  if (list(p.litRefs).length) {
    head('References'); out.push(...p.litRefs.flatMap((r) => [r, '']));
    const cited = p.litRefs.join('\n').toLowerCase();
    const rest = references.filter((r) => { const doi = str(r).match(/10\.\d{4,9}\/\S+/)?.[0]?.replace(/[.,;]+$/, '').toLowerCase(); return !(doi && cited.includes(doi)); });
    if (rest.length) out.push('### Also read', '', ...rest.map((r) => `- ${r}`), '');
  } else if (references.length) { head('References'); out.push(...references.flatMap((r, i) => [`${i + 1}. ${r}`, ''])); }
  if (appendices && !isReview(p) && p.chain) {
    out.push('[pagebreak]', '', '## Appendix A. Information and consent form', '', consentForm(p, { heading: false }), '');
    if (list(f.vars).length) out.push('[pagebreak]', '', '## Appendix B. Data collection form', '', dataForm(p, { heading: false }), '');
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}

/** A proposal as text, whichever way it was written. */
export const proposalDocument = (p, references = [], options = {}) => (p?.chain ? fullProposal(p, references, options) : assembleDocument(p, references));

/** The consent form for this study. What only the researcher knows stays a blank line. */
export function consentForm(p, { heading = true } = {}) {
  const f = p.chain?.f || {};
  const c = p.cover || {};
  const child = aboutChildren(f);
  const you = child ? 'your child' : 'you';
  return paras(
    heading && '# Information and consent form', `**Study:** ${str(p.title) || '[study title]'}`, `**Researcher:** ${str(c.author) || '[name]'}${str(c.institution) ? `, ${str(c.institution)}` : ''}`,
    `We are inviting ${you} to take part in a research study. ${f.general ? `Its purpose is ${mid(f.general)}.` : ''}`,
    '### What will happen', str(f.collect) || (f.design === 'qualitative' ? `We will talk with ${you} and record the conversation.` : `We will ask some questions and record: ${list(f.vars).map((x) => mid(x.name)).filter(Boolean).join(', ') || '[what is recorded]'}.`),
    isTrial(f) && (str(f.given) || '[What is given, how much and for how long]'), isTrial(f) && `The possible harms are: [list the known side effects].`,
    '### Your rights', `Taking part is your choice. You can say no, or stop at any time without giving a reason, and the care ${child ? 'your child receives' : 'you receive'} will not change.`,
    'The records will carry a number, not a name, and only the research team will see them. Results will be reported for the whole group.', 'If you have a question, call: [telephone number].',
    '### Agreement', `I have read this page, or it was read to me. My questions were answered. I agree ${child ? 'that my child may take part' : 'to take part'}.`,
    `Name${child ? ' of parent or guardian' : ''}: ______________________`, 'Signature or thumbprint: ______________________', 'Date: ____ / ____ / ________',
  );
}

/** A blank form with one row for each variable, to print or pilot. */
export function dataForm(p, { heading = true } = {}) {
  const box = { yesno: '☐ Yes   ☐ No', number: '__________', date: '____ / ____ / ________', choice: '☐ ________   ☐ ________', text: '____________________' };
  return paras(heading && '# Data collection form', heading && `**Study:** ${str(p.title)}`, 'Study number: __________     Date: ____ / ____ / ________', 'Write the study number only. Do not write a name or a telephone number.',
    table(['Variable', 'Answer', 'How it is measured'], list(p.chain?.f?.vars).filter((x) => str(x.name)).map((x) => [x.name, box[x.type] || box.text, x.how])));
}

/** The one-page specific aims, for the page of that name (specificAims.js). */
export function aimsPage(p) {
  const f = p?.chain?.f || {};
  const how = isReview(p) ? 'Systematic review' : [designById(f.design)?.en, str(f.setting) && `at ${str(f.setting)}`].filter(Boolean).join(' ');
  return {
    title: str(p?.title),
    parts: { problem: str(f.why), known: '', gap: str(f.gap), goal: '', objective: str(f.general).replace(/^To /, 'to '), hypothesis: mid(f.hypothesis), impact: str(f.benefit) },
    aims: list(f.aims).map(str).filter(Boolean).slice(0, 4).map((t) => ({ title: t, approach: how })),
  };
}

// ---------- asking the AI for one step ----------

const ASK = {
  question: ['Turn the idea into one research question.', '"P": who it is about, "I": the intervention or exposure (empty if none), "C": the comparison (empty if none), "O": one measurable outcome, "question": one answerable sentence, "title": a working title'],
  gap: ['Say what these papers do not answer that this question asks. Use only these papers and cite them as (First author, Year).', '"options": three gaps, each {"text": one or two sentences on what is not known, "why": what the papers show and where they stop, "papers": [numbers of the papers it rests on]}. If the papers are too few to show a gap, return an empty list'],
  aims: ['Write objectives that answer the question and fill the gap.', '"general": one sentence beginning with To, "aims": [2 to 4 measurable objectives, each beginning with To], "hypothesis": one sentence or empty, "benefit": two sentences on who will use the result and how'],
  design: ['Choose the design that best answers the question for one researcher with ordinary means.', `"design": one of ${DESIGNS.map((x) => x.id).join(', ')}, "because": one sentence, "include": who can take part, "exclude": who cannot, "sampling": how they are chosen, "collect": how the data are collected`],
  measures: ['List the variables this design needs, and the analysis that matches them.', '"vars": [6 to 12, each {"name", "role": outcome|exposure|confounder|background, "type": number|yesno|choice|date|text, "how": the tool or definition}], "analysis": one paragraph matched to the objectives'],
  criteria: ['Write the eligibility criteria of the review.', '"include": one line for each part of the question, "exclude": one sentence, "limits": language and years'],
  search: ['Write the search for PubMed, with MeSH terms and synonyms.', '"strategy": the PubMed search in one line'],
  synth: ['Plan the synthesis.', '"rob": the tools and who applies them, "analysis": one paragraph'],
  plan: ['Write the ethics paragraph for this design and these participants.', '"ethics": one paragraph'],
};
export const canAsk = (id) => Boolean(ASK[id]);

/** The prompt for one step: everything saved so far, then only what this step needs. */
export function stepPrompt(id, p, papers = []) {
  const f = p.chain?.f || {};
  const said = stepsOf(p).filter((x) => x.id !== id && x.id !== 'document').flatMap((x) => fieldsOf(x.id).filter((k) => !['search', 'title', 'known'].includes(k)).map((k) => {
    const x2 = f[k]; const text = Array.isArray(x2) ? x2.map((y) => (typeof y === 'string' ? y : y.name)).filter(Boolean).join('; ') : k === 'design' ? designById(x2)?.en : str(x2);
    return text ? `${k}: ${text.slice(0, 900)}` : '';
  })).filter(Boolean);
  const abstracts = id === 'gap' ? papers.slice(0, 12).map((x, i) => `[${i + 1}] ${x.authors?.[0]?.family || ''}, ${x.year || 'n.d.'}. ${x.title}. ${str(x.abstract).slice(0, 1200)}`).join('\n\n') : '';
  return `You help a health researcher write a ${isReview(p) ? 'systematic review protocol' : 'research proposal'}, one step at a time.\n${ASK[id][0]}\n\nWhat the researcher has decided so far:\n${said.join('\n') || '(nothing yet)'}\n${abstracts ? `\nPapers:\n${abstracts}\n` : ''}\nRules: keep every decision above. Invent no number, place, name or reference. Where only the researcher can decide, write a short blank in [square brackets]. Plain, short sentences in English.\n\nReply with JSON only: {${ASK[id][1]}}`;
}

/** The AI's answer, cleaned: only this step's fields, each of the right shape. Null when nothing is usable. */
export function readSuggestion(id, reply, papers = []) {
  if (!reply || typeof reply !== 'object') return null;
  if (id === 'gap') {
    const options = list(reply.options).map((x) => ({ text: str(x?.text), why: str(x?.why), papers: list(x?.papers).map(Number).filter((k) => k >= 1 && k <= Math.min(12, papers.length)) })).filter((x) => x.text && x.papers.length);
    return options.length ? { options: options.slice(0, 3) } : null;
  }
  const out = {};
  for (const k of fieldsOf(id)) {
    if (k === 'vars') {
      const vars = list(reply.vars).filter((x) => str(x?.name)).map((x) => v(str(x.name).slice(0, 80), VAR_ROLES.some((r) => r[0] === x.role) ? x.role : 'background', VAR_TYPES.some((r) => r[0] === x.type) ? x.type : 'text', str(x.how).slice(0, 160))).slice(0, 20);
      if (vars.length) out.vars = vars;
    } else if (k === 'aims') { const aims = list(reply.aims).map(str).filter(Boolean).slice(0, 5); if (aims.length) out.aims = aims; }
    else if (k === 'design') { if (designById(reply.design)) out.design = reply.design; }
    else if (typeof reply[k] === 'string' && str(reply[k])) out[k] = str(reply[k]);
    else if (k === 'include' && Array.isArray(reply[k])) out[k] = reply[k].map(str).filter(Boolean).join('\n');
  }
  if (id === 'design' && str(reply.because)) out.because = str(reply.because);
  return Object.keys(out).filter((k) => k !== 'because').length ? out : null;
}
