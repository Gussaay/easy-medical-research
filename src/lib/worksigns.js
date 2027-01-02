// Progress by itself (step 5 of the simpler flow, 23 Dec 2026). What a project's own saved work
// says about its steps, so finished work marks its stage without a button.
// Three answers for each step: true (the work is there), false (the work says it is not finished),
// null (nothing is known here, so nothing is changed). A mark the person made is never touched.
import { TEMPLATES, wordCount } from './proposal.js';
import { normalizeDataset } from './datacollection.js';
import { auditData } from './quality.js';
import { reviewParts } from './studies.js';
import { chainState, papersOf } from './proposalchain.js';

const list = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);
const n = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const cut = (s, max = 90) => { const t = String(s || '').trim().replace(/\s+/g, ' '); return t.length > max ? `${t.slice(0, max - 1)}…` : t; };

const SENT = ['Submitted', 'Under review', 'Revision requested', 'Revised', 'Accepted', 'Published'];
export const PAPERS_FOR_KNOWN = 3;

/** How much of a proposal is written: a section counts from half of the words it is meant to have. */
export function proposalState(proposal) {
  const t = TEMPLATES.find((x) => x.id === proposal?.templateId) || TEMPLATES[0];
  const parts = t.sections.filter((s) => s.id !== 'title');
  const words = (s) => wordCount(proposal?.sections?.[s.id] || '');
  const written = parts.filter((s) => words(s) >= s.words / 2).length;
  return { total: parts.length, written, begun: parts.some((s) => words(s) > 0) };
}

const audits = new WeakMap();
/** Serious faults left in a data file (duplicates, impossible values, much missing), worked out once per version. */
export function seriousFaults(dataset) {
  if (!dataset) return null;
  if (!audits.has(dataset)) {
    let out = null;
    try { const d = normalizeDataset(dataset); out = auditData(d.fields, d.records).issues.filter((x) => x.severity === 'high').length; } catch { out = null; }
    audits.set(dataset, out);
  }
  return audits.get(dataset);
}

/** What is saved for one project, picked from the stores. */
export function factsOf(project, stores = {}) {
  const id = project?.id;
  const mine = (v) => list(v).filter((x) => x.projectId === id);
  const dataset = project?.dataId ? list(stores.datasets).find((d) => d.id === project.dataId) || null : null;
  const review = mine(stores.pipelines)[0] || null;
  const count = (stores.checkCounts || {})[id];
  const proposal = mine(stores.proposals)[0] || null;
  const packs = Object.entries(stores.reviewPacks || {}).filter(([, x]) => x?.projectId === id && x.proposal).map(([k]) => k);
  return {
    question: String(project?.question || '').trim(),
    papers: mine(stores.library).length,
    proposal,
    // The steps from the idea to the proposal, where the proposal is written that way.
    chain: proposal?.chain ? { ...chainState(proposal, papersOf(proposal, stores.library)), papers: papersOf(proposal, stores.library).length } : null,
    approvedBy: list(stores.supervisorFeedback).find((f) => f.decision === 'approve' && packs.includes(f.packId)) || null,
    dataset,
    results: dataset ? list((stores.analysisHistory || {})[dataset.id]).length : 0,
    review,
    work: review ? list(stores.reviewWork).find((x) => x.id === review.id) || {} : {},
    count: count && project?.manuscript?.analysis && count.paperAt === (project.manuscript.at || 0) ? count : null,
    chapterWords: Number(stores.chapterWords) || 0,
    submissions: mine(stores.submissions),
  };
}

