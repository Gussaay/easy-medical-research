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
import { DEFAULT_PHASES, TEMPLATES, assembleDocument, buildTimeline, endMonth, money } from './proposal.js';
import { FORM_NAMES, aboutChildren, clusterUnit, givenToAGroup, groupUnit, isCluster, isIdName, isNested, isProduct, isRepeated, isWorker, measuresExposure, participantsOf } from './proposalpeople.js';
import { isCited, listedPapers, numberCitations, withoutMarks } from './proposalcites.js';
import { claimFlags, ruleFlags } from './proposalclaims.js';
import { gapOnce } from './asdone.js';
import { namesOf, subjectOf, withSynonyms } from './synonyms.js';
import { withoutHoles } from './proposalfill.js';
import { sampleHeadline } from './samplesentence.js';
import { formatReference } from './citations.js';

export { isCluster, isNested } from './proposalpeople.js';
/** Do records come in groups (centres, wards), whether or not chance shares them out? */
const grouped = (f) => isCluster(f) || isNested(f);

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
const GAP = s('gap', 'known', 'Justification', 'مبررات الدراسة', 'Explain the problem, the evidence, the gap and the value of answering it.', 'اشرح المشكلة والأدلة والفجوة وأهمية الإجابة عنها.');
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

// Visible phases are a presentation of the existing chain, not new proposal records.
const PHASES = [
  { id: 'question', en: 'Research question', ar: 'سؤال البحث', members: ['idea', 'question'] },
  { id: 'background', en: 'Background & objectives', ar: 'الخلفية والأهداف', members: ['known', 'gap', 'aims'] },
  { id: 'methodology', en: 'Methodology', ar: 'المنهجية', members: ['design', 'sample', 'measures', 'criteria', 'search', 'synth'] },
  { id: 'final', en: 'Final proposal', ar: 'المقترح النهائي', members: ['plan', 'document'] },
];
export function phasesOf(p, papers = []) {
  const state = chainState(p, papers);
  return PHASES.map(phase => {
    const steps = state.steps.filter(x => phase.members.includes(x.id));
    const items = steps.filter(x => x.id !== 'document');
    const missing = items.flatMap(x => x.left.map(left => ({ ...left, step: x.id, label: x.en })));
    const status = items.some(x => x.state === 'check') ? 'check' : items.every(x => x.state === 'done') ? 'done'
      : items.some(x => x.state === 'now') ? 'now' : 'later';
    return { ...phase, steps, missing, status };
  });
}
export const phaseForStep = (id) => PHASES.find(x => x.members.includes(id))?.id || 'question';
export function openPhase(p, phaseId, papers = []) {
  const steps = stepsOf(p).filter(x => phaseForStep(x.id) === phaseId);
  return steps.reduce((x, step) => openStep(x, step.id, papers), p);
}
/** One explicit approval applies to the entire visible phase, never to incomplete/other phases. */
export function confirmPhase(p, phaseId, papers = []) {
  const phase = phasesOf(p, papers).find(x => x.id === phaseId);
  if (!phase || phase.missing.length) return p;
  const checked = phase.steps.filter(x => x.id !== 'document');
  const next = checked.reduce((acc, step) => confirmStep(acc, step.id, papers), p);
  return { ...next, chain: { ...next.chain, phaseReviewed: { ...(next.chain.phaseReviewed || {}), ...Object.fromEntries(checked.map(step => [step.id, true])) } } };
}

/** A framework is suggested locally, never silently made a scientific design decision.
 * Retain existing exposure/comparator data even if the author chooses descriptive.
 */
export function questionFramework(f = {}, p = null) {
  if (['descriptive','exposure','intervention','diagnostic','qualitative','review','scoping'].includes(f.questionKind)) return f.questionKind;
  if (isReview(p)) return 'review';
  const text = [f.question, f.title, f.idea].map(str).join(' ');
  if (f.design === 'diagnostic' || /diagnostic accuracy|sensitivity|specificity/i.test(text)) return 'diagnostic';
  if (f.design === 'qualitative' || /qualitative|experience|perception|barriers?/i.test(text)) return 'qualitative';
  if (/associat|risk factors?|determinants?|predictors?|correlat/i.test(text)) return 'exposure';
  if (isTrial(f) || /\b(effectiveness|efficacy|randomi[sz]ed|intervention|does .* (reduce|improve|prevent)|versus)\b/i.test(text)) return 'intervention';
  if (str(f.I) || str(f.C)) return ['cohort','cross','casecontrol'].includes(f.design) ? 'exposure' : 'intervention';
  return 'descriptive';
}

// A same-as-inferred legacy selection is not a change of scientific intent. Existing
// text, imported sections and all evidence remain intact when setup is confirmed.
export function saveProposalSetup(p, {templateId, questionKind}, papers=[]) {
  const base=withApprovalBaseline(p,papers);
  const currentKind=questionFramework(base.chain?.f,base);
  const changedType=templateId!==base.templateId;
  const changedKind=questionKind!==currentKind;
  const next={...base,templateId,setupVersion:1,chain:{...base.chain,f:{...base.chain.f,questionKind},approved:{...base.chain.approved}}};
  if(changedType||changedKind) {
    const reviewed={...next.chain.phaseReviewed};
    for(const id of Object.keys(next.chain.ok||{})) if(id!=='idea') {
      next.chain.approved[id]='setup-changed-review-required';
      reviewed[id]=true; // do not automatically reapprove previously automatic drafts
    }
    next.chain.phaseReviewed=reviewed;
    // Preserve the actual section underlying a tracked suggestion from an earlier
    // outline. Other automatically generated sections can still follow the new draft.
    if(changedType) {
      const currentIds=new Set(templateOf(next).sections.map(s=>s.id));
      next.chain.made={...next.chain.made};
      for(const id of Object.keys(next.chain.made)) if(!currentIds.has(id)&&base.sectionReviews?.['section:'+id])delete next.chain.made[id];
    }
  } else if(!base.chain.f.questionKind) {
    // Persist the inferred choice without revoking a legitimately reviewed question.
    if(base.chain.approved?.question===approvalContent('question',base,papers)) next.chain.approved.question=approvalContent('question',next,papers);
    const from={...base.chain.from};
    for(const id of ['question','title']) if(from[id]?.on===partsOf(base.chain.f))from[id]={...from[id],on:partsOf(next.chain.f)};
    next.chain.from=from;
  }
  return settle(next,papers);
}

// ---------- the template, by its design ----------

const GUIDE_NAME = (design) => designById(design)?.guide.split(' ')[0];
// A protocol is laid out for a trial. Where nothing is given by the researcher, its headings and its name are those of an observational study.
const OBSERVED = {
  design: ['Study design & setting', 'The design, the sites and the months'],
  intervention: ['Exposure & comparison', 'What is compared, and how each person is placed in a group'],
  analysis: ['Statistical analysis', 'Main analysis, confounders, missing data'], ethics: ['Ethics', 'Approvals, consent and privacy'],
};
/** The template of a proposal, with the headings its design calls for. */
export function templateOf(p) {
  const t = TEMPLATES.find((x) => x.id === p?.templateId) || TEMPLATES[0];
  const design = p?.chain?.f?.design;
  if (t.id==='sr' && p?.chain?.f?.questionKind==='scoping') return {...t,name:'Scoping review protocol (PCC)',sections:t.sections.map(s=>({...s,...({
    title:{hint:'Identify it as a scoping review protocol'},question:{name:'Review question (PCC)',hint:'Population, concept and context'},eligibility:{hint:'Population, concept, context and eligible sources'},rob:{name:'Critical appraisal (if planned)',hint:'Explain whether critical appraisal is appropriate, and why'},synthesis:{name:'Evidence mapping',hint:'Describe how evidence will be charted and summarised'},registration:{hint:'Describe protocol publication or registration if applicable, and amendments'}
  }[s.id]||{})}))};
  if (t.id !== 'clinical' || !designById(design) || isTrial({ design })) return t;
  return { ...t, name: `Clinical study protocol (${GUIDE_NAME(design)})`, sections: t.sections.map((s) => (OBSERVED[s.id] ? { ...s, name: OBSERVED[s.id][0], hint: OBSERVED[s.id][1] } : s)) };
}

// Earlier custom or tracked text may no longer belong in a changed template.
 // It remains accessible in the editor, but not in the new clean export or shared review.
export function retainedProposalSections(p) {
  const current=new Set(templateOf(p).sections.map(s=>s.id));
  return Object.entries(p?.sections||{}).filter(([id,text])=>!current.has(id)&&str(text)).map(([id,text])=>({
    id,text,name:TEMPLATES.flatMap(t=>t.sections).find(s=>s.id===id)?.name||id
  }));
}

// ---------- designs ----------

const d = (id, en, ar, calc, guide, say) => ({ id, en, ar, calc, guide, say });
export const DESIGNS = [
  d('cross', 'Cross-sectional study', 'دراسة مقطعية', 'prevalence', 'STROBE', 'Measures everyone once. Good for how common something is and what goes with it.'),
  d('casecontrol', 'Case-control study', 'دراسة الحالات والشواهد', 'proportions', 'STROBE', 'Starts from people with and without the outcome and looks back. Good for a rare outcome.'),
  d('cohort', 'Cohort study', 'دراسة أترابية', 'proportions', 'STROBE', 'Follows people with and without the exposure. Shows what came first.'),
  d('rct', 'Randomised controlled trial', 'تجربة عشوائية مضبوطة', 'proportions', 'CONSORT', 'Chance decides who gets what. The strongest answer to whether something works.'),
  d('crct', 'Cluster randomised trial', 'تجربة عشوائية عنقودية', 'cluster2', 'CONSORT extension for cluster trials', 'Chance decides which places get it: health centres, wards, schools or villages. For something given to staff or to a whole place.'),
  d('stepped', 'Stepped-wedge trial', 'تجربة متدرجة الإدخال', 'stepped', 'CONSORT extension for stepped-wedge trials', 'Every place gets it in the end, and chance decides which start first. For something you will bring in everywhere.'),
  d('beforeafter', 'Before-and-after study', 'دراسة قبل وبعد', 'proportions', 'TREND', 'Measures the same place before and after a change. Weaker than a trial, often the only one possible.'),
  d('diagnostic', 'Diagnostic accuracy study', 'دراسة دقة التشخيص', 'diagnostic', 'STARD', 'Compares a test with a reference standard in the same people.'),
  d('qualitative', 'Qualitative study', 'دراسة نوعية', '', 'COREQ', 'Interviews or groups, to understand experience and reasons.'),
];
export const designById = (id) => DESIGNS.find((x) => x.id === id) || null;

// A design the researcher named. A trial is asked for last: "randomised" also stands in "cluster randomised".
const SAYS = [
  ['stepped', /\bstepped[- ]wedge\b/i], ['crct', /\bcluster[- ](?:randomi[sz]ed|trial)\b/i], ['casecontrol', /\bcase[- ]control\b/i], ['cross', /\bcross[- ]?sectional\b/i],
  ['beforeafter', /\bbefore[- ]and[- ]after\b|\bpre[- ]?(?:and[- ])?post\b/i], ['diagnostic', /\bdiagnostic accuracy\b/i], ['qualitative', /\bqualitative\b|\bfocus groups?\b/i],
  ['cohort', /\bcohort (?:study|design)\b|\b(?:prospective|retrospective) cohort\b/i], ['rct', /\brandomi[sz]ed (?:controlled |clinical )?trial\b|\bRCT\b/i],
];
const NAMED_IN = [['title', 'title'], ['question', 'question'], ['idea', 'idea']];
const designIn = (text) => SAYS.find(([, re]) => re.test(str(text)))?.[0] || '';
const designWord = (f, id) => { const re = SAYS.find(([x]) => x === id)[1]; return NAMED_IN.map(([k]) => str(f[k]).match(re)?.[0]).find(Boolean); };
/** The design the idea, the question or the title names in words, or ''. */
export const namedDesign = (f = {}) => NAMED_IN.map(([k]) => designIn(f[k])).find(Boolean) || '';

/** The design the question points to, with the reason in words. A suggestion: you choose. */
export function suggestDesign(f = {}) {
  const said = namedDesign(f);
  if (said) return { id: said, why: `your ${NAMED_IN.find(([k]) => designIn(f[k]) === said)[1]} says “${designWord(f, said)}”` };
  const text = `${str(f.question)} ${str(f.idea)} ${str(f.I)} ${str(f.O)}`.toLowerCase();
  const works = /effect|does |reduce|improve|shorten|prevent|increase|versus|compared/.test(text);
  if (works && givenToAGroup(f) && !/risk factor|associat|determinant|sensitivity|specificity/.test(text)) return { id: 'crct', why: `it is given to a whole ${clusterUnit(f).one === 'cluster' ? 'place' : clusterUnit(f).one} or its staff, so places are randomised and not people` };
  if (/sensitivity|specificity|accura|diagnos(e|tic)|screening test/.test(text)) return { id: 'diagnostic', why: 'your question is about how well a test finds a condition' };
  if (/experience|perception|perceive|barrier|attitude|why do|views of/.test(text)) return { id: 'qualitative', why: 'your question asks about experience or reasons' };
  if (!str(f.I)) return { id: 'cross', why: 'your question has no intervention or exposure, so it asks how common something is' };
  if (/risk factor|associat|factors|related to|determinant|predict/.test(text)) return { id: 'cross', why: 'your question asks what goes with the outcome' };
  if (/effect|does |reduce|improve|shorten|prevent|supplement|treat|therapy|training|intervention|versus|compared/.test(text)) return { id: 'rct', why: 'your question asks whether something works' };
  return { id: 'cohort', why: 'your question compares people with and without an exposure' };
}

/** A design that shows what goes together, and not what causes what. */
export const showsAssociation = (f = {}) => ['cross', 'casecontrol', 'cohort'].includes(str(f.design) || namedDesign(f));
const EFFECT = /\b(?:the\s+)?(?:effect(?:s|iveness)?|impact|influence|efficacy)\s+of\s+([^.;]+?)\s+(?:on|upon|in improving|in increasing|in reducing)\s+/i;
/** "To evaluate the effect of X on Y" as a study that randomises nothing can say it: the association between X and Y. */
export const asAssociation = (text) => str(text).replace(new RegExp(EFFECT.source, 'gi'), (_, x) => `the association between ${x} and `);

// ---------- what each step starts with ----------