/** The signs in a project's work: { step: { done, begun, en, ar } }. */
export function workSigns(f) {
  const out = {};
  const put = (step, done, begun, en, ar) => { out[step] = { done, begun: Boolean(begun || done), en, ar }; };

  // A draft, a changed answer, and a reviewed decision are different states.
  const part = stage => {
    const own=f.chain.steps.filter(x=>x.stage===stage&&x.id!=='document');
    return {all:own.length,done:own.filter(x=>x.state==='done').length,stale:own.some(x=>x.state==='check'),begun:own.some(x=>x.out)};
  };
  const asked=f.question||String(f.review?.topic||'').trim()||(!f.chain&&wordCount(f.proposal?.sections?.question||'')>=8?f.proposal.sections.question:'');
  if (f.chain) {
    const q=part('question'), question=f.proposal?.chain?.f?.question;
    if(q.done===q.all)put('question',true,true,`Your question: ${cut(question||asked)}`,`سؤالك: ${cut(question||asked)}`);
    else if(asked||q.stale)put('question',false,q.begun,'Question draft needs review','مسودة السؤال تحتاج مراجعة');
    const k=part('known');
    if(k.done||k.stale||f.papers||k.begun)put('known',k.done===k.all?true:k.stale?false:k.done?null:false,k.begun,`${n(f.chain.papers,'paper')} kept, ${k.done===k.all?'reviewed evidence and gap':'evidence and gap need review'}`,`${f.chain.papers} أوراق محفوظة`);
    const proposal=part('proposal');
    // Historical supervisor approval cannot override changed scientific fields.
    if(proposal.begun||f.chain.done||f.chain.check?.length||f.approvedBy)put('proposal',f.chain.all&&!(f.chain.check?.length)&&!f.proposal?.importCitationPending,true,`${f.chain.done} of ${f.chain.total} components reviewed`,`رُوجعت ${f.chain.done} من ${f.chain.total}`);
  } else {
    if(asked)put('question',true,true,`Your question: ${cut(asked)}`,`سؤالك: ${cut(asked)}`);
    if(f.papers)put('known',f.papers>=PAPERS_FOR_KNOWN?true:null,false,`${n(f.papers,'paper')} saved in this project`,`${f.papers} أوراق محفوظة في هذا المشروع`);
    if(f.approvedBy)put('proposal',true,true,`Approved by ${cut(f.approvedBy.supervisor||'your supervisor',40)}`,`اعتمده ${cut(f.approvedBy.supervisor||'مشرفك',40)}`);
    else if(f.proposal){const p=proposalState(f.proposal);if(p.begun)put('proposal',p.written===p.total,true,`${p.written} of ${p.total} sections written`,`كُتب ${p.written} من ${p.total} أقسام`);}
  }

  // Data and results
  if (f.dataset) {
    const records = list(f.dataset.records).length;
    const fields = list(f.dataset.fields).length;
    const rec = `${n(records, 'record')} in ${cut(f.dataset.name || 'your data', 40)}`;
    const recAr = `${records} سجلات في ${cut(f.dataset.name || 'بياناتك', 40)}`;
    if (fields) put('form', true, true, `${n(fields, 'variable')} in your form`, `${fields} متغيرات في نموذجك`);
    if (records) {
      put('collect', f.results > 0 ? true : null, true, rec, recAr);
      const faults = seriousFaults(f.dataset);
      if (faults != null) put('clean', faults === 0, false, faults ? `${n(faults, 'serious fault')} left in the data` : 'No serious fault left in the data', faults ? `${faults} أخطاء مهمة في البيانات` : 'لا أخطاء مهمة في البيانات');
    }
    if (f.results > 0) for (const step of ['analyse', 'reanalyse', 'datacheck']) put(step, true, true, `${n(f.results, 'result')} made from your data`, `${f.results} نتائج من بياناتك`);
  }

  // Studies, for a review
  if (f.review) {
    const parts = reviewParts(f.review, f.work);
    const by = Object.fromEntries(parts.map((p) => [p.id, p]));
    const c = parts[0];
    const say = {
      gather: [`${n(c.records, 'record')} gathered`, `جُمع ${c.records} سجلات`],
      screen: [c.toScreen ? `${c.toScreen} to screen, ${c.included} included` : `${c.included} included, ${c.excluded} excluded`, c.toScreen ? `${c.toScreen} بانتظار الفرز، و${c.included} مشمولة` : `${c.included} مشمولة، و${c.excluded} مستبعدة`],
      extract: [`${c.judged} of ${c.included} judged for bias`, `قُيّم تحيز ${c.judged} من ${c.included}`],
      combine: [c.pooled ? `${n(c.pooled, 'study', 'studies')} with numbers to pool` : 'Nothing combined yet', c.pooled ? `${c.pooled} دراسات بأرقام للدمج` : 'لم يُدمج شيء بعد'],
    };
    for (const id of ['gather', 'screen', 'extract', 'combine']) put(id, by[id].state === 'done', by[id].state === 'now', ...say[id]);
    if (c.pooled >= 2) put('pool', true, false, ...say.combine);
  }

  // Write: finished when the check covered everything and no important finding is open.
  if (f.count) {
    const { fix = 0, open = 0, complete } = f.count;
    const done = fix > 0 ? false : complete ? true : null;
    const en = fix ? `${n(fix, 'important finding')} left` : open ? `No important finding left, ${n(open, 'smaller one')} to look at` : 'No finding left';
    const ar = fix ? `بقيت ${fix} ملاحظات مهمة` : open ? `لا ملاحظة مهمة، و${open} أصغر للمراجعة` : 'لا ملاحظات متبقية';
    for (const step of ['write', 'references', 'claims', 'language', 'appraise', 'originality', 'manuscript']) put(step, done, false, en, ar);
  } else if (f.chapterWords >= 100) put('write', null, true, `${f.chapterWords} words written`, `كُتبت ${f.chapterWords} كلمة`);

  // Publish
  const live = f.submissions.filter((s) => s.status !== 'Rejected');
  const sent = live.find((s) => SENT.includes(s.status));
  const pick = sent || live[0];
  if (pick) put('journal', String(pick.journal || '').trim() ? true : null, false, `${cut(pick.journal || 'No journal named yet', 60)}`, `${cut(pick.journal || 'لم تُسمَّ مجلة بعد', 60)}`);
  else if (f.submissions.length) put('journal', false, true, 'The last journal said no: choose the next one', 'اعتذرت المجلة الأخيرة: اختر التالية');
  if (sent) for (const step of ['checks', 'track']) put(step, true, step === 'track', `${sent.status}, ${cut(sent.journal || 'your journal', 50)}`, `${cut(sent.journal || 'مجلتك', 50)}`);
  else if (f.submissions.length) put('track', false, false, 'Nothing is with a journal now', 'لا شيء لدى مجلة الآن');
  return out;
}