/** The question, from its four parts. */
export function questionFrom({ P, I, C, O, questionKind } = {}) {
  if (!str(P) || !str(O)) return '';
  if (questionKind === 'scoping') return str(I) ? `What evidence is available on ${mid(I)} among ${mid(P)} in ${mid(O)}?` : '';
  if (questionKind === 'qualitative') return `How do ${mid(P)} experience or understand ${mid(O)}?`;
  if (questionKind === 'descriptive' || !str(I)) return `What is the ${mid(O).replace(/^the /, '')} among ${mid(P)}?`;
  if (questionKind === 'exposure') return `Among ${mid(P)}, is ${mid(I)}${str(C) ? `, compared with ${mid(C)},` : ''} associated with ${mid(O)}?`;
  if (questionKind === 'diagnostic') return `Among ${mid(P)}, how well does ${mid(I)} identify ${mid(O)}${str(C) ? ` compared with ${mid(C)}` : ''}?`;
  return `Among ${mid(P)}, does ${mid(I)}${str(C) ? `, compared with ${mid(C)},` : ''} change ${mid(O)}?`;
}
export function titleFrom({ P, I, O, questionKind } = {}) {
  if (!str(P) || !str(O)) return '';
  if (questionKind === 'scoping') return str(I) ? `Evidence on ${mid(I)} among ${mid(P)} in ${mid(O)}: a scoping review` : '';
  return str(I) && !['descriptive','qualitative'].includes(questionKind) ? `${cap(mid(I))} and ${mid(O)} among ${mid(P)}` : `${cap(mid(O))} among ${mid(P)}`;
}
const JOIN = /[,;/]|\bor\b|\band\b/i;
const SKIP = /^(a|an|the|of|in|on|with|for|to|from|under|over|among|between|aged?|who|have|has|had|no|not|than|their|at|by|or|and|years?|months?|caring|working|attending|living|receiving|admitted|seen)$/i;
// Words that describe the study and not its subject: a search that asks for them finds little.
const WEAK = /^(?:structured|on-?site|monthly|weekly|daily|routine|usual|standard|clinical|acute|chronic|severe|mild|new|local|correct|complete|proper|appropriate|quality|level|levels|rates?|proportion|percentage|number|duration|length|prevalence|incidence|frequency|mean|average|change|changes|improvement|effect|effects|effectiveness|impact|use|using|months?|weeks?|days?|years?|only|high|low|early|late|primary|secondary|general|specific|based|given|trained|between|after|before|during|within|all|any|sick|other|oral|intensive|programme|program|intervention|outcomes?)$/i;
const MEASURED = /^(?:adherence|compliance|knowledge|attitudes?|practices?|awareness|uptake|utili[sz]ation|coverage)$/i;
/** One part of the question as its concepts: a short form on its own (IMCI), and the last words of its first phrase. */
function conceptsOf(value) {
  const phrase = str(value).replace(/\[[^\]]*\]/g, ' ').replace(/\([^)]*\)/g, ' ').split(JOIN)[0].split(/\b(?:among|in|at|for|with|on|by|to|from|during|after|who|that|than|aged?|versus|compared)\b/i).map((x) => x.trim()).filter(Boolean);
  const tidy = (x) => x.split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}-]/gu, '')).filter((w) => w && !SKIP.test(w) && !WEAK.test(w));
  // "Adherence to hand hygiene": the subject is hand hygiene, and adherence is only what is measured of it.
  const all = phrase.map(tidy).filter((x) => x.length);
  const head = all.find((x) => !x.every((w) => MEASURED.test(w))) || all[0] || [];
  const short = head.filter((w) => /^[A-Z][A-Z0-9-]{1,9}s?$/.test(w));
  const rest = head.filter((w) => !short.includes(w) && !/-trained$/i.test(w));
  return [...short, rest.slice(short.length ? -1 : -2).join(' ')].filter(Boolean);
}
/** The words the databases are searched with: two or three short concepts, never the whole question. */
export function searchFrom({ P, I, O } = {}) {
  const out = [];
  const add = (x, max) => { for (const y of conceptsOf(x)) if (out.length < max && !out.some((z) => z.toLowerCase().includes(y.toLowerCase()) || y.toLowerCase().includes(z.toLowerCase()))) out.push(y); };
  add(I, 2);
  if (out.length < 2) add(O, 2);
  if (out.length < 2) add(P, 2);
  return out.join(' AND ');
}
/**
 * What each database is really asked. The step's own words ("IMNCI AND mentorship") are looked for in
 * titles and abstracts, each subject by all its names: Europe PMC otherwise reads whole texts, and any
 * paper that mentions a word once comes back. Words with their own search signs are sent as typed.
 */
export function searchPlan(q) {
  const typed = str(q);
  if (/["()[\]:*]|\b(?:OR|NOT)\b/.test(typed)) return { pubmed: typed, epmc: typed, names: [], typed: true };
  let parts = typed.split(/\s+AND\s+/i).map((x) => x.trim()).filter(Boolean);
  // "IMCI mentorship" typed without AND: two subjects that both have other names.
  if (parts.length === 1) { const w = parts[0].split(/\s+/); if (w.length === 2 && w.every((x) => subjectOf(x))) parts = w; }
  // A line of plain words is not one name: the databases match those words themselves.
  if (parts.length === 1 && parts[0].split(/\s+/).length > 2) return { pubmed: typed, epmc: typed, names: [], typed: true };
  const names = parts.map((x) => namesOf(x));
  const sign = (x) => (/\s|-/.test(x) ? `"${x}"` : x);
  // A subject with no other name is asked for by its words, not as one fixed phrase.
  const any = (n) => (n.length === 1 ? n[0].split(/\s+/).join(' AND ') : n.map(sign).join(' OR '));
  return {
    pubmed: names.map((n) => `(${any(n)})`).join(' AND '),
    epmc: names.map((n) => `TITLE_ABS:(${any(n)})`).join(' AND '),
    names, typed: false,
  };
}
/** The papers with the subjects in their title first, then in the abstract, in the order they came otherwise. */
export function rankProposalRecords(papers, names = []) {
  if (!names.length) return papers.map(paper=>({paper,matched:null,total:0,score:null}));
  // "Sudan" is not "South Sudan", nor "Guinea" "New Guinea": another place with the same word in it.
  const has = (text, n) => n.some((x) => new RegExp(`(?<!\\b(?:south|north|east|west|new|equatorial)(?:ern)?[ -])(?<![\\p{L}\\p{N}])${x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ship$|ing$/, '')}`, 'iu').test(text));
  // How many of the subjects a paper is about comes first: one on every subject before one that only names the place.
  const about = (p) => names.filter((n) => has(`${str(p.title)} ${str(p.abstract)}`, n)).length;
  const score = (p) => about(p) * 10 + names.reduce((t, n) => t + (has(str(p.title), n) ? 3 : has(str(p.abstract), n) ? 1 : 0), 0);
  const all = papers.map((p, i) => [p, score(p), i, about(p)]).sort((a, b) => b[1] - a[1] || a[2] - b[2]);
  // Enough that are on every subject: the others are only noise.
  return all.map(([paper,score,,matched])=>({paper,score,matched,total:names.length}));
}

/** Historical default for callers wanting only the closest papers; discovery UI keeps all ranked records. */
export function nearestFirst(papers,names=[]){
  const ranked=rankProposalRecords(papers,names);
  const whole=ranked.filter(r=>r.total&&r.matched===r.total);
  return (names.length>1&&whole.length>=3?whole:ranked).map(r=>r.paper);
}

/** Other searches to try when one finds nothing: the same subjects by their other names, then the last concept dropped, one at a time. */
export function widerSearches(q) {
  const parts = str(q).split(/\s+AND\s+/).map((x) => x.trim()).filter(Boolean);
  const names = parts.map(withSynonyms);
  const out = [];
  const add = (x) => { if (x && x !== str(q) && !out.includes(x)) out.push(x); };
  add(names.join(' AND '));
  for (let k = parts.length - 1; k >= 1; k -= 1) add(names.slice(0, k).join(' AND '));
  if (parts.length === 1) { const w = parts[0].replace(/[()"]/g, '').split(/\s+/).filter((x) => !SKIP.test(x)); for (let k = w.length - 1; k >= 1; k -= 1) add(w.slice(-k).join(' ')); }
  return out.slice(0, 4);
}
export { aboutChildren };
export const isTrial = (f = {}) => ['rct', 'crct', 'stepped', 'beforeafter'].includes(f.design);
export const isRandomised = (f = {}) => ['rct', 'crct', 'stepped'].includes(f.design);

const v = (name, role, type, how = '', options = '') => ({ name, role, type, how, ...(options ? { options } : {}) });
export const VAR_ROLES = [['id', 'Tells records apart', 'يميز السجلات'], ['outcome', 'Outcome', 'النتيجة'], ['exposure', 'Exposure or treatment', 'التعرض أو العلاج'], ['confounder', 'May confuse the result', 'قد يشوش النتيجة'], ['background', 'Background', 'بيانات أساسية']];
export const VAR_TYPES = [['number', 'Number', 'رقم'], ['yesno', 'Yes / No', 'نعم / لا'], ['choice', 'Choice', 'اختيار'], ['date', 'Date', 'تاريخ'], ['text', 'Text', 'نص']];
/** An outcome with an amount in its name is a number; anything else starts as yes or no. */
const typeOf = (name) => (!/^\s*(proportion|percentage|prevalence|coverage)\b/i.test(name) && /duration|length|score|level|weight|height|count|number|\bage\b|days|hours|mean|time|concentration|z-?score|rate of growth|gain/i.test(name) ? 'number' : 'yesno');

const SEX = 'Male, Female';
/** The two numbers that tie a record to its place: without them no model can know the clusters. */
function idVars(f) {
  if (isRepeated(f)) { const one = groupUnit(f).one; return [v(`${cap(one)} number`, 'id', 'text', `The same number for one ${one} every time, never a name`), v('Observation number', 'id', 'text', 'One number for each time something is observed')]; }
  const u = clusterUnit(f);
  return [v(`${cap(u.one)} number`, 'id', 'text', `The same number for everyone in one ${u.one}`), v('Participant number', 'id', 'text', 'One number for each person, never a name')];
}
const CLUSTER_ID = /\b(cent(?:re|er)|clinic|ward|hospital|facility|school|village|cluster|unit|site|post|household|camp|communit\w*|district|kindergarten|orphanage)\b.*\b(id|number|code|identifier|name)\b|\bcluster\b/i;
/** The variables of a cluster design, with the two numbers added when they are not there. */
export function withIds(vars, f) {
  if (!grouped(f)) return vars;
  const [cluster, person] = idVars(f);
  const names = list(vars).map((x) => str(x.name).replace(/_/g, ' '));
  return [
    ...(names.some((n) => (isRepeated(f) ? /\b(?:worker|nurse|provider|staff|teacher)\b.*\b(?:id|number|code|identifier)\b/i : CLUSTER_ID).test(n)) ? [] : [cluster]),
    ...(names.some((n) => isRepeated(f) ? /\b(?:observation|opportunity|record|visit)\b.*\b(?:id|number|code|identifier)\b/i.test(n) : /\b(participant|patient|child|record|study|observation|person|worker)\b.*\b(id|number|code|identifier)\b/i.test(n)) ? [] : [person]),
    ...list(vars),
  ];
}
function clusterVars(f) {
  const O = mid(f.O).replace(/^the /, ''); const I = mid(f.I); const C = mid(f.C);
  const worker = isWorker(f.P); const teacher = /teacher/i.test(str(f.P));
  const arm = [I || 'intervention', C || 'usual practice'].map((x) => cap(x).replace(/,/g, ' ')).join(', ');
  return withIds([
    O && v(cap(O), 'outcome', typeOf(O)),
    f.design === 'stepped' ? v('Period', 'exposure', 'number', 'The period of the study, counted from the first') : null,
    v(f.design === 'stepped' ? 'Has the intervention started here?' : 'Arm', 'exposure', f.design === 'stepped' ? 'yesno' : 'choice', '', f.design === 'stepped' ? '' : arm),
    worker && v(teacher ? 'Post' : 'Job of the health worker', 'background', 'choice', '', teacher ? '' : 'Medical assistant, Nurse, Doctor, Other'),
    worker && v('Years of work', 'background', 'number'),
    (!(worker || teacher) || aboutChildren(f)) && v(aboutChildren(f) ? 'Age of the child in months' : 'Age in years', 'background', 'number'), (!(worker || teacher) || aboutChildren(f)) && v(aboutChildren(f) ? 'Sex of the child' : 'Sex', 'background', 'choice', '', SEX),
  ].filter(Boolean), f);
}
/** The variables of a study that compares people inside places without sharing them out by chance. */
function nestedVars(f) {
  const O = mid(f.O).replace(/^the /, ''); const I = mid(f.I);
  const worker = isWorker(f.P); const child = aboutChildren(f);
  const other = I ? 'confounder' : 'background';
  return withIds([
    O && v(cap(O), 'outcome', typeOf(O)),
    I && v(cap(I), 'exposure', 'yesno'),
    worker && v('Job of the health worker', other, 'choice', '', 'Medical assistant, Nurse, Doctor, Other'),
    worker && v('Years of work', other, 'number'),
    isRepeated(f) && v('Shift', other, 'choice', '', 'Morning, Evening, Night'),
    (!worker || child) && v(child ? 'Age of the child in months' : 'Age in years', other, 'number'),
    (!worker || child) && v(child ? 'Sex of the child' : 'Sex', other, 'choice', '', SEX),
  ].filter(Boolean), f);
}
/** Variables a model adjusts for: those with that role, as the researcher left them. */
const adjustable = (f) => list(f.vars).filter((x) => str(x.name) && x.role === 'confounder');
/** The variables an analysis adjusts for although they measure the exposure. */
export function adjustsForExposure(text, f) {
  const said = str(text).split(/(?<=[.!?])\s+|\n/).filter((x) => /\badjust|\bcovariat|\bcontroll?(?:ed|ing)? for\b|\bconfounder/i.test(x)).join(' ').toLowerCase();
  if (!said) return [];
  return list(f.vars).filter((x) => str(x.name) && x.role === 'exposure' && said.includes(str(x.name).toLowerCase())
    // "The odds ratio for mentorship, adjusted for age" names the exposure and adjusts for age.
    && new RegExp(`(?:adjust\\w*|covariat\\w*|control\\w*|confounders?)[^.]*${str(x.name).toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(said)).map((x) => str(x.name));
}

const LOOSE = /^(?:the|and|for|with|from|this|that|since|time|years?|months?|number|level|status|type|main|other|child|children|person|worker|workers|health)$/i;
/** The variables marked "may confuse the result" that the written analysis, which does adjust, leaves out. */
export function notAdjusted(f) {
  const said = str(f.analysis).split(/(?<=[.!?])\s+|\n/).filter((x) => /\badjust|\bcovariat|\bcontroll?(?:ed|ing)? for\b|\bconfounder/i.test(x)).join(' ').toLowerCase();
  if (!said || /\ball (?:the )?(?:measured |listed )?confounders?\b/.test(said)) return [];
  return adjustable(f).filter((x) => {
    const all = str(x.name).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3);
    const own = all.filter((w) => !LOOSE.test(w));
    return !(own.length ? own : all).some((w) => new RegExp(`(?<!\\p{L})${w.slice(0, Math.max(3, w.length - 2))}`, 'u').test(said));
  }).map((x) => str(x.name));
}

function analysisFrom(f) {
  const vars = list(f.vars).filter((x) => str(x.name));
  const outcome = vars.find((x) => x.role === 'outcome');
  const exposure = vars.find((x) => x.role === 'exposure');
  const others = adjustable(f).map((x) => mid(x.name));
  if (f.design === 'qualitative') return 'Interviews will be recorded, transcribed and read more than once. Two people will code them separately, agree on the codes, and group them into themes. Quotations will be given under each theme without names.';
  if (!outcome) return '';
  const number = outcome.type === 'number';
  if (isCluster(f)) return clusterAnalysis(f, outcome, others);
  if (isNested(f)) return nestedAnalysis(f, outcome, exposure, others);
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

/**
 * People in one health centre are more alike than people in two, so a cluster design is analysed with
 * a model that knows which centre each record came from. A chi-square or a t test would call chance a result.
 */
function clusterAnalysis(f, outcome, others) {
  const u = clusterUnit(f);
  const number = outcome.type === 'number';
  const stepped = f.design === 'stepped';
  const out = ['Numbers will be described with the mean and standard deviation, or the median and interquartile range when they are skewed. Categories will be given as counts and percentages, for each arm.'];
  out.push(`The main outcome, ${mid(outcome.name)}, will be compared between ${stepped ? `the periods with ${mid(f.I) || 'the intervention'} and those without it` : 'the arms'} with a mixed-effects ${number ? 'linear' : 'logistic'} regression that has a random effect for the ${u.one}${stepped ? ' and a fixed effect for each period, so that change over time is not taken for an effect' : ''}, because records from the same ${u.one} are not independent. The result will be given as ${number ? 'a difference in means' : 'an odds ratio, with the difference in percentages,'} with its 95% confidence interval. Generalised estimating equations with the ${u.one} as the cluster will be the check on it.`);
  out.push(`The model will adjust for the baseline value of the outcome in each ${u.one} where it was measured${others.length ? `, and for ${others.join(', ')}` : ''}. A small-sample correction will be used when there are fewer than about 40 ${u.many}, and the intracluster correlation will be reported.`);
  out.push(`Every ${u.one} will be analysed ${stepped ? 'in the order it was allocated to' : 'in the arm it was allocated to'} (intention to treat).`);
  out.push('Missing values will be counted and reported for each variable. A two-sided p value below 0.05 will be taken as significant.');
  return out.join(' ');
}
/** The same model where nothing is randomised: the groups are compared, and what differs between them is adjusted for. */
function nestedAnalysis(f, outcome, exposure, others) {
  const u = groupUnit(f);
  const number = outcome.type === 'number';
  const visits = !isRepeated(f) && isWorker(f.P) && /\bobserv|consultation|visits?\b/i.test([f.P, f.O, f.include, f.sampling, f.collect].map(str).join(' '));
  const effects = `a random effect for the ${u.one}${visits ? ' and for the health worker within it' : ''}`;
  const out = ['Numbers will be described with the mean and standard deviation, or the median and interquartile range when they are skewed. Categories will be given as counts and percentages.'];
  const why = visits ? `because the records of one health worker, and of one ${u.one}, are not independent` : `because records from the same ${u.one} are not independent`;
  if (exposure) {
    const groups = str(f.C) ? `those with ${mid(f.I)} and those with ${mid(f.C)}` : `the groups defined by ${mid(exposure.name)}`;
    out.push(`The main outcome, ${mid(outcome.name)}, will be compared between ${groups} with a multilevel ${number ? 'linear' : 'logistic'} regression that has ${effects}, ${why}. The result will be given as ${number ? 'a difference in means' : 'an odds ratio'} with its 95% confidence interval.`);
    if (others.length) out.push(`The model will adjust for ${others.join(', ')}.`);
  } else out.push(`The main outcome, ${mid(outcome.name)}, will be given as a ${number ? 'mean' : 'percentage'} with a 95% confidence interval from a multilevel ${number ? 'linear' : 'logistic'} regression that has ${effects}, ${why}.`);
  out.push('The intracluster correlation will be reported.');
  out.push('Missing values will be counted and reported for each variable. A two-sided p value below 0.05 will be taken as significant.');
  return out.join(' ');
}
/** What could mislead the reader of this design, and what is done about it. A start, to be made specific. */
export function limitationsFrom(f) {
  if (!designById(f.design)) return '';
  if (f.design === 'qualitative') return 'The findings describe the people who were interviewed and may not hold elsewhere. What people say to a researcher may differ from what they do, so the interviewer will not be someone they depend on.';
  const out = [];
  const watched = /\bobserv|\bwatch/i.test([f.collect, f.O, f.include, f.sampling].map(str).join(' ')) || isWorker(f.P);
  // The limitations say what the analysis in the plan really adjusts for, also when you wrote it yourself.
  const left = notAdjusted(f);
  const others = adjustable(f).filter((x) => !left.includes(str(x.name))).map((x) => mid(x.name));
  if (!isRandomised(f) && str(f.I) && f.design !== 'diagnostic') out.push(`Confounding: groups that were not made by chance may differ in other ways.${others.length ? ` The analysis adjusts for ${others.join(', ')}, but not for what was not measured.` : ' What may differ between them will be measured and adjusted for.'}`);
  if (watched) out.push('Observer effect: people may work better while they are watched. The first observations of each person can be left out, and observers will use the same checklist and will not know the group where that is possible.');
  out.push(f.design === 'crct' || f.design === 'stepped' ? `Selection: people are enrolled after their ${clusterUnit(f).one} is allocated, so the same rules of enrolment will be used in every ${clusterUnit(f).one} and refusals will be counted.` : 'Selection: those who come to the study site and agree to take part may differ from those who do not. Refusals and reasons will be counted and reported.');
  if (f.design === 'cross') out.push('Time: exposure and outcome are measured together, so the study cannot show which came first.');
  if (f.design === 'casecontrol') out.push('Recall: people with the outcome may remember an exposure better than those without it.');
  if (f.design === 'beforeafter') out.push('Time: other changes in the same months may explain a difference.');
  return out.join('\n\n');
}

/** Does this analysis plan forget the clusters? A chi-square or a t test with no word of a model for them. */
export const forgetsClusters = (text) => str(text) && !/mixed|random effect|random intercept|multilevel|hierarchical|\bGEE\b|generali[sz]ed estimating|cluster[- ](?:level|adjusted|robust)|clustered standard/i.test(str(text));

function samplingFrom(f) {
  const who = mid(f.P) || 'participants';
  const u = clusterUnit(f);
  const inside = `In each ${u.one}, everyone who meets the criteria will be invited, in the same way whichever arm the ${u.one} is in.`;
  return {
    crct: `${cap(u.many)} that meet the criteria will be listed, and the ${u.many} will be randomised to one of the two arms from a computer-generated list, made by someone who takes no part in enrolment. A whole ${u.one} is in one arm. The arm will be made known only after the baseline measurement. ${inside}`,
    stepped: `Every ${u.one} will begin without ${mid(f.I) || 'the intervention'}. The ${u.many} will be randomised to the step at which each one starts, from a computer-generated list, until all have it. The outcome will be measured in every ${u.one} in every period. ${inside}`,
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
  if (isReview(p) && f.questionKind==='scoping') return 'State whether ethics review is required under the institution’s rules, and how any sensitive information will be handled. State where the protocol will be published or registered, if applicable, and document amendments.';
  if (isReview(p)) return 'This review uses published studies only, so no ethics approval is needed. The protocol will be registered on PROSPERO before screening begins, and any later change will be dated and explained.';
  const out = ['The proposal will be submitted to [name of the ethics committee] and no data will be collected before its approval.'];
  const who = participantsOf(f);
  const u = clusterUnit(f);
  if (who.includes('head')) out.push(`The head of each ${u.one} will give written permission before the ${u.one} is randomised.`);
  if (who.includes('worker')) out.push('Each health worker will give written consent. What is recorded about their work will be reported for the whole group, never by name, and will not be used to judge anyone\'s work.'.replace('health worker', /teacher/i.test(str(f.P)) ? 'member of staff' : 'health worker'));
  if (who.includes('caregiver')) out.push(who.includes('worker')
    ? 'A parent or guardian will give written consent before anything is observed or recorded about their child.'
    : 'A parent or guardian will give written consent for each child, and children old enough to understand will be asked for their own agreement.');
  if (who.includes('patient')) out.push('Each participant will give written consent after the study is explained in their own language.');
  out.push('Taking part is voluntary, and refusing will not change the care anyone receives.');
  if (who.includes('worker') && (who.includes('caregiver') || who.includes('patient'))) out.push('If the research team sees a patient in danger or given the wrong care, they will tell the person in charge at once so that it is put right.');
  if (isTrial(f) && isProduct(f)) out.push('Harms will be recorded at every visit and reported to the committee, and the study will stop if the harm outweighs the benefit.');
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
      if (isReview(p) && f.questionKind === 'scoping' && I) return { general: `To map the available evidence on ${I} among ${P} in ${O}.`, aims: [`To identify relevant sources on ${I}.`, 'To describe the characteristics and findings of the included evidence.', 'To identify gaps in the available evidence.'] };
      if (isReview(p)) return {
        general: `To review the evidence on ${I ? `${I} and ${O}` : O} among ${P}.`,
        aims: [`To find every study of ${I ? `${I} and ${O}` : O} among ${P}.`, 'To judge the risk of bias of each study.', `To combine the results for ${O} where the studies allow it.`],
      };
      if (I && (f.questionKind==='exposure' || showsAssociation(f))) return {
        general: `To find out whether ${I} is associated with ${O} among ${P}.`,
        aims: [`To measure ${O} among ${P}.`, `To compare ${O} between those with ${I} and those with ${C || `no ${I}`}.`, `To describe what else goes with ${O}.`],
        hypothesis: `${cap(I)} is associated with ${O} among ${P}.`,
      };
      return I ? {
        general: `To find out whether ${I}${C ? `, compared with ${C},` : ''} changes ${O} among ${P}.`,
        aims: [`To measure ${O} among ${P}.`, `To compare ${O} between those with ${I} and those with ${C || `no ${I}`}.`, `To describe what else goes with ${O}.`],
        hypothesis: `${cap(I)} changes ${O} among ${P}${C ? `, compared with ${C}` : ''}.`,
      } : { general: `To describe the ${O} among ${P} and what goes with it.`, aims: [`To estimate the ${O}, with its 95% confidence interval.`, `To compare the ${O} by ${isWorker(f.P) && !aboutChildren(f) ? `the job and years of work of the ${/teacher/i.test(P) ? 'teachers' : 'health workers'}` : `age and sex${aboutChildren(f) ? ' of the child' : ''}`}.`] };
    }
    case 'design': return { design: suggestDesign(f).id, unit: isCluster(f) ? clusterUnit({ ...f, unit: '' }).many : '', include: P ? `${cap(P)} at the study site during the study period.` : '', sampling: samplingFrom(f) };
    case 'measures': {
      if (f.design === 'qualitative') return { vars: [v('Age', 'background', 'number'), v('Sex', 'background', 'choice', '', SEX)], analysis: analysisFrom(f), weak: limitationsFrom(f) };
      if (isCluster(f)) return { vars: clusterVars(f), analysis: analysisFrom(f), weak: limitationsFrom(f) };
      if (isNested({ ...f, vars: list(f.vars) })) return { vars: nestedVars(f), analysis: analysisFrom(f), weak: limitationsFrom(f) };
      const vars = [O && v(cap(O), 'outcome', typeOf(O)), I && v(cap(I), 'exposure', 'yesno'), v(aboutChildren(f) ? 'Age in months' : 'Age in years', I ? 'confounder' : 'background', 'number'), v('Sex', I ? 'confounder' : 'background', 'choice', '', SEX)].filter(Boolean);
      return { vars, analysis: analysisFrom(f), weak: limitationsFrom(f) };
    }
    case 'criteria': if(f.questionKind==='scoping')return {include:[P&&`Population: ${P}.`,I&&`Concept: ${I}.`,O&&`Context: ${O}.`].filter(Boolean).join('\n'),exclude:'',limits:''};return {
      include: [P && `Participants: ${P}.`, I && `Intervention or exposure: ${I}.`, C && `Comparison: ${C}.`, O && `Outcome: ${O}.`].filter(Boolean).join('\n'),
      exclude: 'Case reports, editorials, animal studies, and studies whose numbers for the outcome cannot be taken out.',
      limits: 'No limit on language or year.',
    };
    case 'search': if(f.questionKind==='scoping')return {
      sources:str(f.sources)||'',
      strategy:str(f.search)||searchFrom(f),
      selection:'Screen titles and abstracts, then full texts, using the defined PCC eligibility criteria. State how reviewers work and resolve disagreements. Chart the selected sources and document the flow of evidence.',
      items:['Author and year','Country and setting','Source type and purpose',I&&cap(I),O&&cap(O),'Key findings'].filter(Boolean).join('\n')
    };return {
      sources: 'PubMed, Europe PMC, Cochrane Library and Embase, with trial registers and the reference lists of included studies.',
      strategy: str(f.search) || searchFrom(f),
      selection: 'Two people will screen titles and abstracts separately, then the full texts. They will settle disagreements by discussion, or with a third person. The flow of studies will be shown in a PRISMA diagram.',
      items: ['Author and year', 'Country and setting', 'Design', 'Number of participants', I && cap(I), O && cap(O), 'Funding'].filter(Boolean).join('\n'),
    };
    case 'synth': if(f.questionKind==='scoping')return {rob:'',analysis:'Describe the characteristics and findings of the included evidence using descriptive counts and narrative mapping. State how any gaps will be identified. No pooled effect estimate is assumed.'};return {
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
  design: ['question', 'general'], sample: ['design', 'P', 'O'], measures: ['design', 'unit', 'I', 'C', 'O'],
  criteria: ['question'], search: ['search', 'question'], synth: ['O', 'include'], plan: ['design', 'P'], document: [],
};
// The fields a step holds. title, sample size, timeline and budget stay where the proposal always kept them.
const FIELDS = {
  idea: ['idea'], question: ['P', 'I', 'C', 'O', 'question', 'title', 'questionKind'], known: ['search', 'known'], gap: ['why', 'justificationEvidence', 'gap', 'benefit'],
  aims: ['general', 'aims', 'hypothesis'], design: ['design', 'unit', 'setting', 'include', 'exclude', 'sampling', 'given', 'harms', 'collect'],
  sample: [], measures: ['vars', 'analysis', 'weak'], criteria: ['include', 'exclude', 'limits'], search: ['sources', 'strategy', 'selection', 'items'],
  synth: ['rob', 'analysis'], plan: ['ethics', 'team'], document: [],
};
export const fieldsOf = (id) => FIELDS[id] || [];

const basis = (id, p, papers) => print((BUILT_ON[id] || []).map((k) => (k === 'papers' ? papers.map((x) => x.id).sort()
  // A question that stayed put while its parts changed is still a change for the steps built on it.
  : k === 'question' && staleWords(p).question ? [p.chain.f.question, partsOf(p.chain.f)] : p.chain?.f?.[k] ?? '')));

const oldApprovalFields = {idea:['idea','why'],gap:['gap'],aims:['general','aims','hypothesis','benefit']};
const approvalContent = (id,p,papers = [],fields=fieldsOf(id)) => print([
  ...fields.map(key => p.chain?.f?.[key] ?? ''),
  ...(id === 'known' ? [papers.map(x => x.id).sort()] : []),
  ...(id === 'sample' ? [p.sampleSizeText || ''] : []),
  ...(id === 'plan' ? [p.timeline || [], p.budget || [], p.currency || ''] : []),
]);
// The order and ownership of the same author text changed in v248. Upgrade only
// stamps matching the actual previous content (never silently approve a stale edit).
function migrateApprovalLayout(p,papers=[]) {
  if (!p?.chain || p.chain.approvalLayout === 2) return p;
  const approved={...(p.chain.approved||{})}, c=p.chain, f=c.f||{};
  const oldCurrent=id => !approved[id] || approved[id]===approvalContent(id,p,papers,oldApprovalFields[id]);
  const justificationReviewed = (!str(f.why) || (c.ok?.idea && oldCurrent('idea'))) &&
    (!str(f.benefit) || (c.ok?.aims && oldCurrent('aims'))) && !str(f.justificationEvidence);
  for (const id of Object.keys(oldApprovalFields)) {
    if (c.ok?.[id] && oldCurrent(id) && (id!=='gap'||justificationReviewed)) approved[id]=approvalContent(id,p,papers);
    else if (c.ok?.[id] && id==='gap' && !justificationReviewed && !approved[id]) approved[id]='review-justification-v2';
  }
  return {...p,chain:{...c,approved,approvalLayout:2}};
}
/** Older approvals are given a baseline before a local edit, not retroactively revoked. */
export function withApprovalBaseline(p,papers = []) {
  if (!p?.chain) return p;
  p=migrateApprovalLayout(p,papers);
  const approved = { ...(p.chain.approved || {}) };
  let changed = false;
  for (const id of Object.keys(p.chain.ok || {})) if (!approved[id]) {
    approved[id] = approvalContent(id,p,papers); changed = true;
  }
  return changed ? { ...p, chain:{ ...p.chain, approved } } : p;
}
export const emptyChain = () => ({ f: {}, auto: {}, ok: {}, made: {}, seen: ['idea'], papers: [], approved: {}, approvalLayout:2 });

const partsOf = (f) => print([...([f?.P, f?.I, f?.C, f?.O].map(str)),...(f?.questionKind?[f.questionKind]:[])]);
const timePrint = (t) => print(list(t).map((x) => [x.name, Number(x.months), str(x.start).slice(0, 7)]));

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
/** The months a text names, as { from, to } counted in months, or null. "July 2027 to January 2028", "March to August 2027". */
export function datesIn(text) {
  const t = str(text).toLowerCase();
  const at = (m, y) => Number(y) * 12 + MONTHS.indexOf(m.slice(0, 3));
  const range = t.match(new RegExp(`\\b${MONTH}\\.?\\s*,?\\s*(20\\d{2})?\\s*(?:to|until|till|through|and|-|–|—)\\s*${MONTH}\\.?\\s*,?\\s*(20\\d{2})\\b`));
  if (range) {
    const to = at(range[3], range[4]);
    let from = at(range[1], range[2] || range[4]);
    if (!range[2] && from > to) from -= 12;
    return from <= to ? { from, to } : null;
  }
  const one = t.match(new RegExp(`\\b${MONTH}\\.?\\s*,?\\s*(20\\d{2})\\b`));
  return one ? { from: at(one[1], one[2]), to: null } : null;
}
const monthOf = (x) => { const t = new Date(x); return Number.isNaN(t.getTime()) ? null : t.getUTCFullYear() * 12 + t.getUTCMonth(); };
const monthName = (n) => new Date(Date.UTC(Math.floor(n / 12), n % 12, 1)).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const FIELD_WORK = /recruit|data collection|field ?work|baseline|endline|follow[- ]?up|interven|enrol|mentor|survey|interviews?|observation/i;
const BEFORE_IT = /protocol|ethic|approval|permission|literature|plan/i;
// Teaching the observers and trying out the forms come before the field work, whatever their names share with it.
const READYING = (name) => (/\btrain/i.test(name) && /\b(?:observ|(?:data )?collect|enumerat|assess|interviewer|surveyor|research|team|standardi)/i.test(name))
  || (/\bpilot|\bpre-?test|\bstandardi[sz]|\bprepar|\b(?:hir|recruit)(?:e|ing|ment)? (?:of )?(?:the )?(?:observers|data collectors|enumerators|assistants|research)/i.test(name) && !/\bdata collection\b|\bfield ?work\b/i.test(name));
const fieldPhases = (timeline) => list(timeline).filter((x) => FIELD_WORK.test(str(x.name)) && !BEFORE_IT.test(str(x.name)) && !READYING(str(x.name)));
/** The first month work can start in: this one, or the next when this one is nearly over. */
export const firstMonth = (now = Date.now()) => monthOf(now) + (new Date(now).getUTCDate() > 20 ? 1 : 0);
const dated = (phases, start) => buildTimeline(phases, start).map((x) => ({ ...x, start: x.start.toISOString(), end: x.end.toISOString() }));

/** The usual phases, placed so that the field work falls on the months given in the design step. Null when it names none. */
export function timelineFrom(f, phases = DEFAULT_PHASES, now = Date.now()) {
  const when = datesIn(f?.setting);
  if (!when) return null;
  const at = phases.findIndex((x) => fieldPhases([x]).length);
  if (at < 0) return null;
  const list2 = phases.map((x) => ({ name: x.name, months: Number(x.months) || 1 }));
  if (when.to != null && fieldPhases(phases).length === 1) list2[at].months = when.to - when.from + 1;
  // Nothing can start before this month: work that does not fit before the field work then shows as a clash, with a shorter plan offered.
  const start = Math.max(when.from - list2.slice(0, at).reduce((a, x) => a + x.months, 0), firstMonth(now));
  return dated(list2, new Date(Date.UTC(Math.floor(start / 12), start % 12, 1, 12)));
}
/**
 * When the work before the field work is too long for the months left, the same steps made shorter:
 * { phases, months } to be offered, { late: true } when even one month for each is too long, or null.
 */
export function shorterSteps(p, now = Date.now()) {
  const when = datesIn(p?.chain?.f?.setting);
  const phases = list(p?.timeline);
  const at = phases.findIndex((x) => fieldPhases([x]).length);
  if (!when || at < 1) return null;
  const left = when.from - firstMonth(now);
  const before = phases.slice(0, at).map((x) => Number(x.months) || 1);
  if (before.reduce((a, x) => a + x, 0) <= left) return null;
  if (left < at) return { late: true };
  while (before.reduce((a, x) => a + x, 0) > left) before[before.indexOf(Math.max(...before))] -= 1;
  const next = phases.map((x, i) => ({ name: x.name, months: i < at ? before[i] : Number(x.months) || 1 }));
  return { phases: next, months: left, timeline: dated(next, new Date(Date.UTC(Math.floor(firstMonth(now) / 12), firstMonth(now) % 12, 1, 12))) };
}
/** The field work of a timeline, in months: { from, to }, or null. */
export function fieldWork(timeline) {
  const some = fieldPhases(timeline);
  if (!some.length) return null;
  return { from: Math.min(...some.map((x) => monthOf(x.start))), to: Math.max(...some.map((x) => monthOf(endMonth(x)))) };
}

/** A proposal with a chain. One written before the chain existed keeps its text, and the steps start from it. */
export function withChain(p, project = null) {
  if (p.chain) return p;
  const pico = p.pico || {};
  const f = {
    P: str(pico.population), I: str(pico.intervention), C: str(pico.comparator), O: str(pico.outcome),
    question: str(project?.question), title: str(p.title), gap: str(p.sections?.gap),
    ...(list(p.named).length ? { vars: p.named.map((x) => v(x.name, x.role, typeOf(x.name) === 'number' ? 'number' : 'text')) } : p.variables ? { vars: str(p.variables).split('\n').map(str).filter(Boolean).map((name) => v(name, 'background', typeOf(name) === 'number' ? 'number' : 'text')) } : {}),
  };
  const kept = Object.fromEntries(Object.entries(f).filter(([, x]) => (Array.isArray(x) ? x.length : x)));
  // "Zinc in diarrhoea (test 2)" is the project's name; the idea is what stands before the brackets.
  if (project && !project.question && project.name) kept.idea = str(project.name).replace(/\s*[([][^()[\]]*[)\]]\s*$/, '');
  if (project?.question) kept.idea = str(project.question);
  if (kept.vars) kept.vars = kept.vars.map((x) => (isIdName(x.name) ? { ...x, role: 'id', type: 'text' } : x));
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
  p=migrateApprovalLayout(p,papers);
  const c = { ...emptyChain(), ...p.chain };
  let next = { ...p, chain: { ...c, f: { ...c.f }, auto: { ...c.auto }, ok: { ...c.ok }, made: { ...c.made }, held: { ...(c.held || {}) } } };
  const ch = next.chain;
  for (const step of stepsOf(next)) {
    if (!ch.seen.includes(step.id)) continue;
    // A field drafted from another of the same step (the title, the analysis) is worked out after it.
    for (let turn = 0; turn < 2; turn += 1) {
      const draft = draftOf(step.id, next);
      for (const [k, value] of Object.entries(draft)) {
        const have = ch.f[k];
        // A question or a title you accepted, or took from the AI, stays put. The step offers to write it again.
        if ((k === 'question' || k === 'title') && str(have) && (ch.ok.question || same(have, ch.held?.[k]?.value))) continue;
        const untouched = k in ch.auto ? same(have, ch.auto[k]) : !(Array.isArray(have) ? have.length : str(have));
        if (untouched) { ch.f[k] = value; ch.auto[k] = value; }
      }
    }
    // Nothing of yours in it: it was carried forward whole, so there is nothing for you to look at again.
    if (ch.ok[step.id] && !ownFields(step.id, next).length && step.id !== 'sample' && !ch.phaseReviewed?.[step.id]) {
      ch.ok[step.id] = basis(step.id,next,papers);
      if(ch.approved?.[step.id])ch.approved={...ch.approved,[step.id]:approvalContent(step.id,next,papers)};
    }
  }
  const f = ch.f;
  // Which parts the question and the title were written from, so a later change of a part is noticed.
  ch.from = { ...(ch.from || {}) };
  for (const k of ['question', 'title']) if (!str(f[k])) delete ch.from[k]; else if (ch.from[k]?.value !== f[k]) ch.from[k] = { value: f[k], on: partsOf(f) };
  // Which roles the analysis and the limitations were written for, so a later change of a role is noticed.
  for (const k of ['analysis', 'weak']) {
    if (!str(f[k])) delete ch.from[k];
    else if (ch.from[k]?.value !== f[k]) ch.from[k] = { value: f[k], on: rolesOf(f) };
  }
  if (ch.seen.includes('plan') && !isReview(next)) {
    // The timeline follows the months of the place and time until you change it.
    const plain = list(next.timeline).map((x) => [x.name, Number(x.months)]);
    const mine = ch.time ? ch.time !== timePrint(next.timeline) : !same(plain, DEFAULT_PHASES.map((x) => [x.name, x.months]));
    const made = mine ? null : timelineFrom(f);
    if (made) { next.timeline = made; ch.time = timePrint(made); }
  }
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

/** The question and the title that were written before one of the four parts changed: { question, title } as the parts would write them now. */
export function staleWords(p) {
  const c = p?.chain || {}; const f = c.f || {}; const out = {};
  for (const [k, make] of [['question', questionFrom], ['title', titleFrom]]) {
    const was = c.from?.[k]; const now = make(f);
    if (str(f[k]) && was && was.on !== partsOf(f) && now && now !== str(f[k])) out[k] = now;
  }
  return out;
}
const rolesOf = (f) => print(list(f?.vars).filter((x) => str(x.name) && ['outcome', 'exposure', 'confounder'].includes(x.role)).map((x) => `${x.role}:${str(x.name).toLowerCase()}`).sort());
/**
 * The analysis and the limitations that were written (by you or by the AI) before a variable changed its role:
 * { analysis, weak } as the variables would write them now, or {} when both still follow (report on 1.0.224, N6).
 */
export function staleAnalysis(p) {
  const c = p?.chain || {}; const f = c.f || {}; const out = {};
  if (isReview(p) || !list(f.vars).length) return out;
  const now = rolesOf(f);
  const plan = analysisFrom(f);
  const own = (k) => str(f[k]) && !(k in (c.auto || {}) && same(f[k], c.auto[k]));
  const settled = (k) => c.from?.[k]?.fine === now;
  const old = (k) => Boolean(c.from?.[k]?.on) && c.from[k].on !== now;
  if (own('analysis') && !settled('analysis') && (old('analysis') || notAdjusted(f).length) && plan && plan !== str(f.analysis)) out.analysis = plan;
  if (own('weak') && !settled('weak') && old('weak')) { const weak = limitationsFrom(out.analysis ? { ...f, analysis: out.analysis } : f); if (weak && weak !== str(f.weak)) out.weak = weak; }
  return out;
}
/** The words still fit the variables as they are now. */
export function keepAnalysis(p, papers = []) {
  const from = { ...(p.chain?.from || {}) };
  const now = rolesOf(p.chain?.f);
  for (const k of ['analysis', 'weak']) if (from[k]) from[k] = { ...from[k], fine: now };
  return settle({ ...p, chain: { ...p.chain, from } }, papers);
}

/** The fields of a step that hold your own words, not the app's draft. */
export function ownFields(id, p) {
  const c = p?.chain || {};
  return fieldsOf(id).filter((k) => { const x = c.f?.[k]; return (Array.isArray(x) ? x.length : str(x)) && !(k in (c.auto || {}) && same(x, c.auto[k])); });
}

/** A guess the AI marked in [brackets] is a question to you: it never goes on into the proposal by itself. */
export const guessesIn = (f = {}) => [...new Set(['P', 'I', 'C', 'O', 'question', 'title'].flatMap((k) => blanksIn(f[k])))];

/** What a step still needs before it can hand on its output, in plain words. */
export function needs(id, p, papers = []) {
  const f = p?.chain?.f || {};
  const out = [];
  const want = (ok, en, ar) => { if (!ok) out.push({ en, ar }); };
  if (id === 'idea') want(str(f.idea) || str(f.question), 'your idea or question', 'فكرتك أو سؤالك');
  if (id === 'question') { want(str(f.P), 'who it is about', 'الفئة'); want(str(f.O), f.questionKind==='scoping'?'the context':'the outcome', f.questionKind==='scoping'?'السياق':'النتيجة'); if(f.questionKind==='scoping')want(str(f.I),'the concept','المفهوم'); want(str(f.question), 'the question', 'السؤال'); for (const b of guessesIn(f)) want(false, `your decision on ${b}`, `قرارك بشأن ${b}`); }
  if (id === 'known') { want(papers.length >= 3, `at least 3 papers (you have ${papers.length})`, `ثلاث أوراق على الأقل (لديك ${papers.length})`); want(str(f.known), 'the review of what they say', 'مراجعة ما تقوله'); }
  if (id === 'gap') want(str(f.gap), 'the gap', 'الفجوة');
  if (id === 'aims') { want(str(f.general), 'the general objective', 'الهدف العام'); want(list(f.aims).some(str), 'one specific objective', 'هدف محدد واحد'); }
  if (id === 'design') { want(designById(f.design), 'the design', 'التصميم'); want(str(f.setting), 'the place', 'المكان'); want(str(f.include), 'who can take part', 'من يشارك'); }
  if (id === 'sample') want(str(p?.sampleSizeText), 'the sample size', 'حجم العينة');
  if (id === 'measures') { want(list(f.vars).filter((x) => str(x.name)).length >= 2, 'two variables', 'متغيران'); want(str(f.analysis), 'the analysis plan', 'خطة التحليل'); }
  if (id === 'criteria') want(str(f.include), 'what counts', 'معايير القبول');
  if (id === 'search') { want(str(f.sources), 'the databases', 'قواعد البيانات'); want(str(f.strategy), 'the search words', 'كلمات البحث'); }
  if (id === 'synth') { want(str(f.rob), f.questionKind==='scoping'?'whether critical appraisal is planned, and why':'how bias is judged', f.questionKind==='scoping'?'هل سيُجرى تقييم نقدي ولماذا':'تقييم التحيز'); want(str(f.analysis), f.questionKind==='scoping'?'how evidence is mapped':'how results are combined', f.questionKind==='scoping'?'طريقة رسم خريطة الأدلة':'طريقة الدمج'); }
  if (id === 'plan') { want(str(f.ethics), 'the ethics paragraph', 'فقرة الأخلاقيات'); want(list(p?.timeline).length, 'the timeline', 'الجدول الزمني'); }
  return out;
}

/**
 * Where each step stands: 'done', 'check' (something before it changed after you confirmed it, and it
 * holds your own words), 'now' (the first one open) or 'later'.
 */
export function chainState(p, papers = []) {
  p=migrateApprovalLayout(p,papers);
  const c = p?.chain || emptyChain();
  const body = stepsOf(p).filter((x) => x.id !== 'document');
  const steps = body.map((x) => {
    const left = needs(x.id, p, papers);
    const okd = Boolean(c.ok?.[x.id]) && !left.length;
    const state = !okd ? 'later' : c.ok[x.id] !== basis(x.id,p,papers) || (c.approved?.[x.id] && c.approved[x.id] !== approvalContent(x.id,p,papers)) ? 'check' : 'done';
    return { ...x, left, state, out: outputOf(x.id, p, papers) };
  });
  const at = steps.findIndex((x) => x.state === 'later');
  if (at !== -1) steps[at].state = 'now';
  const check = steps.filter(x => x.state === 'check').map(x => x.id);
  const all = at === -1 && check.length === 0;
  steps.push({ ...DOC, left: [], state: all ? 'now' : 'later', out: '' });
  const done = steps.filter(x => x.state === 'done').length;
  return { steps, done, total: body.length, all, next: at === -1 ? check[0] || 'document' : steps[at].id, check };
}

/** One line of what a step hands on. */
export function outputOf(id, p, papers = []) {
  const f = p?.chain?.f || {};
  const n = (k, one, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
  switch (id) {
    case 'idea': return cut(f.idea || f.question);
    case 'question': return cut(f.question);
    case 'known': return papers.length ? `${n(papers.length, 'paper')} kept${str(f.known) ? ', review written' : ''}` : '';
    case 'gap': return cut(f.gap);
    case 'aims': return str(f.general) ? cut(f.general) : '';
    case 'design': return [designById(f.design)?.en, str(f.setting) && `at ${str(f.setting)}`].filter(Boolean).join(' ');
    case 'sample': return cut(sampleHeadline(p?.sampleSizeText), 90);
    case 'measures': { const k = list(f.vars).filter((x) => str(x.name)).length; return k ? `${n(k, 'variable')}, analysis planned` : ''; }
    case 'criteria': return cut(f.include);
    case 'search': return cut(f.strategy);
    case 'synth': return cut(f.analysis);
    case 'plan': { const m = list(p?.timeline).reduce((a, x) => a + (Number(x.months) || 0), 0); return m ? `${n(m, 'month')}${list(p.budget).length ? `, budget ${money(budgetTotal(p), p.currency)}` : ''}` : ''; }
    default: return '';
  }
}

const touch = (p, id) => ({ ...p, chain: { ...emptyChain(), ...p.chain, seen: [...new Set([...list(p.chain?.seen), 'idea', id])] } });
/** Opens a step: its first draft is filled in from the steps before it. */
export const openStep = (p, id, papers = []) => settle(touch(p, id), papers);
/** Changes fields of the chain, and carries the change forward. */
export const setFields = (p, change, papers = []) => { const base=withApprovalBaseline(p,papers); return settle({...base,chain:{...emptyChain(),...base.chain,f:{...(base.chain?.f||{}),...change}}},papers); };
/** Confirms a step: its output is handed to the next one. */
export function confirmStep(p, id, papers = []) {
  const at = touch(p, id);
  const ready = settle(at, papers);
  if(needs(id,ready,papers).length)return ready;
  return { ...ready, chain: { ...ready.chain, ok: { ...ready.chain.ok, [id]: basis(id, ready, papers) }, approved:{...(ready.chain.approved||{}),[id]:approvalContent(id,ready,papers)} } };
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
  return ['| Variable | Role | Type | How it is measured |', '|---|---|---|---|', ...vars.map((x) => `| ${[x.name, role(x.role), type(x.type), [x.how, x.type === 'choice' && str(x.options)].filter((y) => str(y)).join(': ')].map((t) => str(t).replace(/\|/g, '/')).join(' | ')} |`)].join('\n');
}

export function sectionsFrom(p) {
  const f = p?.chain?.f || {};
  const seen = new Set(list(p?.chain?.seen));
  const design = designById(f.design);
  const aims = paras(f.question && `The research question is: ${str(f.question)}`, sub('General objective', stop(f.general)), sub('Specific objectives', bullets(f.aims)), sub('Hypothesis', stop(f.hypothesis)));
  const designText = design && seen.has('design') ? paras(`This will be a ${mid(design.en)}${isCluster(f) ? ` in which the ${clusterUnit(f).many} are the clusters` : ''}.`.replace(/\ba stepped/, 'a stepped')
    + (isRandomised(f) ? ` The protocol follows SPIRIT, and the results will be reported with ${/extension/.test(design.guide) ? 'the ' : ''}${design.guide}.` : ` It will be reported with the ${design.guide} checklist.`)) : '';
  const people = paras(sub('Who can take part', f.include), sub('Who cannot', f.exclude), sub(isRandomised(f) ? 'Randomisation and enrolment' : 'How they are chosen', f.sampling));
  const measures = paras(sub('Variables', variableTable(f)), sub('How the data are collected', f.collect));
  // What the papers leave open is said once, in the gap, not in every part before it.
  const [why, known, gap] = gapOnce([paras(f.why, f.justificationEvidence), str(f.known), str(f.gap)]);
  const methods = paras(sub('Study design', designText), sub('Place and time', f.setting && stop(f.setting)), sub('What is given', isTrial(f) ? f.given : ''), people, sub('Sample size', p?.sampleSizeText), measures, sub('Analysis', f.analysis), sub('Limitations', f.weak));
  const out = {
    thesis: { background: why, gap, question: aims, litreview: known, methods, ethics: str(f.ethics), significance: str(f.benefit) },
    sr: {
      rationale: paras(why, known, gap, f.benefit), question: aims, eligibility: paras(sub('Included', f.include), sub('Excluded', f.exclude), sub('Limits', f.limits)),
      sources: paras(f.sources, f.strategy && `Search words for PubMed: ${str(f.strategy)}`), selection: paras(f.selection, sub('Taken from each study', bullets(str(f.items).split('\n')))),
      rob: str(f.rob), synthesis: str(f.analysis), registration: str(f.ethics),
    },
    clinical: {
      background: paras(why, known, gap, f.benefit), objectives: aims, design: paras(designText, f.setting && `The study will take place at ${stop(f.setting)}`), participants: people,
      intervention: paras(f.I && `${isTrial(f) || !design ? 'Intervention' : 'Exposure'}: ${stop(f.I)}`, f.C && `Comparison: ${stop(f.C)}`, f.given), samplesize: str(p?.sampleSizeText), analysis: paras(measures, f.analysis, sub('Limitations', f.weak)), ethics: str(f.ethics),
    },
    grant: { summary: paras(why, f.general, f.benefit), need: paras(why, known, gap), aims, methods, impact: str(f.benefit), team: str(f.team) },
  }[p?.templateId] || {};
  return Object.fromEntries(Object.entries(out).filter(([, x]) => x));
}

/** Sections you rewrote in the editor, which no longer follow the steps. */
export const ownSections = (p) => Object.keys(sectionsFrom(p)).filter((id) => str(p.sections?.[id]) && str(p.sections[id]) !== str(p.chain?.made?.[id]));
/** Gives a section back to the steps. */
export function followSteps(p, id, papers = []) { const sections = { ...p.sections }; delete sections[id]; return settle({ ...p, sections }, papers); }

/** Which step a section is written in, so an empty one says where to go. */
const SECTION_STEP = {
  background: 'gap', rationale: 'gap', need: 'gap', summary: 'gap', gap: 'gap', question: 'aims', objectives: 'aims', aims: 'aims', litreview: 'known', significance: 'gap', impact: 'gap',
  methods: 'design', design: 'design', participants: 'design', intervention: 'design', samplesize: 'sample', analysis: 'measures', ethics: 'plan', team: 'plan',
  eligibility: 'criteria', sources: 'search', selection: 'search', rob: 'synth', synthesis: 'synth', registration: 'plan',
};

/** What stands between the proposal and a committee: empty sections, and blanks only you can fill. */
export function openPoints(p, papers = []) {
  const t = templateOf(p);
  const out = [];
  if (p?.importCitationPending) out.push({step:'document',en:'Imported reference numbering is not reconciled with linked papers. Verify references before sharing.',ar:'ترقيم المراجع المستوردة غير مطابق للمراجع المرتبطة. تحقّق منها قبل المشاركة.'});
  if (!str(p?.title)) out.push({ step: 'question', en: 'The title is empty', ar: 'العنوان فارغ' });
  for (const x of t.sections) if (x.id !== 'title' && !str(p?.sections?.[x.id])) out.push({ step: SECTION_STEP[x.id] || 'document', en: `“${x.name}” is empty`, ar: `«${x.name}» فارغ` });
  if (!isReview(p) && !str(p?.sampleSizeText)) out.push({ step: 'sample', en: 'There is no sample size', ar: 'لا يوجد حجم عينة' });
  if (!papers.length && !list(p?.litRefs).length) out.push({ step: 'known', en: 'There are no references', ar: 'لا توجد مراجع' });
  const seenBlank = new Set();
  const blanks = (text, step, where, whereAr) => { for (const b of blanksIn(text)) { if (seenBlank.has(b)) continue; seenBlank.add(b); out.push({ step, en: `Fill in ${b} in ${where}`, ar: `املأ ${b} في ${whereAr}`, blank: true }); } };
  blanks(p?.title, 'question', 'the title', 'العنوان');
  for (const x of t.sections) if (x.id !== 'title') blanks(p?.sections?.[x.id], SECTION_STEP[x.id] || 'document', `“${x.name}”`, `«${x.name}»`);
  blanks(p?.sampleSizeText, 'sample', 'the sample size', 'حجم العينة');
  blanks([...list(p?.timeline), ...list(p?.budget)].map((x) => x?.name).join('\n'), 'plan', 'the timeline and budget', 'الجدول الزمني والميزانية');
  if (!isReview(p) && p?.chain) {
    blanks(consentForm(p), 'document', 'the consent form', 'نموذج الموافقة');
    blanks(dataForm(p), 'measures', 'the data collection form', 'نموذج جمع البيانات');
  }
  out.push(...mismatches(p), ...citationPoints(p, papers));
  for (const id of chainState(p, papers).check) { const x = stepById(p, id); out.push({ step: id, en: `“${x.en}” was written before a change above it. Look at it once more`, ar: `كُتبت «${x.ar}» قبل تغيير في خطوة سابقة. راجعها مرة أخرى` }); }
  return out;
}
/**
 * Placeholders left in a text, such as [name of the ethics committee] or [DECIDE: which ward]. A citation
 * number like [3] or [2-4, 7] is not one, nor is a formula or a page break.
 */
export const blanksIn = (text) => [...new Set((str(text).match(/\[[^\][]{2,400}\](?!\()/g) || []).map((x) => x.replace(/\s+/g, ' ')))]
  .filter((x) => /\p{L}/u.test(x) && !/[√=²±×]/.test(x) && x !== '[pagebreak]');

const GUIDES = [['CONSORT', /\bCONSORT\b/], ['STROBE', /\bSTROBE\b/], ['STARD', /\bSTARD\b/], ['COREQ', /\bCOREQ\b/], ['TREND', /\bTREND\b/], ['PRISMA', /\bPRISMA\b/]];
const DESIGN_WORDS = [
  ['stepped', /stepped[- ]wedge/i], ['crct', /cluster[- ]randomi[sz]ed/i], ['casecontrol', /case[- ]control/i], ['cross', /cross[- ]sectional/i],
  ['cohort', /\bcohort (?:study|design)/i], ['beforeafter', /before[- ]and[- ]after|pre[- ]?post/i], ['qualitative', /\bqualitative study/i],
];
/** Where one part of the proposal says something another part does not: the design, the guideline, the dates. */
export function mismatches(p, now = Date.now()) {
  const f = p?.chain?.f || {};
  if (!p?.chain || isReview(p) || !designById(f.design)) return [];
  const out = [];
  const add = (step, en, ar) => out.push({ step, en, ar, differs: true });
  const design = designById(f.design);
  const sections = Object.entries(p.sections || {}).filter(([k]) => !['litreview', 'background', 'gap', 'rationale', 'need', 'summary'].includes(k)).map(([, x]) => str(x)).join('\n');
  const u = clusterUnit(f);
  const people = /\b(?:participants?|patients?|children|infants|individuals|women|mothers|(?:health )?workers|nurses|people)\b[^.]{0,60}\b(?:allocated|assigned|randomi[sz]ed)\b|\brandomi[sz](?:e|ing) (?:the )?(?:participants|patients|children|individuals|people)\b|\bindividual(?:ly)? randomi/i;
  const chance = new RegExp(`${people.source}|\\b(?:allocated|assigned) (?:at random|randomly)\\b|\\brandomly (?:allocated|assigned)\\b|\\b(?:will be|are) randomi[sz]ed\\b`, 'i');
  const spoken = [f.sampling, f.given].map(str).join('\n').split(/(?<=[.!?])\s+|\n/);
  if (isCluster(f) && spoken.some((x) => people.test(x) && !new RegExp(`\\b(?:${u.one}|${u.many}|clusters?|cent(?:re|er)s?|wards?|schools?|villages?|clinics?|facilit(?:y|ies)|hospitals?)\\b[^.]{0,40}\\b(?:allocated|assigned|randomi[sz]ed)`, 'i').test(x))) add('design', `The design randomises ${u.many}, but the text says that people are allocated one by one`, `التصميم يوزع ${u.many} عشوائيًا، لكن النص يقول إن الأفراد يوزعون واحدًا واحدًا`);
  if (!isRandomised(f) && spoken.some((x) => chance.test(x) && !/\bnot\b|\bno\b/i.test(x))) add('design', `The text speaks of random allocation, but the design is a ${mid(design.en)}`, `يذكر النص توزيعًا عشوائيًا، بينما التصميم ${design.ar}`);
  const named = `${str(p.title)}\n${str(f.general)}`;
  const other = DESIGN_WORDS.find(([id, re]) => id !== f.design && re.test(named));
  if (other && !DESIGN_WORDS.some(([id, re]) => id === f.design && re.test(named))) add('design', `The title or the objective names a ${mid(designById(other[0]).en)}, but the design step says ${mid(design.en)}`, `يذكر العنوان أو الهدف ${designById(other[0]).ar}، بينما خطوة التصميم تقول ${design.ar}`);
  if (showsAssociation(f) && [f.general, ...list(f.aims)].some((x) => EFFECT.test(str(x)))) add('aims', `The objectives speak of an effect, but a ${mid(design.en)} shows an association`, `الأهداف تتحدث عن أثر، بينما ${design.ar} تُظهر ارتباطًا`);
  const guide = design.guide.split(' ')[0];
  for (const [name, re] of GUIDES) if (name !== guide && re.test(sections)) add('design', `The text names ${name}, but a ${mid(design.en)} is reported with ${/extension/.test(design.guide) ? 'the ' : ''}${design.guide}`, `يذكر النص ${name}، لكن ${design.ar} يُبلَّغ عنها وفق ${design.guide}`);
  if (isCluster(f) && /\bCONSORT\b/.test(sections) && !/CONSORT[^.]{0,60}(?:extension|cluster|stepped)|(?:extension|cluster|stepped)[^.]{0,60}CONSORT/i.test(sections)) add('design', `Name the ${design.guide}, not CONSORT alone`, `اذكر ${design.guide} لا CONSORT وحدها`);
  const stale = staleWords(p);
  for (const [k, en, ar] of [['question', 'The question', 'السؤال'], ['title', 'The title', 'العنوان']]) if (stale[k]) add('question', `${en} was written before you changed its parts. Check that it still says the same`, `كُتب ${ar} قبل أن تغيّر أجزاءه. تحقق أنه ما زال مطابقًا`);
  const oldPlan = staleAnalysis(p);
  if (oldPlan.analysis || oldPlan.weak) add('measures', `${oldPlan.analysis && oldPlan.weak ? 'The analysis and the limitations were' : oldPlan.analysis ? 'The analysis was' : 'The limitations were'} written before a variable changed its role. The step has them ready, updated`, 'كُتب التحليل أو المحددات قبل تغيير دور أحد المتغيرات. الخطوة تعرضها محدّثة');
  for (const name of adjustsForExposure(f.analysis, f)) add('measures', `The analysis adjusts for “${name}”, which measures the exposure itself. Take it out`, `يضبط التحليل «${name}» وهو يقيس التعرض نفسه. احذفه`);
  for (const name of isRandomised(f) ? [] : notAdjusted(f)) add('measures', `“${name}” is marked “May confuse the result”, but the analysis does not adjust for it`, `«${name}» مُعلَّم أنه قد يشوش النتيجة، لكن التحليل لا يضبطه`);
  if (isNested(f) && forgetsClusters(f.analysis)) add('measures', `Records from one ${groupUnit(f).one} are alike, and the analysis does not take that into account. Use a multilevel model or GEE`, `سجلات ${groupUnit(f).one} الواحد متشابهة، والتحليل لا يأخذ ذلك في الحسبان. استخدم نموذجًا متعدد المستويات أو GEE`);
  const begins = monthOf(list(p.timeline)[0]?.start);
  if (begins != null && begins < monthOf(now)) add('plan', `The timeline starts in ${monthName(begins)}, which has passed`, `يبدأ الجدول الزمني في ${monthName(begins)}، وقد مضى`);
  if (isCluster(f) && forgetsClusters(f.analysis)) add('measures', `The analysis does not take the ${u.many} into account. Use a mixed model or GEE`, `التحليل لا يأخذ ${u.many} في الحسبان. استخدم نموذجًا مختلطًا أو GEE`);
  if (isCluster(f) && str(p.sampleSizeText) && !/cluster|design effect|intra-?cluster|\bICC\b/i.test(str(p.sampleSizeText)) && !new RegExp(`\\b${u.many}\\b`, 'i').test(str(p.sampleSizeText))) add('sample', `The sample size does not say how many ${u.many} are needed`, `حجم العينة لا يذكر عدد ${u.many}`);
  const place = datesIn(f.setting); const work = fieldWork(p.timeline);
  if (place && work && (place.from !== work.from || (place.to != null && place.to !== work.to))) {
    const said = place.to != null && place.to !== place.from ? `${monthName(place.from)} to ${monthName(place.to)}` : monthName(place.from);
    add('plan', `The place and time say ${said}, but the field work in the timeline runs ${monthName(work.from)} to ${monthName(work.to)}`, `المكان والزمان يقولان ${said}، بينما العمل الميداني في الجدول من ${monthName(work.from)} إلى ${monthName(work.to)}`);
  }
  if (list(p.budget).some((x) => str(x.name)) && !str(p.currency)) add('plan', 'Choose the currency of the budget', 'اختر عملة الميزانية');
  const free = list(p.budget).filter((x) => str(x.name) && !(Number(x.cost) > 0));
  if (free.length) add('plan', `${free.length} budget ${free.length === 1 ? 'item has' : 'items have'} no cost yet`, `${free.length} من بنود الميزانية بلا تكلفة بعد`);
  return out;
}

/** The papers [1], [2]… stand for in the saved text, and every paper that can be cited by name. */
export const claimSources = (p, papers = []) => p?.importCitationMode === 'manual' || p?.importCitationPending ? {listed:[],papers:[]} : ({ listed: list(p?.litRefs).length ? listedPapers(p.litRefs, papers) : papers, papers });
/** The sections that rest on papers, in the order of the document. */
export const CITING = ['background', 'rationale', 'need', 'gap', 'litreview', 'summary', 'significance', 'impact'];
/** Citations no paper answers to, and cited sentences their paper does not support. */
function citationPoints(p, papers) {
  const t = templateOf(p);
  const sources = claimSources(p, papers);
  const out = [];
  const { unknown } = numberCitations(t.sections.map((x) => (x.id === 'title' ? '' : p?.sections?.[x.id])), sources);
  for (const x of unknown.slice(0, 5)) out.push({ step: 'known', en: `${x} is cited, but no paper you kept answers to it`, ar: `${x} مذكور في النص، ولا ورقة محفوظة تطابقه`, claim: true });
  const told = new Set();
  for (const id of CITING) {
    if (!t.sections.some((x) => x.id === id)) continue;
    for (const flag of claimFlags(p?.sections?.[id], sources, p?.claims)) {
      // The gap is yours to judge, and its own step says this beside it.
      if (told.has(flag.text) || (flag.kind === 'nostudy' && str(p.chain?.f?.gap).includes(flag.text))) continue;
      told.add(flag.text);
      const own = str(p.sections[id]) !== str(p.chain?.made?.[id]);
      out.push({ step: own ? 'document' : str(p.chain?.f?.why).includes(flag.text) ? 'idea' : str(p.chain?.f?.gap).includes(flag.text) ? 'gap' : 'known', ...flagWords(flag), claim: true });
    }
  }
  for (const flag of ruleFlags(p?.chain?.f?.why, sources, { bare: true }).filter((x) => x.kind === 'bare' && !told.has(x.text))) out.push({ step: 'idea', ...flagWords(flag), claim: true });
  return out;
}
/** One flagged sentence, in a line. */
export function flagWords(flag) {
  const q = cut(flag.text, 90);
  if (flag.kind === 'absence') return { en: `A paper is cited for what is missing: “${q}”`, ar: `ورقة مذكورة لإثبات غياب الأدلة: «${q}»` };
  if (flag.kind === 'nostudy' && flag.detail) return { en: `This says that evidence is missing, and only your kept papers were read: “${q}”`, ar: `تقول إن الأدلة غائبة، ولم تُقرأ إلا أوراقك: «${q}»` };
  if (flag.kind === 'nostudy') return { en: `This says that nobody has studied it, and only your kept papers were read: “${q}”`, ar: `تقول إن أحدًا لم يدرسه، ولم تُقرأ إلا أوراقك: «${q}»` };
  if (flag.kind === 'bare') return { en: `This gives a number with no source: “${q}”`, ar: `رقم بلا مصدر: «${q}»` };
  if (flag.kind === 'many') return { en: `${flag.detail} papers are cited for one claim: “${q}”`, ar: `${flag.detail} أوراق لادعاء واحد: «${q}»` };
  if (flag.kind === 'subject') return { en: `This is about ${flag.detail}, which the cited paper's abstract does not name: “${q}”`, ar: `الجملة عن ${flag.detail} ولا يذكره ملخص الورقة: «${q}»` };
  if (flag.kind === 'numbers') return { en: `${flag.detail} is not in the cited paper's abstract: “${q}”`, ar: `${flag.detail} غير موجود في ملخص الورقة: «${q}»` };
  return { en: `${flag.verdict === 'opposite' ? 'The cited paper says the contrary' : flag.verdict === 'partly' ? 'The cited paper backs only part of this' : 'The cited paper does not say this'}: “${q}”`, ar: `${flag.verdict === 'opposite' ? 'الورقة تقول العكس' : flag.verdict === 'partly' ? 'الورقة تدعم جزءًا فقط' : 'الورقة لا تقول هذا'}: «${q}»` };
}
/** The calculator a design needs: comparing two groups on a number needs means, not percentages. */
export function calcFor(f = {}) {
  const calc = designById(f.design)?.calc || '';
  // Two groups made of places, though chance did not make them: the same sum as a cluster trial.
  if (isNested(f) && str(f.I)) return 'cluster2';
  return calc === 'proportions' && f.design !== 'casecontrol' && measureFor(f) === 'means' ? 'means' : calc;
}
/** Is the main outcome a number (means) or a yes or no (proportions)? */
export function measureFor(f = {}) {
  const outcome = list(f?.vars).find((x) => x.role === 'outcome');
  return str(f?.O) && (outcome?.type || typeOf(str(f.O))) === 'number' ? 'means' : 'proportions';
}
/** What the clusters of this study are called, for the sample size sentence. */
export const clusterWords = (f = {}) => (grouped(f || {}) ? groupUnit(f).many : '');

// ---------- the documents ----------

export const budgetTotal = (p) => list(p?.budget).reduce((a, x) => a + (Number(x.qty) || 0) * (Number(x.cost) || 0), 0);
/** A file name cut at a whole word. */
export function fileName(title, max = 60) {
  const t = (str(title) || 'proposal').replace(/[^\p{L}\p{N}-]+/gu, '-').replace(/^-+|-+$/g, '');
  if (t.length <= max) return t || 'proposal';
  const short = t.slice(0, max + 1).replace(/-[^-]*$/, '');
  return (short.length > 10 ? short : t.slice(0, max)).replace(/(?:-(?:of|the|and|in|on|for|to|a|an|with|among|at|by|from))+$/i, '').replace(/-+$/, '');
}
const day = (x) => { const t = new Date(x); return Number.isNaN(t.getTime()) ? '' : t.toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }); };
const cell = (x) => str(x).replace(/\s*\n\s*/g, ' ').replace(/\|/g, '/');
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n');

/** The primary outcome: the first outcome of the variables, when it says more than the question's short word for it. */
export const mainOutcome = (p) => str(list(p?.chain?.f?.vars).find((x) => x.role === 'outcome' && str(x.name))?.name) || str(p?.pico?.outcome);
/** What the cover can call the document. The first is the template's own name. */
export const coverLabels = (p) => [...new Set([templateOf(p).name, "Master's thesis proposal", 'PhD thesis proposal', 'Research proposal', 'Research protocol', 'Application to the ethics committee', 'Grant proposal'])];
/** The whole proposal as one document: cover, summary, numbered sections, plan, budget, references, appendices. */
export function fullProposal(p, references = [], { appendices = true, now = Date.now(), papers = null } = {}) {
  const t = templateOf(p);
  const f = p.chain?.f || {};
  const c = p.cover || {};
  const out = [`# ${str(p.title) || 'Research proposal'}`, '', (/^Clinical study protocol \(/.test(str(c.label)) ? '' : str(c.label)) || t.name, ''];
  for (const [k, label] of [['author', 'Researcher'], ['supervisor', 'Supervisor'], ['institution', 'Institution']]) if (str(c[k])) out.push(`**${label}:** ${str(c[k])}`, '');
  out.push(`**Date:** ${new Date(now).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}`, '', '[pagebreak]', '');
  const months = list(p.timeline).reduce((a, x) => a + (Number(x.months) || 0), 0);
  const facts = [
    ['Question', f.question], ['General objective', f.general], ['Design', isReview(p) ? (f.questionKind==='scoping'?'Scoping review':'Systematic review') : designById(f.design)?.en], ['Place', f.setting], ['Participants', p.pico?.population],
    ['Sample size', sampleHeadline(p.sampleSizeText)], [f.questionKind==='scoping'?'Context':'Main outcome', mainOutcome(p)], ['Duration', months ? `${months} months` : ''], ['Budget', budgetTotal(p) ? money(budgetTotal(p), p.currency) : ''],
  ].filter(([, x]) => str(x));
  let n = 0;
  const head = (name) => { n += 1; out.push(`## ${n}. ${name}`, ''); };
  if (facts.length) { head('Summary'); out.push(table(['Item', 'This study'], facts), ''); }
  // One numbering through the whole document, in the order each paper is first used.
  const kept = papers || references.map((ref, i) => ({ id: `r${i}`, ref }));
  const line = (x) => (x.ref ? x.ref : formatReference(x, 'vancouver'));
  if(p.importCitationPending)out.push('**Draft reference note:** Imported reference numbering has not been reconciled with the project library. Verify the original reference list and each citation before use.','');
  const shown = t.sections.filter((x) => x.id !== 'title' && str(p.sections?.[x.id]));
  const cites = numberCitations(shown.map((x) => p.sections[x.id]), { ...claimSources(p, kept), format: line });
  shown.forEach((x, i) => { head(x.name); out.push(cites.texts[i], ''); });
  // Parts the institution's own guideline asks for and the template does not have.
  list(p.guideParts).filter((x) => str(x.text)).forEach((x) => { head(x.name); out.push(str(x.text), ''); });
  const written = t.sections.map((x) => str(p.sections?.[x.id])).join('\n');
  if (str(p.sampleSizeText) && !written.includes(str(p.sampleSizeText))) { head('Sample size'); out.push(str(p.sampleSizeText), ''); }
  if (list(p.timeline).length) { head('Timeline'); out.push(table(['Work', 'Months', 'From', 'To'], p.timeline.map((x) => [x.name, x.months, day(x.start), day(endMonth(x))])), ''); }
  if (list(p.budget).filter((x) => str(x.name)).length) {
    head('Budget');
    const unit = str(p.currency) ? ` (${p.currency})` : '';
    out.push(table(['Item', 'Number', `Unit cost${unit}`, `Total${unit}`], [...p.budget.filter((x) => str(x.name)).map((x) => [x.name, Number(x.qty || 0).toLocaleString('en'), Number(x.cost || 0).toLocaleString('en'), ((Number(x.qty) || 0) * (Number(x.cost) || 0)).toLocaleString('en')]), ['Total', '', '', money(budgetTotal(p), p.currency)]]), '');
  }
  // Every paper cited anywhere is in the numbered list; a paper kept and never cited follows it without a number.
  if (cites.refs.length) {
    head('References'); out.push(...cites.refs.flatMap((r) => [r, '']));
    const used = new Set(cites.cited.map((x) => x.id));
    const rest = kept.filter((x) => !used.has(x.id));
    if (rest.length) out.push('### Also read', '', ...rest.map((x) => `- ${line(x)}`), '');
  } else if (kept.length) { head(p.importCitationMode==='manual'||p.importCitationPending?'Linked papers (not numbered against imported citations)':'References'); out.push(...kept.flatMap((x, i) => [`${p.importCitationMode==='manual'?'-':`${i + 1}.`} ${line(x)}`, ''])); }
  if (appendices && !isReview(p) && p.chain) {
    let letter = 65;
    const appendix = (name, body) => { out.push('[pagebreak]', '', `## Appendix ${String.fromCharCode(letter)}. ${name}`, '', body, ''); letter += 1; };
    for (const who of participantsOf(f)) appendix(formName(who, f), consentForm(p, { heading: false, who }));
    if (list(f.vars).length) appendix('Data collection form', dataForm(p, { heading: false }));
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}

/** A proposal as text, whichever way it was written. */
export const proposalDocument = (p, references = [], options = {}) => (p?.chain ? fullProposal(p, references, options) : assembleDocument(p, references));

/** The name of one consent form. */
export const formName = (who, f = {}, ar = false) => (who === 'head' ? (ar ? FORM_NAMES.head[1] : `${FORM_NAMES.head[0]} ${clusterUnit(f).one}`) : who === 'worker' && /teacher/i.test(str(f.P)) ? (ar ? 'نموذج موافقة العاملين' : 'Consent form for staff') : FORM_NAMES[who][ar ? 1 : 0]);

/** The words of a field as a reader who is not a researcher would want them: no brackets, no thresholds, no short forms spelled twice. */
const plainly = (x) => mid(str(x).replace(/\s*[([][^()[\]]*[)\]]/g, '').split(/\s*[;:]\s*|,\s*(?=(?:defined|measured|at least|given|including|with|such|for|i\.e|e\.g)\b)|\s+(?:defined|measured) (?:as|by|with)\b/i)[0].replace(/_/g, ' '));
const joined = (x) => (x.length > 1 ? `${x.slice(0, -1).join(', ')} and ${x.at(-1)}` : x[0] || '');
const SIGN = (extra = '') => [`Name${extra}: ______________________`, 'Signature or thumbprint: ______________________   Date: ____ / ____ / ________'];
/** What the reader of a consent form will live through, in plain words. The sentence of the protocol is for the committee, not for them. */
function whatHappens(f, who, recorded) {
  const how = str(f.collect);
  const you = who === 'caregiver' ? 'your child' : 'you';
  const out = [];
  if (/\bobserv|\bwatch/i.test(how)) out.push(who === 'worker' ? 'A trained person will watch some of your work and fill in a checklist.' : `A trained person will watch the visit of ${you} and fill in a checklist.`);
  if (/interview|questionnaire|\bask|survey|focus group|test of knowledge/i.test(how) || f.design === 'qualitative') out.push(f.design === 'qualitative' || /focus group/i.test(how) ? `We will talk with ${you} and record the conversation.` : 'We will ask you some questions.');
  if (/\bweigh|\bweight|\bheight|\blength|measur|anthropom/i.test(how) && who !== 'worker') out.push(`We will measure ${you}, which does not hurt.`);
  if (/\bblood|\burine|\bstool|\bsample of|\bswab/i.test(how)) out.push(`We will take a small sample from ${you}: [what is taken, how much and how].`);
  if (/\b(?:patients?|clinic|clinical|hospital|medical|health|ward|unit|training|case|duty|their|the|from|of|existing|routine|and)\s+(?:records\b|files?\b)|\brecord review\b|\bregisters?\b|\bcharts\b/i.test(how)) out.push(who === 'worker' ? 'We will look at the records of the place where you work.' : `We will look at the clinic record of ${you}.`);
  if (!out.length && who !== 'worker') out.push('We will ask some questions.');
  return `${out.join(' ')}${out.length ? ' ' : ''}We will record: ${recorded}.`;
}

/**
 * The consent forms this study needs, one for each kind of person asked: the head of the place, the health
 * worker, the parent, the patient. What only the researcher knows stays a blank in [brackets]. Side effects
 * are asked for only when a medicine, a food or a device is given.
 */
export function consentForm(p, { heading = true, who = null } = {}) {
  const f = p?.chain?.f || {};
  if (!who) return participantsOf(f).map((x) => consentForm(p, { heading, who: x })).join('\n\n[pagebreak]\n\n');
  const c = p.cover || {};
  const u = clusterUnit(f);
  const place = u.one === 'cluster' ? 'place' : u.one;
  const places = u.one === 'cluster' ? 'places' : u.many;
  const others = participantsOf(f);
  const staff = others.includes('worker');
  const product = isTrial(f) && isProduct(f);
  const I = plainly(f.I); const C = plainly(f.C) || 'the usual practice';
  const top = [heading && `# ${formName(who, f)}`, `**Study:** ${str(p.title) || '[study title]'}`, `**Researcher:** ${str(c.author) || '[name]'}${str(c.institution) ? `, ${str(c.institution)}` : ''}`];
  const purpose = f.general ? ` Its purpose is ${mid(f.general)}.` : '';
  const chance = f.design === 'stepped' ? `Every ${place} in the study will have ${I || 'the intervention'} in the end. Chance decides which ${places} start first.`
    : isCluster(f) ? `Chance decides which ${places} have ${I || 'the intervention'} and which have ${C}. A whole ${place} is in one group, and nobody can choose the group.`
      : f.design === 'rct' ? `Chance decides who gets ${I || 'the intervention'} and who gets ${C}. Nobody can choose the group.` : '';
  const call = `If you have a question, call: ${str(c.phone) || '[telephone number]'}.`;
  const harm = product && `The possible harms are: ${str(f.harms) ? stop(f.harms) : '[list the known side effects]'}`;
  const records = 'The records will carry a number, not a name, and only the research team will see them. Results will be reported for the whole group.';
  // Each form names what is recorded about its reader: a parent is not asked about the nurse's years of work, and nobody "gives" the arm of a trial.
  const aboutReader = (x) => x.role !== 'id' && !(isTrial(f) && x.role === 'exposure') && !(x.role !== 'outcome' && staff && (who === 'worker' ? /\bchild|\bpatient/i : /\b(?:health )?workers?\b|\bnurse|\bteacher|\byears of work\b|^post$/i).test(str(x.name)));
  const recorded = joined([...list(f.vars).filter((x) => aboutReader(x) && x.role !== 'exposure').map((x) => plainly(x.name)),
    // What is compared is said as a question to the reader, never as the wording of the exposure in the protocol.
    I && !isTrial(f) && list(f.vars).some((x) => aboutReader(x) && x.role === 'exposure') && (who === 'worker' || !staff) && `whether ${who === 'caregiver' ? 'your child has' : 'you have'} had ${I}`].filter(Boolean)) || '[what is recorded]';
  if (who === 'head') return paras(...top,
    `We are asking for your permission for this ${place} to take part in a research study.${purpose}`,
    '### What will happen', chance, f.given, f.collect,
    `Giving permission does not decide for anyone else. ${staff ? 'Each health worker' : 'Each person'} will be asked for their own consent${staff && others.includes('caregiver') ? ', and so will the parent or guardian of each child' : ''}.`.replace('health worker', /teacher/i.test(str(f.P)) ? 'member of staff' : 'health worker'),
    '### Your rights', `You can say no, or withdraw the ${place} at any time without giving a reason. The support the ${place} receives will not change.`,
    `No report will name the ${place}, its staff or anyone who comes to it.`, call,
    '### Agreement', `I have read this page. My questions were answered. I agree that this ${place} may take part.`, `Name of the ${place}: ______________________`, ...SIGN(' and post'));
  if (who === 'worker') return paras(...top,
    `We are inviting you to take part in a research study because you work ${isCluster(f) || u.one !== 'cluster' ? `at this ${place}` : 'here'}.${purpose}`,
    '### What will happen', chance, f.given, whatHappens(f, 'worker', recorded),
    '### Your rights', 'Taking part is your choice. You can say no, or stop at any time without giving a reason. Your job, your pay and your chances of promotion will not change.',
    'What we record will not be used to judge your work, and it will not be shown to your managers with your name.', records, call,
    '### Agreement', 'I have read this page. My questions were answered. I agree to take part.', ...SIGN(), 'Job: ______________________');
  const child = who === 'caregiver';
  const you = child ? 'your child' : 'you';
  const watched = staff && !product;
  return paras(...top,
    `We are inviting ${you} to take part in a research study.${purpose}`,
    '### What will happen',
    watched ? `The study is about how the staff of this ${place} work. ${child ? 'Your child' : 'You'} will be cared for as usual, and nothing new is being tested on ${child ? 'your child' : 'you'}. We ask your permission to observe the visit and to record what is done.` : chance,
    !watched && isTrial(f) && (str(f.given) || (product ? '[What is given, how much and for how long]' : '')),
    watched ? `We will record: ${recorded}.` : whatHappens(f, who, recorded),
    harm,
    '### Your rights', `Taking part is your choice. You can say no, or stop at any time without giving a reason, and the care ${child ? 'your child receives' : 'you receive'} will not change.`,
    records, call,
    '### Agreement', `I have read this page, or it was read to me. My questions were answered. I agree ${child ? 'that my child may take part' : 'to take part'}.`, ...SIGN(child ? ' of parent or guardian' : ''));
}

/** The options of a choice question, as they are typed: separated by commas, semicolons or lines. */
export const optionsOf = (x) => str(x?.options).split(/\s*[,;\n]\s*/).map(str).filter(Boolean);
/** A blank form with one row for each variable, to print or pilot. */
export function dataForm(p, { heading = true } = {}) {
  const box = { yesno: '☐ Yes   ☐ No', number: '__________', date: '____ / ____ / ________', choice: '☐ ________   ☐ ________', text: '____________________' };
  const answer = (x) => (x.type === 'choice' && optionsOf(x).length ? optionsOf(x).map((o) => `☐ ${o}`).join('   ') : box[x.type] || box.text);
  const vars = list(p.chain?.f?.vars).filter((x) => str(x.name));
  const numbered = vars.some((x) => x.role === 'id');
  return paras(heading && '# Data collection form', heading && `**Study:** ${str(p.title)}`, numbered ? 'Date: ____ / ____ / ________' : 'Study number: __________     Date: ____ / ____ / ________', `Write the ${numbered ? 'numbers' : 'study number'} only. Do not write a name or a telephone number.`,
    table(['Variable', 'Answer', 'How it is measured'], vars.map((x) => [x.name, answer(x), x.how])));
}

/** The one-page specific aims, for the page of that name (specificAims.js). */
export function aimsPage(p) {
  const f = p?.chain?.f || {};
  const how = isReview(p) ? (f.questionKind==='scoping'?'Scoping review':'Systematic review') : [designById(f.design)?.en, str(f.setting) && `at ${str(f.setting)}`].filter(Boolean).join(' ');
  return {
    title: str(p?.title),
    parts: { problem: str(f.why), known: '', gap: str(f.gap), goal: '', objective: str(f.general).replace(/^To /, 'to '), hypothesis: mid(f.hypothesis), impact: str(f.benefit) },
    aims: list(f.aims).map(str).filter(Boolean).slice(0, 4).map((t) => ({ title: t, approach: how })),
  };
}

// ---------- asking the AI for one step ----------

const ASK = {
  question: ['Turn the idea into one research question.', '"P": who it is about, "I": the intervention or exposure (empty if none), "C": the comparison (empty if none), "O": one measurable outcome, "question": one answerable sentence, "title": a working title'],
  gap: ['Say what these papers do not answer that this question asks. Use only these papers.', '"options": three gaps, each {"text": one or two sentences on what none of these papers answers (say it of these papers, never that no study exists), with no citation, "why": two or three sentences on what the papers show and where they stop, each finding cited as (First author, Year), "papers": [numbers of the papers it rests on]}. If the papers are too few to show a gap, return an empty list'],
  aims: ['Write objectives that answer the question and fill the gap. For a cross-sectional, case-control or cohort study speak of an association or a difference, never of an effect or an impact.', '"general": one sentence beginning with To, "aims": [2 to 4 measurable objectives, each beginning with To], "hypothesis": one sentence or empty, "benefit": two sentences on who will use the result and how'],
  design: ['Choose the design that best answers the question for one researcher with ordinary means. When the intervention is given to staff or to a whole place, randomise places (crct or stepped), never people.', `"design": one of ${DESIGNS.map((x) => x.id).join(', ')}, "because": one sentence, "unit": what is randomised when the design is crct or stepped, in the plural (health centres, wards, schools), else empty, "include": who can take part, "exclude": who cannot, "sampling": how they are chosen, "collect": how the data are collected`],
  measures: ['List the variables this design needs, and the analysis that matches them. For a cluster or stepped-wedge design, include the number of the cluster and of the participant, and make the main analysis a mixed model or GEE that takes the clusters into account. Do the same when records are nested (several people in one health centre, several consultations of one health worker). Never give the role confounder to a variable that measures the exposure, such as the number of visits of the programme studied, and never adjust for it. A number or code that only tells records apart has the role id.', '"vars": [6 to 12, each {"name", "role": id|outcome|exposure|confounder|background, "type": number|yesno|choice|date|text, "how": the tool or definition, "options": for a choice, its options separated by commas}], "analysis": one paragraph matched to the objectives'],
  criteria: ['Write the eligibility criteria of the review.', '"include": one line for each part of the question, "exclude": one sentence, "limits": language and years'],
  search: ['Write the search for PubMed, with MeSH terms and synonyms.', '"strategy": the PubMed search in one line'],
  synth: ['Plan the synthesis.', '"rob": the tools and who applies them, "analysis": one paragraph'],
  plan: ['Write the ethics paragraph for this design and these participants, the timeline and the budget lines.', '"ethics": one paragraph, "timeline": [5 to 8 phases in order, each {"name", "months": whole number}], with the field work in the months already given for the place, "budget": [4 to 10 lines this plan needs, each {"name", "qty": number of units if the decisions above fix it, else 1}] and no costs, because only the researcher knows them. No line for a software licence when the analysis names free software (R, jamovi, JASP, Epi Info, Python)'],
};
export const canAsk = (id) => Boolean(ASK[id]);

/** The prompt for one step: everything saved so far, then only what this step needs. */
export function stepPrompt(id, p, papers = []) {
  const f = p.chain?.f || {};
  // What the researcher has typed in this step counts too: the place, once named, is never asked for again.
  const mine = new Set([...ownFields(id, p), ...(id === 'design' ? ['setting'] : [])]);
  const said = stepsOf(p).filter((x) => x.id !== 'document').flatMap((x) => fieldsOf(x.id).filter((k) => !['search', 'title', 'known'].includes(k) && (x.id !== id || mine.has(k))).map((k) => {
    const x2 = f[k]; const text = k === 'unit' && !isCluster(f) ? '' : Array.isArray(x2) ? x2.map((y) => (typeof y === 'string' ? y : y.name)).filter(Boolean).join('; ') : k === 'design' ? designById(x2)?.en : str(x2);
    return text ? `${k}: ${text.slice(0, k === 'analysis' ? 2500 : 900)}` : '';
  })).concat(id === 'plan' && str(p.sampleSizeText) ? [`sample size: ${str(p.sampleSizeText).slice(0, 600)}`] : []).filter(Boolean);
  const abstracts = id === 'gap' ? papers.slice(0, 12).map((x, i) => `[${i + 1}] ${x.authors?.[0]?.family || ''}, ${x.year || 'n.d.'}. ${x.title}. ${str(x.abstract).slice(0, 1200)}`).join('\n\n') : '';
  return `You help a health researcher write a ${isReview(p) ? (f.questionKind==='scoping'?'scoping review protocol using PCC; do not assume meta-analysis or GRADE':'systematic review protocol') : 'research proposal'}, one step at a time.\n${ASK[id][0]}\n\nWhat the researcher has decided so far:\n${said.join('\n') || '(nothing yet)'}\n${!isReview(p) && namedDesign(f) ? `The researcher named the design: ${designById(namedDesign(f)).en}. Keep it, and never call the study anything else.\n` : ''}${abstracts ? `\nPapers:\n${abstracts}\n` : ''}\nRules: keep every decision above. Invent no number, place, name or reference. Never write a blank or a placeholder in brackets: leave a field you cannot fill as an empty string, and name what is missing in "missing". Plain, short sentences in English.\n\nReply with JSON only: {${ASK[id][1]}, "missing": [short names of what only the researcher can say, or empty]}`;
}

const SOFTWARE = /\b(?:Stata|SPSS|SAS|jamovi|JASP|Epi ?Info|Python|NVivo|R(?= (?:software|version|package|\d|\())|(?:in|with|using|or|and) R\b)|\/\s?R\b/;
/** The analysis names a program that costs nothing, and none that does: it needs no licence in the budget (report on 1.0.224, N10). */
export const freeTool = (f) => { const t = [f?.analysis, f?.collect].map(str).join(' '); return SOFTWARE.test(t) && !/\b(?:Stata|SPSS|SAS|NVivo)\b/i.test(t); };
/** A variable's role: a number that only names a record is not "background", and a measure of the exposure never confuses it. */
function roleOf(x, f) {
  if (isIdName(x.name) && !['outcome', 'exposure'].includes(x.role)) return 'id';
  if (x.role === 'confounder' && measuresExposure(x.name, f)) return 'exposure';
  return VAR_ROLES.some((r) => r[0] === x.role) ? x.role : 'background';
}
/** The AI's answer, cleaned: only this step's fields, each of the right shape. Null when nothing is usable. */
export function readSuggestion(id, reply, papers = [], f = {}) {
  if (!reply || typeof reply !== 'object') return null;
  if (id === 'gap') {
    const options = list(reply.options).map((x) => ({ text: withoutMarks(str(x?.text)), why: str(x?.why), papers: list(x?.papers).map(Number).filter((k) => k >= 1 && k <= Math.min(12, papers.length)) })).filter((x) => x.text && x.papers.length);
    return options.length ? { options: options.slice(0, 3) } : null;
  }
  const out = {};
  const missing = new Set(list(reply.missing).map((x) => str(x).replace(/^\[|\]$/g, '').slice(0, 80)).filter(Boolean));
  // No field is filled with a hole in it: what you have said fills the blank, and the rest is named.
  const whole = (x) => { const got = withoutHoles(x, { ...f, ...Object.fromEntries(['P', 'I', 'C', 'O'].map((k) => [k, str(reply[k]) || f[k]])) }); got.missing.forEach((m) => missing.add(m)); return got.text; };
  for (const k of fieldsOf(id)) {
    if (k === 'vars') {
      const vars = list(reply.vars).map((x) => ({ ...x, name: whole(x?.name), how: whole(x?.how) })).filter((x) => str(x.name)).map((x) => v(str(x.name).slice(0, 80), roleOf(x, f), VAR_TYPES.some((r) => r[0] === x.type) ? x.type : 'text', str(x.how).slice(0, 160), x.type === 'choice' ? str(Array.isArray(x.options) ? x.options.join(', ') : x.options).slice(0, 200) : '')).slice(0, 20);
      if (vars.length) out.vars = withIds(vars, f);
    } else if (k === 'aims') { const aims = list(reply.aims).map(whole).map((x) => (showsAssociation(f) ? asAssociation(x) : x)).filter(Boolean).slice(0, 5); if (aims.length) out.aims = aims; }
    else if (k === 'design') { if (designById(reply.design)) out.design = reply.design; }
    else if (typeof reply[k] === 'string' && str(reply[k])) { const x = whole(reply[k]); if (x) out[k] = ['general', 'hypothesis'].includes(k) && showsAssociation(f) ? asAssociation(x) : x; }
    else if (k === 'include' && Array.isArray(reply[k])) { const x = reply[k].map(whole).filter(Boolean).join('\n'); if (x) out[k] = x; }
  }
  // A cluster design is never analysed as if its people were independent: the app's own plan stays.
  if (id === 'measures' && (forgetsClusters(out.analysis) && grouped({ ...f, vars: out.vars || f.vars }) || adjustsForExposure(out.analysis, { ...f, vars: list(reply.vars).length ? list(reply.vars).map((x) => ({ name: str(x?.name), role: roleOf({ ...x, name: str(x?.name) }, f) })) : f.vars }).length)) delete out.analysis;
  if (id === 'design' && out.design && !isCluster(out)) delete out.unit;
  if (id === 'plan') {
    const phases = list(reply.timeline).map((x) => ({ name: whole(x?.name).slice(0, 90), months: Math.min(60, Math.max(1, Math.round(Number(x?.months) || 1))) })).filter((x) => x.name).slice(0, 10);
    if (phases.length >= 3) out.timeline = phases;
    const lines = list(reply.budget).map((x) => ({ name: whole(x?.name).slice(0, 90), qty: Math.max(1, Number(x?.qty) || 1), cost: 0 })).filter((x) => x.name && !(freeTool(f) && /\b(?:software|licen[cs]es?|SPSS|Stata|SAS)\b/i.test(x.name))).slice(0, 12);
    if (lines.length) out.budget = lines;
  }
  if (id === 'design' && str(reply.because)) out.because = str(reply.because);
  // What another step already says is not missing: the analysis names the software.
  if (SOFTWARE.test([f.analysis, f.collect].map(str).join(' '))) for (const m of missing) if (/software|statistical (?:package|program)/i.test(m)) missing.delete(m);
  if (missing.size) out.missing = [...missing].slice(0, 8);
  return Object.keys(out).filter((k) => k !== 'because').length ? out : null;
}

/** A gap as it is kept: what is not known, then what the papers show, with their names. */
export function gapText(option, papers = []) {
  const why = str(option?.why);
  const name = (k) => { const x = papers[k - 1]; const a = x?.authors || []; return x && a[0]?.family ? `${a[0].family}${a.length > 1 ? ' et al.' : ''}, ${x.year || 'n.d.'}` : ''; };
  const names = list(option?.papers).map(name).filter(Boolean).join('; ');
  const shown = !why || isCited(why) || !names ? why : `${why.replace(/[.\s]+$/, '')} (${names}).`;
  return paras(stop(option?.text), stop(shown));
}

/** Puts the AI's answer into the proposal: its fields into the step, its timeline and budget where those are kept. */
export function applySuggestion(p, fields, papers = []) {
  const { timeline, budget, because, options, missing, ...rest } = fields;
  let next = { ...p, chain: { ...emptyChain(), ...p.chain } };
  if (timeline) {
    const when = timelineFrom(next.chain.f, timeline);
    next.timeline = when || dated(timeline, new Date(Math.max(Date.parse(list(p.timeline)[0]?.start) || 0, Date.UTC(Math.floor(firstMonth() / 12), firstMonth() % 12, 1, 12))));
  }
  if (budget) next.budget = [...list(p.budget).filter((x) => str(x.name)), ...budget.filter((x) => !list(p.budget).some((y) => str(y.name).toLowerCase() === x.name.toLowerCase()))];
  const f = { ...next.chain.f, ...rest };
  // A question or a title you took stays yours, whatever happens to the four parts.
  const held = { ...(next.chain.held || {}) };
  for (const k of ['question', 'title']) if (rest[k]) held[k] = { value: rest[k] };
  next = { ...next, chain: { ...next.chain, f, held } };
  return settle(next, papers);
}