/** What the journal is waiting for, or you are: the newest live submission of a project. */
export function submissionTask(f) {
  const s = f.submissions.find((x) => SENT.includes(x.status) && x.status !== 'Published');
  if (!s) return null;
  const j = cut(s.journal || 'the journal', 50);
  if (s.status === 'Revision requested') return { to: '/comments?part=reviewers', en: `Answer the reviewers of ${j}`, ar: `أجب محكّمي ${j}`, button: 'Answer them', buttonAr: 'أجبهم' };
  if (s.status === 'Accepted') return { to: '/portfolio', en: `Accepted by ${j}: add it to your portfolio`, ar: `قبلته ${j}: أضفه إلى ملفك`, button: 'Add it', buttonAr: 'أضفه' };
  return { to: '/publishing?tab=tracker', en: `Waiting for ${j}`, ar: `بانتظار ${j}`, button: 'Update the status', buttonAr: 'حدّث الحالة' };
}

/**
 * The project's guide with the marks its work earns, or null when nothing changes.
 * Only marks made here (auto) are taken back, and only when the work itself says so.
 */
export function markedGuide(guide, route = [], signs = {}, now = Date.now()) {
  if (!guide?.start || !route.length) return null;
  const log = list(guide.log);
  const reopened = new Set(list(guide.reopened));
  const onRoute = new Set(route.map((s) => s.id));
  const next = log.filter((l) => !(l.auto && onRoute.has(l.step) && signs[l.step]?.done === false));
  const have = new Set(next.map((l) => l.step));
  for (const s of route) if (signs[s.id]?.done === true && !have.has(s.id) && !reopened.has(s.id)) next.push({ step: s.id, kind: 'done', auto: true, at: now });
  // The furthest step your work has reached: the next task is looked for from there.
  let ahead = '';
  for (const s of route) if (signs[s.id]?.begun) ahead = s.id;
  const same = next.length === log.length && next.every((l, i) => l === log[i]) && ahead === (guide.ahead || '');
  return same ? null : { ...guide, log: next, ahead };
}

/** Takes back a mark the app made: it stays open until you mark it done yourself. */
export const reopenStep = (guide, step) => ({
  ...guide, log: list(guide.log).filter((l) => l.step !== step), reopened: [...new Set([...list(guide.reopened), step])],
});
