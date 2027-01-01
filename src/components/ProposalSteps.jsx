import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Check, ChevronDown, CircleAlert, ExternalLink, FileDown, FileText, Gavel, ListChecks, Loader2, Plus, RefreshCw, Search, Sparkles, Trash2, X } from 'lucide-react';
import { ErrorNote, saveToLibrary } from './ui.jsx';
import { plainText } from '../lib/plainText.js';
import { useAiReady } from './AiLocked.jsx';
import SampleSize from './SampleSize.jsx';
import DocView from './DocView.jsx';
import Waiting from './Waiting.jsx';
import ClaimCheck, { ProposalProgress } from './ClaimCheck.jsx';
import { useDetailedWorking } from '../lib/working.js';
import { ask, proposalSection } from '../lib/ai.js';
import { parseJsonReply } from '../lib/fixes.js';
import { proposalReview, usePipelineLive } from '../lib/pipelinerunner.js';
import { checkClaims } from '../lib/claimrun.js';
import { claimFlags, mergeKept, withoutAbsenceCitations } from '../lib/proposalclaims.js';
import { readSection } from '../lib/proposalfill.js';
import { isIdName } from '../lib/proposalpeople.js';
import { isProduct, participantsOf } from '../lib/proposalpeople.js';
import { searchEuropePmcPage, searchPubMedPage } from '../lib/sources.js';
import { broaderProposalQuery, nextProposalSearch, proposalRank, proposalSearchHasMore, proposalSearchSuggestions, safeProposalQuery, sameProposalPaper, startProposalSearch } from '../lib/proposalSearch.js';
import ProposalPaperResult from './ProposalPaperResult.jsx';
import { searchError } from '../lib/netError.js';
import { formatReference } from '../lib/citations.js';
import { CURRENCIES, DEFAULT_PHASES, TEMPLATES, buildTimeline, endMonth, money, wordCount } from '../lib/proposal.js';
import {
  CITING, DESIGNS, VAR_ROLES, VAR_TYPES, after, aimsPage, applySuggestion, budgetTotal, builtOn, calcFor, canAsk, chainState, claimSources, clusterWords, confirmStep, consentForm, coverLabels, dataForm, designById, fileName, followSteps, formName,
  fullProposal, gapText, isCluster, isRandomised, isReview, isTrial, measureFor, openPoints, openStep, ownSections, papersOf, readSuggestion, redraft, setFields, settle, shorterSteps, staleAnalysis, staleWords, keepAnalysis, stepById, stepPrompt, suggestDesign, templateOf, titleFrom,
} from '../lib/proposalchain.js';
import { guideNoteFor, guideOf } from '../lib/guide.js';
import GuideCard from './GuideCard.jsx';
import { aimsText } from '../lib/specificAims.js';
import { markdownToDocx } from '../lib/docx.js';
import { saveToDevice } from '../lib/saveFile.js';
import { getStore, setStore, useStore } from '../lib/store.js';
import { updateProject } from '../lib/projects.js';
import { MEMORY_ENABLED } from '../lib/projectMemory.js';
import { currentMemoryScope, recordProposalApproval } from '../lib/projectMemoryStore.js';
import { useArabic } from '../lib/lang.js';

const btn = 'inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[14px] font-semibold';

function Field({ label, hint, children }) {
  return (
    <label className="block text-[13px] font-semibold">{label}
      {hint && <span className="muted block text-[12px] font-normal leading-4">{hint}</span>}
      <span className="mt-1 block font-normal">{children}</span>
    </label>
  );
}
/** A box that grows with its text, so nothing is hidden on a phone. */
function Text({ value, onChange, rows = 3, ...rest }) {
  const box = useRef(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight + 2, 600)}px`;
  }, [value]);
  return <textarea ref={box} className="input w-full text-[15px] leading-6" dir="auto" rows={rows} value={value || ''} onChange={(e) => onChange(e.target.value)} {...rest} />;
}
const Line = ({ value, onChange, ...rest }) => <input className="input w-full text-[15px]" dir="auto" value={value || ''} onChange={(e) => onChange(e.target.value)} {...rest} />;

/**
 * From an idea to a full proposal, one short step at a time (24 Dec 2026). Every step opens filled in
 * from the ones before it, shows what it was built on, and hands its own output to the next.
 * The rules live in lib/proposalchain.js; this page only shows them.
 */
export default function ProposalSteps({ id, at, onStep, onPanel }) {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const [proposals] = useStore('proposals', []);
  const [library] = useStore('library', []);
  const [projects] = useStore('projects', []);
  const p = (Array.isArray(proposals) ? proposals : []).find((x) => x?.id === id) || null;
  const project = projects.find((x) => x.id === p?.projectId) || null;
  const papers = useMemo(() => papersOf(p, library), [p, library]);
  const state = useMemo(() => (p?.chain ? chainState(p, papers) : null), [p, papers]);
  const step = p?.chain ? stepById(p, at) || stepById(p, state.next) : null;
  const [all, setAll] = useState(false);
  const [memoryNotice,setMemoryNotice] = useState('');
  const top = useRef(null);

  /** Every change goes through here: it is applied to what is saved now, carried forward, and saved. */
  const change = (fn, approvalStep = null) => {
    const now = getStore('proposals', []) || [];
    const old = now.find((x) => x?.id === id);
    if (!old) return;
    const mine = papersOf(old, getStore('library', []) || []);
    if (old.projectId && !(getStore('projects',[]) || []).some(p=>p?.id===old.projectId)) return;
    const scope=approvalStep&&MEMORY_ENABLED?currentMemoryScope(old.projectId):null;
    const next = fn(old, mine);
    setStore('proposals', now.map((x) => (x?.id === id ? next : x)));
    if(scope&&approvalStep){
      try { recordProposalApproval(scope.projectId,scope.ownerId,next,approvalStep); setMemoryNotice(''); }
      catch(e){setMemoryNotice('Your proposal was saved, but the decision history could not be updated: '+String(e.message||'try again.'));}
    }
    // The project's own question is the one confirmed here, so the search, the review and the assistant all use it.
    const q = String(next.chain?.f?.question || '').trim();
    if (project && next.chain?.ok?.question && q && q !== project.question) {
      updateProject(project.id, { question: q, guide: { ...project.guide, reopened: (project.guide?.reopened || []).filter((x) => x !== 'question') } });
    }
  };
  const set = (fields) => change((x, mine) => setFields(x, fields, mine));
  const put = (fields) => change((x, mine) => settle({ ...x, ...fields }, mine));

  // A step's first draft is made when it opens, from what is saved at that moment.
  const seen = step && p.chain.seen.includes(step.id);
  useEffect(() => { if (step && !seen) change((x, mine) => openStep(x, step.id, mine)); }, [step?.id, seen]); // eslint-disable-line react-hooks/exhaustive-deps
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setAll(false);
    top.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  }, [step?.id]);
  if (!step) return null;

  const here = state.steps.find((x) => x.id === step.id);
  const next = after(p, step.id);
  const from = builtOn(step.id, p, papers);
  const n = state.steps.findIndex((x) => x.id === step.id) + 1;
  const props = { p, f: p.chain.f, papers, set, put, change, L, project };
  const Body = BODIES[step.id];

  return (
    <div className="space-y-3" data-proposal-step={step.id}>
      <section ref={top} className="scroll-mt-24 rounded-[20px] border border-line bg-card p-3 shadow-card">
        <div className="flex items-center justify-between gap-1" role="list" aria-label={L('The steps', 'الخطوات')}>
          {state.steps.map((x, i) => (
            <button key={x.id} type="button" role="listitem" onClick={() => onStep(x.id)} aria-current={x.id === step.id ? 'step' : undefined}
              aria-label={`${i + 1}. ${L(x.en, x.ar)}${x.state === 'done' ? L(', done', '، تم') : x.state === 'check' ? L(', look again', '، راجعها') : ''}`} className="grid min-h-[40px] flex-1 place-items-center">
              <span className={`grid h-[27px] w-[27px] place-items-center rounded-full text-[12px] font-bold ${x.state === 'check' ? 'bg-amber-100 text-amber-900 ring-1 ring-amber-400' : x.state === 'done' ? 'bg-brand-800 text-white' : 'bg-slate-100 text-slate-600'} ${x.id === step.id ? 'outline outline-2 outline-offset-2 outline-brand-800' : ''}`}>
                {x.state === 'done' ? <Check size={14} aria-hidden="true" /> : x.state === 'check' ? '!' : i + 1}
              </span>
            </button>
          ))}
        </div>
        <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className="mt-1 flex min-h-[40px] w-full items-center gap-2 rounded-[12px] px-1 text-start text-[13px] font-semibold hover:bg-surface-wash">
          <span className="min-w-0 flex-1">{state.check.length ? L(`${state.check.length} ${state.check.length === 1 ? 'step' : 'steps'} to look at again, because something before changed`, `${state.check.length} خطوات تحتاج إلى مراجعة بسبب تغيير سابق`) : state.all ? L('Every step is done. Your proposal is ready to read.', 'اكتملت كل الخطوات. مقترحك جاهز للقراءة.') : L(`${state.done} of ${state.total} steps done`, `أُنجز ${state.done} من ${state.total} خطوات`)}</span>
          <span className="muted font-normal">{all ? L('Hide', 'إخفاء') : L('See all', 'عرض الكل')}</span>
          <ChevronDown size={16} className={`shrink-0 transition-transform ${all ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
        {all && (
          <ol className="mt-1 divide-y divide-line border-t border-line">
            {state.steps.map((x, i) => (
              <li key={x.id}>
                <button type="button" onClick={() => onStep(x.id)} className="flex min-h-[48px] w-full items-start gap-3 px-1 py-2 text-start hover:bg-surface-wash">
                  <span className="muted w-5 shrink-0 text-center text-[13px] font-semibold leading-5">{i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-semibold leading-5">{L(x.en, x.ar)}</span>
                    {x.out && <span className="muted block text-[12px] leading-4 [overflow-wrap:anywhere]" dir="auto">{x.out}</span>}
                  </span>
                  {x.state === 'done' && <Check size={16} className="mt-0.5 shrink-0 text-emerald-700" aria-hidden="true" />}
                  {x.state === 'check' && <span className="shrink-0 text-[12px] font-semibold text-amber-800">{L('Look again', 'راجعها')}</span>}
                </button>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="space-y-4 rounded-[20px] border-2 border-brand-700/40 bg-card p-4 shadow-card">
        <div>
          <p className="text-[12px] font-semibold text-brand-800">{L(`Step ${n} of ${state.steps.length}`, `الخطوة ${n} من ${state.steps.length}`)}</p>
          <h2 className="font-display text-[20px] font-semibold leading-7">{L(step.en, step.ar)}</h2>
          <p className="muted mt-0.5 text-[14px] leading-5">{L(step.say, step.sayAr)}</p>
        </div>

        {from.length > 0 && (
          <div className="rounded-[14px] bg-brand-50 px-3 py-2" data-built-on="true">
            <p className="text-[12px] font-semibold text-brand-900">{L('Built on', 'مبني على')}</p>
            {from.map((x) => (
              <button key={x.id} type="button" onClick={() => onStep(x.id)} className="block min-h-[32px] w-full py-1 text-start text-[13px] leading-5 hover:underline">
                <span className="font-semibold">{L(x.en, x.ar)}: </span><span dir="auto">{x.out}</span>
              </button>
            ))}
          </div>
        )}

        {here?.state === 'check' && (
          <div className="rounded-[14px] border border-amber-300 bg-amber-50 p-3 text-[13px] leading-5 text-amber-900" role="note" data-look-again="true">
            <p className="font-semibold">{L('Something above changed after you wrote this. Your words were kept.', 'تغيّر شيء في الأعلى بعد أن كتبت هذا. بقي ما كتبته كما هو.')}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className="btn-soft min-h-[40px] px-3 text-[13px]" onClick={() => change((x, mine) => confirmStep(x, step.id, mine), step.id)}><Check size={15} aria-hidden="true" /> {L('It still fits', 'ما زال مناسبًا')}</button>
              {!['known', 'gap', 'sample', 'idea'].includes(step.id) && (
                <button type="button" className="btn-ghost min-h-[40px] px-3 text-[13px]" onClick={() => change((x, mine) => redraft(x, step.id, mine))}><RefreshCw size={15} aria-hidden="true" /> {L('Draft it again from the steps above', 'أعد صياغته من الخطوات السابقة')}</button>
              )}
            </div>
          </div>
        )}

        {project && (n === 1 || step.id === 'document') && <GuideCard kind="proposal" project={project} L={L} proposal={p} covered={[...templateOf(p).sections.map((x) => x.name), 'Timeline', 'Budget', 'References', 'Appendix']} text={step.id === 'document' ? () => fullProposal(p, [], { papers }) : null} onParts={(guideParts) => put({ guideParts })} />}
        <Body key={step.id} {...props} onStep={onStep} onPanel={onPanel} state={state} />
        {canAsk(step.id) && <AskStep key={`ask-${step.id}`} id={step.id} {...props} />}

        {next && (
          <div className="space-y-2 border-t border-line pt-3">
            {MEMORY_ENABLED && project && <p className="muted text-[12px]">Confirming records eligible research decisions in your project's version history. Do not enter patient identifiers.</p>}
            {memoryNotice && <p role="alert" className="text-[13px] text-amber-800">{memoryNotice}</p>}
            {here.left.length > 0 && <p className="text-[13px] leading-5 text-amber-900" data-still-needed="true">{L(`Still needed: ${here.left.map((x) => x.en).join(', ')}.`, `ما زال مطلوبًا: ${here.left.map((x) => x.ar).join('، ')}.`)}</p>}
            <button type="button" disabled={here.left.length > 0} onClick={() => { change((x, mine) => confirmStep(x, step.id, mine), step.id); onStep(next.id); }}
              className="btn-primary min-h-[52px] w-full text-[16px]">
              {L(`Next: ${next.en}`, `التالي: ${next.ar}`)} <ArrowRight size={18} className="flip-rtl" aria-hidden="true" />
            </button>
            {here.left.length > 0 && <button type="button" onClick={() => onStep(next.id)} className="btn-ghost min-h-[44px] w-full text-[14px]">{L('Leave it for later', 'اتركه لوقت لاحق')}</button>}
          </div>
        )}
      </section>
    </div>
  );
}

/** What a draft left out because only the researcher can say it. */
const Missing = ({ items, L }) => (
  <p className="rounded-[12px] bg-amber-50 px-3 py-2 text-[13px] leading-5 text-amber-900 dark:bg-amber-900/20 dark:text-amber-100" data-missing="true">
    <b>{L('Left out, because only you can say it: ', 'تُرك لأنك وحدك من يعرفه: ')}</b>{items.join('; ')}.
  </p>
);

// ---------- asking the AI for one step ----------

/** The AI's draft of this step, shown before anything is changed. */
function AskStep({ id, p, papers, change, L }) {
  const ready = useAiReady();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [got, setGot] = useState(null);
  const name = { gap: L('Find the gap in my papers', 'ابحث عن الفجوة في أوراقي'), question: L('Shape it with AI', 'صُغه بالذكاء الاصطناعي') }[id] || L('Draft this step with AI', 'صُغ هذه الخطوة بالذكاء الاصطناعي');
  const run = async () => {
    setBusy(true); setError(''); setGot(null);
    try {
      const out = readSuggestion(id, parseJsonReply(await ask(stepPrompt(id, p, papers) + guideNoteFor(p.projectId, 'proposal', stepById(p, id)?.en), { json: true })), papers, p.chain.f);
      if (out) setGot(out);
      else setError(id === 'gap' ? L('These papers are too few, or too far from your question, to show a gap. Keep more papers and try again.', 'هذه الأوراق قليلة أو بعيدة عن سؤالك فلا تُظهر فجوة. احتفظ بأوراق أكثر وحاول مرة أخرى.') : L('The AI answer could not be used. Try once more.', 'تعذر استخدام إجابة الذكاء الاصطناعي. حاول مرة أخرى.'));
    } catch (e) { setError(e.message); }
    setBusy(false);
  };
  const LABEL = { P: 'Who', I: 'Intervention or exposure', C: 'Compared with', O: 'Outcome', question: 'Question', title: 'Title', general: 'General objective', aims: 'Specific objectives', hypothesis: 'Hypothesis', benefit: 'Who will benefit', design: 'Design', unit: 'What is randomised', timeline: 'Timeline', budget: 'Budget lines (the costs are yours to fill in)', include: 'Who can take part', exclude: 'Who cannot', sampling: 'How they are chosen', collect: 'How data are collected', vars: 'Variables', weak: 'Limitations', analysis: 'Analysis', limits: 'Limits', strategy: 'Search words', rob: 'Risk of bias', ethics: 'Ethics' };
  const show = (k, x) => (k === 'design' ? designById(x)?.en : k === 'vars' ? x.map((y) => y.name).join(', ') : k === 'timeline' ? x.map((y) => `${y.name}: ${y.months} ${y.months === 1 ? 'month' : 'months'}`).join('\n') : k === 'budget' ? x.map((y) => `${y.name}: ${y.qty}`).join('\n') : Array.isArray(x) ? x.map((y, i) => `${i + 1}. ${y}`).join('\n') : x);
  const { because, options, missing, ...fields } = got || {};
  const use = (some) => change((x, mine) => applySuggestion(x, some, mine));
  const doing = {
    gap: L(`Reading ${Math.min(12, papers.length)} abstracts for what they leave open.`, `أقرأ ${Math.min(12, papers.length)} ملخصًا بحثًا عما تركته.`), question: L('Turning your idea into a question.', 'أحوّل فكرتك إلى سؤال.'), aims: L('Writing objectives that answer the question.', 'أكتب أهدافًا تجيب عن السؤال.'),
    design: L('Choosing a design, and who can take part.', 'أختار التصميم ومن يشارك.'), measures: L('Listing the variables, then the analysis that fits them.', 'أعدّ المتغيرات ثم التحليل المناسب لها.'), plan: L('Writing the ethics paragraph, the timeline and the budget lines.', 'أكتب فقرة الأخلاقيات والجدول الزمني وبنود الميزانية.'),
  }[id] || L('Writing a draft of this step.', 'أكتب مسودة لهذه الخطوة.');
  const blocked = id === 'gap' && !papers.some((x) => x.abstract);
  return (
    <div className="space-y-2">
      <button type="button" className="btn-soft min-h-[44px] w-full px-3 text-[14px]" disabled={!ready || busy || blocked} onClick={run}>
        {busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Sparkles size={16} aria-hidden="true" />} {name}
      </button>
      {busy && <Waiting what={doing} usual={L('This can take a minute or two.', 'قد يستغرق دقيقة أو دقيقتين.')} L={L} />}
      {!ready && <p className="muted text-[12px] leading-4">{L('The AI is off for you now. Every step works without it; to turn it on, add a key in ', 'الذكاء الاصطناعي متوقف لديك الآن. كل خطوة تعمل بدونه؛ لتشغيله أضف مفتاحًا في ')}<Link to="/settings" className="font-semibold underline">{L('Settings', 'الإعدادات')}</Link>.</p>}
      {ready && blocked && <p className="muted text-[12px]">{L('Keep papers with an abstract first.', 'احتفظ أولًا بأوراق لها ملخص.')}</p>}
      <ErrorNote error={error} />
      {got && (
        <div className="space-y-2 rounded-[14px] border border-line bg-surface-wash p-3" data-suggestion={id}>
          <div className="flex items-center justify-between"><p className="text-[13px] font-semibold">{L('A suggestion. Nothing is changed until you use it.', 'اقتراح. لا يتغير شيء حتى تستخدمه.')}</p>
            <button type="button" onClick={() => setGot(null)} aria-label={L('Close', 'إغلاق')} className="grid h-9 w-9 place-items-center rounded-full"><X size={16} /></button></div>
          {missing?.length > 0 && <Missing items={missing} L={L} />}
          {options?.map((o) => (
            <div key={o.text} className="rounded-[12px] bg-card p-3 text-[14px] leading-5">
              <p className="font-semibold" dir="auto">{o.text}</p>
              {o.why && <p className="muted mt-1 text-[13px]" dir="auto">{o.why}</p>}
              <p className="muted mt-1 text-[12px]">{L('Rests on: ', 'يستند إلى: ')}{o.papers.map((k) => `${papers[k - 1]?.authors?.[0]?.family || 'Paper'} ${papers[k - 1]?.year || ''}`).join('; ')}</p>
              <button type="button" className="btn-soft mt-2 min-h-[40px] px-3 text-[13px]" onClick={() => { use({ gap: gapText(o, papers) }); setGot(null); }}>{L('Use this gap', 'استخدم هذه الفجوة')}</button>
            </div>
          ))}
          {Object.entries(fields).map(([k, x]) => (
            <div key={k} className="rounded-[12px] bg-card p-3 text-[14px] leading-5">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1"><p className="muted text-[12px] font-semibold">{LABEL[k] || k}</p><p className="whitespace-pre-line [overflow-wrap:anywhere]" dir="auto">{show(k, x)}</p>{k === 'design' && because && <p className="muted text-[13px]" dir="auto">{because}</p>}</div>
                <button type="button" className="btn-soft min-h-[36px] shrink-0 px-3 text-[13px]" onClick={() => { use({ [k]: x }); setGot((g) => { const left = { ...g }; delete left[k]; return Object.keys(left).some((y) => !['because', 'missing'].includes(y)) ? left : null; }); }}>{L('Use', 'استخدم')}</button>
              </div>
            </div>
          ))}
          {Object.keys(fields).length > 1 && <button type="button" className={`${btn} btn-soft w-full justify-center`} onClick={() => { use(fields); setGot(null); }}>{L('Use all of it', 'استخدمه كله')}</button>}
        </div>
      )}
    </div>
  );
}

// ---------- the steps ----------

function Idea({ p, f, papers, set, put, change, L }) {
  const sources = useMemo(() => claimSources(p, papers), [p.litRefs, papers]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <Field label={L('What do you want to find out?', 'ماذا تريد أن تعرف؟')}><Text value={f.idea} onChange={(idea) => set({ idea })} placeholder={L('Many of our children with diarrhoea are not given zinc. I want to know if it helps them.', 'كثير من أطفالنا المصابين بالإسهال لا يُعطون الزنك. أريد أن أعرف هل يفيدهم.')} /></Field>
      <Field label={L('Why does it matter here?', 'لماذا يهم هنا؟')} hint={L('The size of the problem, with its source. This opens your background.', 'حجم المشكلة مع مصدره. يفتتح هذا خلفية المقترح.')}><Text value={f.why} onChange={(why) => set({ why })} /></Field>
      <ClaimCheck bare id={`${p.id}:why`} text={f.why || ''} sources={sources} kept={p.claims} onKept={(claims) => change((x, mine) => settle({ ...x, claims: mergeKept(x.claims, claims) }, mine))} onText={(why) => set({ why })} L={L} />
      <div>
        <p className="text-[13px] font-semibold">{L('What are you writing?', 'ماذا تكتب؟')}</p>
        <div className="mt-1 flex flex-wrap gap-2" role="radiogroup">
          {TEMPLATES.map((t) => <button key={t.id} type="button" role="radio" aria-checked={p.templateId === t.id} className={`chip ${p.templateId === t.id ? 'chip-on' : ''}`} onClick={() => put({ templateId: t.id })}>{L(t.name.replace(/\s*\(.*\)$/, ''), t.ar)}</button>)}
        </div>
      </div>
    </>
  );
}

function Question({ p, f, set, L, project }) {
  const [sessions] = useStore('councilSessions', []);
  const mine = (Array.isArray(sessions) ? sessions : []).filter((x) => x && project && x.projectId === project.id).slice(0, 2);
  const stale = staleWords(p);
  const part = (k, label, ph) => <Field label={label}><Line value={f[k]} onChange={(x) => set({ [k]: x })} placeholder={ph} /></Field>;
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        {part('P', L('Who is it about?', 'من الفئة؟'), L('Children under five with acute diarrhoea', 'أطفال دون الخامسة مصابون بإسهال حاد'))}
        {part('O', L('What will you measure?', 'ماذا ستقيس؟'), L('Duration of diarrhoea', 'مدة الإسهال'))}
        {part('I', L('What is given, or what are they exposed to?', 'ما العلاج أو التعرض؟'), L('Zinc (leave empty if none)', 'الزنك (اتركه فارغًا إن لم يوجد)'))}
        {part('C', L('Compared with what?', 'بالمقارنة مع ماذا؟'), L('No zinc (leave empty if none)', 'بدون زنك (اتركه فارغًا إن لم يوجد)'))}
      </div>
      <Field label={L('Your question', 'سؤالك')} hint={L('It is written from the parts above until you accept it. After that it changes only when you say so.', 'يُكتب من الأجزاء أعلاه. عدّله كما تشاء.')}><Text rows={3} value={f.question} onChange={(question) => set({ question })} /></Field>
      <Field label={L('Working title', 'العنوان المبدئي')}><Text rows={2} value={f.title} onChange={(title) => set({ title })} placeholder={titleFrom(f)} /></Field>
      {(stale.question || stale.title) && (
        <div className="space-y-2 rounded-[14px] border border-amber-300 bg-amber-50 p-3 text-[13px] leading-5 text-amber-900 dark:bg-amber-900/20 dark:text-amber-100" data-stale="true">
          <p className="font-semibold">{L('You changed a part above. Your words were kept. From the parts they would read:', 'غيّرت جزءًا أعلاه. بقيت كلماتك كما هي. من الأجزاء ستكون:')}</p>
          {Object.values(stale).map((x) => <p key={x} dir="auto">{x}</p>)}
          <button type="button" className="btn-soft min-h-[44px] px-3 text-[14px]" onClick={() => set(stale)}><RefreshCw size={15} aria-hidden="true" /> {L('Update from the parts above', 'حدّثها من الأجزاء أعلاه')}</button>
        </div>
      )}
      {mine.map((x) => (
        <details key={x.id} className="rounded-[14px] bg-surface-wash p-3"><summary className="cursor-pointer text-[13px] font-semibold">{L(`What your research council said, ${x.date}`, `ما قاله مجلس البحث، ${x.date}`)}</summary><p className="mt-2 whitespace-pre-line text-[13px] leading-5" dir="auto">{String(x.synthesis || '').replace(/\*\*/g, '')}</p></details>
      ))}
      <Link to={`/council?q=${encodeURIComponent(f.question || f.idea || p.title || '')}`} className="inline-flex min-h-[40px] items-center text-[13px] font-semibold text-brand-800 underline">{L('Not sure yet? Ask the research council', 'لست متأكدًا؟ اسأل مجلس البحث')}</Link>
    </>
  );
}

function Known({ p, f, papers, set, change, L, project }) {
  const arabic = useArabic();
  const ready = useAiReady();
  const [found,setFound]=useState(null),[wide,setWide]=useState(null);
  const [shown,setShown]=useState(20),[wideShown,setWideShown]=useState(20);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [writeProgress,setWriteProgress]=useState(null);
  useDetailedWorking(busy==='write'||busy==='claims');
  const request=useRef(0);
  const [account]=useStore('account',null);
  useEffect(()=>{request.current+=1;setFound(null);setWide(null);setShown(20);setWideShown(20);setError('');setBusy('');setWriteProgress(null);return()=>{request.current+=1;};},[p.id,f.search,account?.uid]);
  const live = usePipelineLive(`proposal:${p.id}`);
  const sources = useMemo(() => claimSources(p, papers), [p.litRefs, papers]);
  const keepClaims = (claims) => change((q, mine) => settle({ ...q, claims: mergeKept(q.claims, claims) }, mine));
  const mineHas=x=>papers.some(y=>sameProposalPaper(x,y));
  const search=async(kind,prior=null)=>{
    if(busy)return;
    const query=kind==='wide'?(prior?.query||broaderProposalQuery(f.search)):f.search;
    if(!safeProposalQuery(query)){setError(L('Use a short non-identifying scholarly search, not patient or contact details.','استخدم كلمات بحث علمية مختصرة لا تتضمن بيانات مرضى أو جهات اتصال.'));return;}
    const id=++request.current,owner=account?.uid;
    const here=()=>request.current===id&&getStore('account',null)?.uid===owner;
    setBusy(kind==='wide'?'wide-search':'search');setError('');
    if(!prior){if(kind==='wide'){setWide(null);setWideShown(20);}else{setFound(null);setWide(null);setShown(20);setWideShown(20);}}
    try{
      const session=await nextProposalSearch(prior||startProposalSearch(query),{pubmed:searchPubMedPage,epmc:searchEuropePmcPage});
      if(here()){(kind==='wide'?setWide:setFound)(session);if(prior)(kind==='wide'?setWideShown:setShown)(v=>v+20);}
    }catch(e){if(here())setError(searchError(e,L('The database','قاعدة البيانات'),'',arabic));}
    finally{if(here())setBusy('');}
  };
  const run=()=>search('exact');
  const keep = (x) => {
    const old = (getStore('library', []) || []).find((y) => y && sameProposalPaper(y,x));
    if (!old) saveToLibrary(x, project?.id || null);
    const paper = old || x;
    // A paper already filed in another project stays there, and is counted here too.
    change((q, mine) => settle(mine.some((y) => y.id === paper.id) ? q : { ...q, chain: { ...q.chain, papers: [...new Set([...(q.chain.papers || []), paper.id])] } }, mine));
  };
  const drop = (x) => {
    if (project && x.projectId === project.id) setStore('library', (getStore('library', []) || []).map((y) => (y?.id === x.id ? { ...y, projectId: null } : y)));
    change((q, mine) => settle({ ...q, chain: { ...q.chain, papers: (q.chain.papers || []).filter((y) => y !== x.id) } }, mine));
  };
  const write = async () => {
    if(busy)return;
    const run=++request.current,owner=account?.uid;
    const here=()=>request.current===run&&getStore('account',null)?.uid===owner;
    const before=f.known||'';
    let latest=null;
    const progress=x=>{if(here()){latest=x;setWriteProgress(x);}};
    setBusy('write');setError('');setWriteProgress(null);
    try {
      const out=await proposalReview({liveId:`proposal:${p.id}`,title:f.question||p.title,words:600,papers,onProgress:progress});
      if(!here())return;
      const mySources=claimSources({litRefs:out.refLines},papers);
      const clean=withoutAbsenceCitations(out.text,mySources).text;
      // Persist the source-quoted draft first; a second semantic audit is not a
      // reason to lose a useful draft. Do not replace a concurrent user edit.
      let saved=false;
      change((q,mine)=>{
        if((q.chain?.f?.known||'')!==before)return q;
        saved=true;
        return settle({...setFields(q,{known:clean},mine),litRefs:out.refLines,
          litInfo:{found:out.found,rejected:out.rejected,papers:out.papers,cited:out.refLines.length,checked:out.checked,dropped:out.dropped,paperStatus:out.paperStatus,at:Date.now()},litAttempt:null},mine);
      });
      if(!saved){setError(L('Your draft changed while writing; it was not overwritten.','تغيرت مسودتك أثناء الكتابة؛ لم تُستبدل.'));return;}
      setEditing(false);setBusy('claims');
      const keptNow=()=>{const current=(getStore('proposals',[])||[]).find(q=>q.id===p.id);return current?.claims||p.claims;};
      const draftRows=out.paperStatus||[];
      const claimProgress=x=>progress({...x,papers:[...x.papers,...draftRows.filter(d=>!x.papers.some(r=>r.id===d.id))]});
      const claims=await checkClaims({liveId:`proposal:${p.id}`,text:clean,sources:mySources,kept:keptNow(),onProgress:claimProgress,onPartial:next=>{if(here())keepClaims(next);}});
      if(here())keepClaims(claims);
    } catch(e) {
      if(here()&&e.message!=='stopped'){
        setError(e.message==='no-papers'?L('None of your kept papers has sufficient indexed text and a DOI or PubMed ID. Keep others or write the review yourself.','لا توجد ورقة بنص كافٍ ومعرّف موثوق.'):L('Draft or comparison did not finish. Any previous draft and completed checks are retained. ','لم تكتمل المسودة أو المقارنة؛ النتائج السابقة محفوظة. ')+String(e.message||''));
      }
    } finally {
      if(here()){
        if(latest)change((q,mine)=>settle({...q,litAttempt:{...latest,at:Date.now()}},mine));
        setBusy('');
      }
    }
  };
  const row = (x,action,match=null) => <ProposalPaperResult key={[x.id,x.doi,x.pmid,x.title].filter(Boolean).join('|')} paper={x} action={action} match={match} L={L}/>;
  const keepAction=x=>mineHas(x)
    ? <span className="inline-flex min-h-[40px] shrink-0 items-center gap-1 px-2 text-[13px] font-semibold text-emerald-800"><Check size={15} aria-hidden="true" /> {L('Kept','محفوظة')}</span>
    : <button type="button" className="btn-soft min-h-[44px] shrink-0 px-3 text-[13px]" onClick={()=>keep(x)}><Plus size={15} aria-hidden="true" /> {L('Keep','احتفظ')}</button>;
  const renderResults=(session,kind,visible,show)=>{
    const ranked=proposalRank(session).filter(r=>kind!=='wide'||!found?.papers.some(x=>sameProposalPaper(x,r.paper)));
    const totals=Object.entries(session.source).map(([name,v])=>name+': '+(v.total==null?L('count unavailable','العدد غير متاح'):v.total.toLocaleString())).join(' · ');
    const shownCount=Math.min(visible,ranked.length);
    return <section className="space-y-2" data-proposal-search-results={kind}>
      <p className="font-semibold text-[14px]">{kind==='wide'?L('Broader citation candidates — screen relevance','مراجع من بحث أوسع — افحص الصلة'):L('Search results — keep the relevant papers','نتائج البحث — احتفظ بالأوراق ذات الصلة')}</p>
      <p className="muted text-[12px]">{L(`Showing ${shownCount} of ${ranked.length} distinct retrieved records. Index totals may overlap: ${totals}.`,`عرض ${shownCount} من ${ranked.length} سجلًا فريدًا مسترجعًا. قد تتداخل أعداد الفهارس: ${totals}.`)}</p>
      <p className="rounded-[12px] bg-surface-wash px-3 py-2 text-[13px] leading-5" data-asked="true" dir="auto">{session.plan.typed?L(`Search as typed: ${session.query}`,`بحث كما كُتب: ${session.query}`):L(`Search concepts: ${session.plan.names.map(n=>n.join(' or ')).join('; and ')}.`,`مفاهيم البحث: ${session.plan.names.map(n=>n.join(' أو ')).join('؛ و')}.`)}</p>
      <details className="rounded-xl border border-line p-2 text-[12px]"><summary className="cursor-pointer font-semibold">{L('Exact database queries','استعلامات قواعد البيانات الفعلية')}</summary>{Object.entries(session.source).map(([name,v])=><p key={name} className="break-words py-1" dir="ltr"><b>{name}:</b> {v.query}</p>)}</details>
      {!!session.errors.length&&<p role="status" className="text-amber-800 dark:text-amber-200 text-[13px]">{L(`Incomplete search: ${session.errors.join(', ')} did not answer. Retry or broaden; this does not mean no evidence exists.`,`بحث غير مكتمل: لم تُجب ${session.errors.join('، ')}. حاول مرة أخرى أو وسّع البحث؛ لا يعني ذلك عدم وجود أدلة.`)}</p>}
      {!ranked.length&&!session.errors.length&&<p className="muted text-[13px]">{L('No distinct new records in this batch. Try a broader topic or other terms.','لا توجد سجلات جديدة فريدة في هذه الدفعة. جرّب موضوعًا أوسع أو كلمات أخرى.')}</p>}
      <ul className="divide-y divide-line">{ranked.slice(0,visible).map(r=>row(r.paper,keepAction(r.paper),r))}</ul>
      {visible<ranked.length&&<button type="button" className="btn-soft min-h-[44px] w-full" onClick={()=>show(v=>v+20)}>{L(`Show 20 more retrieved records (${ranked.length-visible} remaining)`,`اعرض 20 سجلًا إضافيًا (${ranked.length-visible} متبقيًا)`)}</button>}
      {proposalSearchHasMore(session)&&<button type="button" className="btn-soft min-h-[44px] w-full" disabled={!!busy} onClick={()=>search(kind,session)}>{L(session.errors.length?'Retry / load next database page':'Load next database page',session.errors.length?'أعد المحاولة / الصفحة التالية':'حمّل الصفحة التالية من قواعد البيانات')}</button>}
      {!proposalSearchHasMore(session)&&session.pages>=4&&<p className="muted text-[12px]">{L('Search limit reached for this query. Refine terms or use More ways to search.','بلغت حد البحث لهذه الكلمات. عدّل الكلمات أو استخدم طرق بحث أخرى.')}</p>}
      <p className="muted text-[12px]">{L('All access types are included. Results are ranked by topic terms, not guaranteed relevance; read before citing. Broad studies cannot establish a gap in your country or setting. This is a bounded discovery search, not an exhaustive systematic review.','يشمل البحث جميع أنواع الوصول. الترتيب حسب كلمات الموضوع وليس ضمانًا للصلة؛ اقرأ قبل الاستشهاد. الدراسات العامة لا تثبت فجوة في بلدك أو بيئتك. بحث استكشافي محدود وليس مراجعة منهجية شاملة.')}</p>
    </section>;
  };
  return (
    <>
      <Field label={L('Search words, from your question', 'كلمات البحث، من سؤالك')}><Text rows={2} value={f.search} disabled={Boolean(busy)} onChange={(search) => set({ search })} dir="ltr" /></Field>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={`${btn} bg-brand-800 text-white disabled:opacity-50`} disabled={Boolean(busy) || !String(f.search || '').trim()} onClick={run}>{busy === 'search' ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Search size={16} aria-hidden="true" />} {L('Search PubMed and Europe PMC', 'ابحث في PubMed وEurope PMC')}</button>
        <Link to={`/literature?q=${encodeURIComponent(f.search || '')}&project=${encodeURIComponent(project?.id||'')}`} className="text-[13px] font-semibold text-brand-800 underline">{L('More ways to search', 'طرق أخرى للبحث')}</Link>
      </div>
      {proposalSearchSuggestions(f).length>0&&<div className="rounded-xl bg-surface-wash p-3 space-y-2"><p className="text-[13px] font-semibold">{L('Suggested focused searches from your question','اقتراحات بحث مركّز من سؤالك')}</p><p className="muted text-[12px]">{L('Choose to edit the search words first. These alternatives are not sent until you tap Search.','اختر لتعديل كلمات البحث أولًا. لا تُرسل هذه البدائل حتى تضغط بحث.')}</p>{proposalSearchSuggestions(f).map(x=><button key={x.query} type="button" disabled={!!busy} className="btn-soft min-h-[44px] w-full px-3 text-start text-[13px] flex flex-wrap gap-1" onClick={()=>set({search:x.query})}><span className="font-semibold">{x.label==='context'?L('Country context','السياق الجغرافي'):L('Service quality / setting','جودة الخدمة / البيئة')}:</span> <span dir="ltr" className="break-words">{x.query}</span></button>)}</div>}
      <p className="muted text-[12px]">{L('Only these search words go to the public databases; do not include identifiable patient or confidential information.','ترسل كلمات البحث هذه فقط إلى قواعد البيانات العامة؛ لا تُدخل بيانات مرضى معرّفة أو معلومات سرية.')}</p>
      <ErrorNote error={error} />
      {(busy==='search'||busy==='wide-search')&&<Waiting what={L('Searching PubMed and Europe PMC.','أبحث في PubMed وEurope PMC.')} L={L}/>}
      {found&&renderResults(found,'exact',shown,setShown)}
      {found&&broaderProposalQuery(f.search)&&!wide&&<button type="button" className="btn-soft min-h-[44px] w-full" disabled={!!busy} onClick={()=>search('wide')}>{L(`Search broader related papers: ${broaderProposalQuery(f.search)}`,`ابحث عن أوراق مرتبطة أوسع: ${broaderProposalQuery(f.search)}`)}</button>}
      {wide&&renderResults(wide,'wide',wideShown,setWideShown)}
      {papers.length > 0 && (
        <details className="rounded-[14px] bg-surface-wash px-3 py-2" open={!found && papers.length < 6}>
          <summary className="flex min-h-[36px] cursor-pointer items-center text-[13px] font-semibold">{L(`Your papers (${papers.length})`, `أوراقك (${papers.length})`)}</summary>
          <ul className="divide-y divide-line">{papers.map((x) => row(x, <button type="button" onClick={() => drop(x)} aria-label={L('Take it out', 'أخرجها')} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-card"><X size={16} /></button>))}</ul>
        </details>
      )}
      {/^#{1,3}\s/m.test(f.known || '') && !editing ? (
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2"><p className="text-[13px] font-semibold">{L('What these papers say', 'ما تقوله هذه الأوراق')}<span className="muted block text-[12px] font-normal leading-4">{L('This is your literature review.', 'هذه هي مراجعة الأدبيات.')}</span></p>
            <button type="button" className="btn-soft min-h-[40px] shrink-0 px-3 text-[13px]" onClick={() => setEditing(true)}>{L('Edit', 'عدّل')}</button></div>
          <DocView text={f.known} label={L('Your literature review', 'مراجعة الأدبيات')} />
        </div>
      ) : (
        <Field label={L('What these papers say', 'ما تقوله هذه الأوراق')} hint={editing ? L('A line that starts with ### is a heading.', 'السطر الذي يبدأ بـ ### عنوان.') : L('This is your literature review.', 'هذه هي مراجعة الأدبيات.')}><Text rows={f.known ? 9 : 4} value={f.known} disabled={busy==='write'||busy==='claims'} onChange={(known) => set({ known })} /></Field>
      )}
      {editing && <button type="button" className="btn-ghost min-h-[40px] px-3 text-[13px]" onClick={() => setEditing(false)}><Check size={15} aria-hidden="true" /> {L('Done editing', 'انتهيت من التعديل')}</button>}
      {busy !== 'write' && busy !== 'claims' && <ClaimCheck id={`${p.id}:known`} text={f.known || ''} sources={sources} kept={p.claims} onKept={keepClaims} onText={(known) => set({ known })} L={L} />}
      {(writeProgress||p.litAttempt)&&<ProposalProgress progress={writeProgress||p.litAttempt} live={live} L={L}/>}
      <button type="button" className="btn-soft min-h-[44px] w-full px-3 text-[14px]" disabled={!ready||Boolean(busy)||papers.length<3} onClick={write}><Sparkles size={16} aria-hidden="true"/>{busy==='write'||busy==='claims'?L('Working — see source progress above','جارٍ العمل — راجع التقدم أعلاه'):f.known?L('Write it again from my papers','اكتبها من جديد من أوراقي'):L('Write it from my papers','اكتبها من أوراقي')}</button>
      {papers.length>0&&<p className="muted text-[12px]">{L(`${papers.length} kept citation candidates; ${papers.filter(x=>!x.retracted&&(x.doi||x.pmid)&&String(x.abstract||'').trim().split(/\s+/).length>40).length} have indexed abstracts eligible for the automated review (up to 20 used). Metadata-only and retracted records do not support automated claims.`,`${papers.length} مرجعًا محفوظًا؛ ${papers.filter(x=>!x.retracted&&(x.doi||x.pmid)&&String(x.abstract||'').trim().split(/\s+/).length>40).length} لها ملخصات مفهرسة صالحة للمراجعة الآلية (حتى 20). السجلات المرجعية فقط والأوراق المسحوبة لا تدعم الادعاءات الآلية.`)}</p>}
      <p className="muted text-[12px] leading-4">{L('Factual claims need verified source quotations; a research-gap inference is labelled separately. Abstract-only checks are not full-text appraisal.', 'يجب أن تقتبس كل جملة من إحدى أوراقك. تُحذف الجملة التي لا توجد كلماتها في ورقتها.')}{p.litInfo?.checked ? L(` Last time: ${p.litInfo.checked} sentences checked, ${p.litInfo.dropped} left out.`, ` آخر مرة: فُحصت ${p.litInfo.checked} جملة وحُذفت ${p.litInfo.dropped}.`) : ''}</p>
    </>
  );
}

function Gap({ p, f, papers, set, change, L }) {
  const sources = useMemo(() => claimSources(p, papers), [p.litRefs, papers]); // eslint-disable-line react-hooks/exhaustive-deps
  const field = <Field label={L('What is still not known?', 'ما الذي لا يزال مجهولًا؟')} hint={L('One or two sentences: not studied here, not in this age, not with this outcome, or the results disagree.', 'جملة أو جملتان: لم يُدرس هنا، أو في هذا العمر، أو بهذه النتيجة، أو تختلف النتائج.')}><Text value={f.gap} onChange={(gap) => set({ gap })} /></Field>;
  return <>{field}<ClaimCheck id={`${p.id}:gap`} text={f.gap || ''} sources={sources} kept={p.claims} onKept={(claims) => change((x, mine) => settle({ ...x, claims: mergeKept(x.claims, claims) }, mine))} onText={(gap) => set({ gap })} L={L} /></>;
}

function Aims({ p, f, set, L }) {
  const aims = f.aims || [];
  return (
    <>
      <Field label={L('General objective', 'الهدف العام')}><Text rows={2} value={f.general} onChange={(general) => set({ general })} /></Field>
      <div className="space-y-2">
        <p className="text-[13px] font-semibold">{L('Specific objectives', 'الأهداف المحددة')}</p>
        {aims.map((x, i) => (
          <div key={i} className="flex items-start gap-1">
            <span className="muted w-5 shrink-0 pt-3 text-center text-[13px] font-semibold">{i + 1}</span>
            <Text rows={2} value={x} aria-label={L(`Objective ${i + 1}`, `الهدف ${i + 1}`)} onChange={(t) => set({ aims: aims.map((y, k) => (k === i ? t : y)) })} />
            <button type="button" aria-label={L('Remove', 'احذف')} className="grid h-11 w-9 shrink-0 place-items-center text-slate-500" onClick={() => set({ aims: aims.filter((_, k) => k !== i) })}><Trash2 size={16} /></button>
          </div>
        ))}
        {aims.length < 5 && <button type="button" className="btn-ghost min-h-[40px] px-3 text-[13px]" onClick={() => set({ aims: [...aims, ''] })}><Plus size={15} aria-hidden="true" /> {L('Add an objective', 'أضف هدفًا')}</button>}
      </div>
      {!isReview(p) && <Field label={L('Hypothesis (if you test one)', 'الفرضية (إن وُجدت)')}><Text rows={2} value={f.hypothesis} onChange={(hypothesis) => set({ hypothesis })} /></Field>}
      {['thesis', 'grant'].includes(p.templateId) && <Field label={L('Who will use the result, and how?', 'من سيستفيد من النتيجة وكيف؟')} hint={L('This becomes the significance of the study.', 'يصبح هذا أهمية الدراسة.')}><Text rows={2} value={f.benefit} onChange={(benefit) => set({ benefit })} /></Field>}
    </>
  );
}

function Design({ p, f, set, L }) {
  const hint = suggestDesign(f);
  const d = designById(f.design);
  return (
    <>
      <div>
        <p className="text-[13px] font-semibold">{L('Design', 'التصميم')}</p>
        <div className="mt-1 flex flex-wrap gap-2" role="radiogroup">
          {DESIGNS.map((x) => <button key={x.id} type="button" role="radio" aria-checked={f.design === x.id} className={`chip ${f.design === x.id ? 'chip-on' : ''}`} onClick={() => set({ design: x.id })}>{L(x.en, x.ar)}</button>)}
        </div>
        {d && <p className="mt-2 text-[13px] leading-5">{d.say}{hint.id === d.id && <span className="muted"> {L(`Suggested because ${hint.why}.`, 'مقترح بناءً على سؤالك.')}</span>}</p>}
      </div>
      {isCluster(f) && <Field label={L('What is randomised?', 'ما الذي يُوزَّع عشوائيًا؟')} hint={L('In the plural: health centres, wards, schools. The sample size, the analysis and the consent forms use this word.', 'بالجمع: health centres أو wards أو schools. يُستخدم في حجم العينة والتحليل ونماذج الموافقة.')}><Line value={f.unit} onChange={(unit) => set({ unit })} /></Field>}
      <Field label={L('Where, and when?', 'أين ومتى؟')} hint={L('The hospital or area, and the months.', 'المستشفى أو المنطقة، والأشهر.')}><Line value={f.setting} onChange={(setting) => set({ setting })} placeholder={L('Kassala Teaching Hospital, March to August 2027', 'مستشفى كسلا التعليمي، مارس إلى أغسطس 2027')} /></Field>
      {(isTrial(f) || (p.templateId === 'clinical' && !d)) && <Field label={L('What is given: amount, how often, how long', 'ما يُعطى: المقدار والتكرار والمدة')}><Text rows={2} value={f.given} onChange={(given) => set({ given })} /></Field>}
      {isTrial(f) && isProduct(f) && <Field label={L('Known side effects', 'الآثار الجانبية المعروفة')} hint={L('These go into the consent form.', 'تُكتب في نموذج الموافقة.')}><Text rows={2} value={f.harms} onChange={(harms) => set({ harms })} /></Field>}
      <Field label={L('Who can take part', 'من يمكنه المشاركة')}><Text rows={2} value={f.include} onChange={(include) => set({ include })} /></Field>
      <Field label={L('Who cannot', 'من لا يمكنه')}><Text rows={2} value={f.exclude} onChange={(exclude) => set({ exclude })} /></Field>
      <Field label={isCluster(f) ? L('How places are randomised and people chosen', 'كيف تُوزَّع الأماكن ويُختار المشاركون') : L('How they are chosen', 'كيف يُختارون')}><Text rows={3} value={f.sampling} onChange={(sampling) => set({ sampling })} /></Field>
      <Field label={L('How the data are collected', 'كيف تُجمع البيانات')}><Text rows={2} value={f.collect} onChange={(collect) => set({ collect })} placeholder={L('Who asks or measures, with which form, and on which days', 'من يسأل أو يقيس، وبأي نموذج، وفي أي أيام')} /></Field>
    </>
  );
}

function Sample({ p, f, put, L }) {
  const d = designById(f.design);
  return (
    <>
      {d?.calc
        ? <SampleSize key={`${calcFor(p.chain.f)}${measureFor(p.chain.f)}`} start={calcFor(p.chain.f)} measure={measureFor(p.chain.f)} units={p.sampleUnit || clusterWords(p.chain.f)} onUnits={(sampleUnit) => put({ sampleUnit })} randomised={isRandomised(p.chain.f)} saved={p.sampleSizeText} onUse={(sampleSizeText) => put({ sampleSizeText })} />
        : <p className="text-[14px] leading-6">{L('This design has no formula. Say how many you expect to talk to, and that you will stop when new interviews add nothing new.', 'لا توجد معادلة لهذا التصميم. اذكر العدد المتوقع، وأنك ستتوقف عندما لا تضيف المقابلات جديدًا.')}</p>}
      <Field label={L('The sentence for your methods', 'الجملة الخاصة بالمنهجية')} hint={L('Add where the expected numbers came from.', 'أضف مصدر الأرقام المتوقعة.')}><Text rows={3} value={p.sampleSizeText} onChange={(sampleSizeText) => put({ sampleSizeText })} /></Field>
    </>
  );
}

/** The analysis and the limitations as the variables would write them now, when a role changed after they were written. */
function StaleAnalysis({ p, set, change, L }) {
  const stale = staleAnalysis(p);
  const [edit, setEdit] = useState(null);
  const names = { analysis: L('Analysis plan', 'خطة التحليل'), weak: L('Limitations', 'محددات الدراسة') };
  const keys = Object.keys(stale);
  if (!keys.length) return null;
  return (
    <div className="space-y-2 rounded-[14px] border border-amber-300 bg-amber-50 p-3 text-[13px] leading-5 text-amber-900 dark:bg-amber-900/20 dark:text-amber-100" data-stale-analysis={keys.join(' ')}>
      <p className="font-semibold">{L('You changed what a variable is for, and the text below was written before that. Written again from your variables, it would read:', 'غيّرت دور أحد المتغيرات بعد كتابة النص أدناه. لو كُتب من جديد من متغيراتك لكان:')}</p>
      {keys.map((k) => (
        <div key={k} className="space-y-1"><p className="font-semibold">{names[k]}</p>
          {edit ? <Text rows={7} value={edit[k]} aria-label={names[k]} onChange={(x) => setEdit({ ...edit, [k]: x })} /> : <p className="max-h-36 overflow-y-auto whitespace-pre-line rounded-[10px] bg-card p-2 text-ink" dir="auto" tabIndex={0}>{stale[k]}</p>}</div>
      ))}
      <div className="flex flex-wrap gap-2">
        {!edit && <button type="button" className="btn-primary min-h-[44px] px-4 text-[14px]" onClick={() => set(stale)}><Check size={15} aria-hidden="true" /> {L('Add', 'أضف')}</button>}
        {edit
          ? <button type="button" className="btn-primary min-h-[44px] px-4 text-[14px]" onClick={() => { set(edit); setEdit(null); }}><Check size={15} aria-hidden="true" /> {L('Add', 'أضف')}</button>
          : <button type="button" className="btn-soft min-h-[44px] px-3 text-[14px]" onClick={() => setEdit(stale)}>{L('Edit, then add', 'عدّل ثم أضف')}</button>}
        <button type="button" className="btn-ghost min-h-[44px] px-3 text-[14px]" onClick={() => { if (edit) setEdit(null); else change((q, mine) => keepAnalysis(q, mine)); }}>{edit ? L('Cancel', 'إلغاء') : L('Leave it', 'اتركه')}</button>
      </div>
      <p className="text-[12px]">{L('Add replaces the text below.', 'الإضافة تستبدل النص أدناه.')}</p>
    </div>
  );
}

function Measures({ p, f, set, change, L }) {
  const vars = f.vars || [];
  const edit = (i, x) => set({ vars: vars.map((y, k) => (k === i ? { ...y, ...x } : y)) });
  return (
    <>
      <div className="space-y-2">
        <p className="text-[13px] font-semibold">{L(`Variables (${vars.length})`, `المتغيرات (${vars.length})`)}</p>
        {vars.map((x, i) => (
          <div key={i} className="space-y-2 rounded-[14px] bg-surface-wash p-2">
            <div className="flex gap-1"><Line value={x.name} aria-label={L('Name', 'الاسم')} onChange={(name) => edit(i, { name, ...(x.role === 'background' && isIdName(name) ? { role: 'id', type: 'text' } : {}) })} />
              <button type="button" aria-label={L('Remove', 'احذف')} className="grid h-12 w-10 shrink-0 place-items-center text-slate-500" onClick={() => set({ vars: vars.filter((_, k) => k !== i) })}><Trash2 size={16} /></button></div>
            <div className="grid grid-cols-2 gap-2">
              <select className="input px-2 text-[14px]" aria-label={L('Role', 'الدور')} value={x.role} onChange={(e) => edit(i, { role: e.target.value })}>{VAR_ROLES.map(([id, en, ar]) => <option key={id} value={id}>{L(en, ar)}</option>)}</select>
              <select className="input px-2 text-[14px]" aria-label={L('Type', 'النوع')} value={x.type} onChange={(e) => edit(i, { type: e.target.value })}>{VAR_TYPES.map(([id, en, ar]) => <option key={id} value={id}>{L(en, ar)}</option>)}</select>
            </div>
            {x.type === 'choice' && <Line value={x.options} aria-label={L('Options', 'الخيارات')} onChange={(options) => edit(i, { options })} placeholder={L('The options, for example: Nurse, Doctor, Other', 'الخيارات، مثال: ممرض، طبيب، أخرى')} />}
            <Line value={x.how} onChange={(how) => edit(i, { how })} placeholder={L('How it is measured, for example: digital scale, to 0.1 kg', 'كيف يُقاس، مثال: ميزان رقمي')} />
          </div>
        ))}
        <button type="button" className="btn-ghost min-h-[40px] px-3 text-[13px]" onClick={() => set({ vars: [...vars, { name: '', role: 'background', type: 'number', how: '' }] })}><Plus size={15} aria-hidden="true" /> {L('Add a variable', 'أضف متغيرًا')}</button>
      </div>
      <StaleAnalysis p={p} set={set} change={change} L={L} />
      <Field label={L('Analysis plan', 'خطة التحليل')} hint={L('It follows the variables above until you change it.', 'تتبع المتغيرات أعلاه حتى تعدّلها.')}><Text rows={8} value={f.analysis} onChange={(analysis) => set({ analysis })} /></Field>
      <Field label={L('Limitations', 'محددات الدراسة')} hint={L('What could mislead a reader: other causes (confounding), being watched (observer effect), who takes part (selection). Make each one fit your place.', 'ما قد يضلل القارئ: أسباب أخرى (التشويش)، أثر المراقبة، من يشارك (الاختيار). اجعل كل واحد مناسبًا لمكانك.')}><Text rows={5} value={f.weak} onChange={(weak) => set({ weak })} /></Field>
    </>
  );
}

const Criteria = ({ f, set, L }) => (
  <>
    <Field label={L('Studies you include', 'الدراسات المشمولة')}><Text rows={5} value={f.include} onChange={(include) => set({ include })} /></Field>
    <Field label={L('Studies you leave out', 'الدراسات المستبعدة')}><Text rows={2} value={f.exclude} onChange={(exclude) => set({ exclude })} /></Field>
    <Field label={L('Language and years', 'اللغة والسنوات')}><Line value={f.limits} onChange={(limits) => set({ limits })} /></Field>
  </>
);
const SearchPlan = ({ f, set, L }) => (
  <>
    <Field label={L('Where you will search', 'أين ستبحث')}><Text rows={2} value={f.sources} onChange={(sources) => set({ sources })} /></Field>
    <Field label={L('Search words for PubMed', 'كلمات البحث في PubMed')} hint={L('The Studies page starts from these.', 'تبدأ صفحة الدراسات من هذه الكلمات.')}><Text rows={3} dir="ltr" value={f.strategy} onChange={(strategy) => set({ strategy })} /></Field>
    <Field label={L('Who screens, and how', 'من يفرز وكيف')}><Text rows={4} value={f.selection} onChange={(selection) => set({ selection })} /></Field>
    <Field label={L('What you take from each study, one per line', 'ما تأخذه من كل دراسة، سطر لكل بند')}><Text rows={6} value={f.items} onChange={(items) => set({ items })} /></Field>
  </>
);
const Synth = ({ f, set, L }) => (
  <>
    <Field label={L('Risk of bias and certainty', 'خطر التحيز ودرجة اليقين')}><Text rows={4} value={f.rob} onChange={(rob) => set({ rob })} /></Field>
    <Field label={L('How the results are combined', 'كيف تُجمع النتائج')}><Text rows={6} value={f.analysis} onChange={(analysis) => set({ analysis })} /></Field>
  </>
);

function Plan({ p, f, set, put, L }) {
  const phases = p.timeline || [];
  const budget = p.budget || [];
  const redate = (list, from = phases[0]?.start) => put({ timeline: buildTimeline(list, new Date(from || Date.now())).map((x) => ({ ...x, start: x.start.toISOString(), end: x.end.toISOString() })) });
  const begins = (() => { const t = new Date(phases[0]?.start || Date.now()); return Number.isNaN(t.getTime()) ? '' : t.toISOString().slice(0, 7); })();
  const month = (d) => (d && !Number.isNaN(new Date(d).getTime()) ? new Date(d).toLocaleDateString(L('en-GB', 'ar-EG-u-nu-latn'), { month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
  const span = (x) => { const a = month(x.start); const b = month(endMonth(x)); return a === b ? a : L(`${a} to ${b}`, `${a} إلى ${b}`); };
  const thisMonth = new Date().toISOString().slice(0, 7);
  const shorter = shorterSteps(p);
  const bill = (i, x) => put({ budget: budget.map((y, k) => (k === i ? { ...y, ...x } : y)) });
  return (
    <>
      <Field label={isReview(p) ? L('Ethics and registration', 'الأخلاقيات والتسجيل') : L('Ethics', 'الأخلاقيات')} hint={L('Fill in what stands in [brackets].', 'املأ ما بين [الأقواس].')}><Text rows={7} value={f.ethics} onChange={(ethics) => set({ ethics })} /></Field>
      {p.templateId === 'grant' && <Field label={L('The team, and why it can do this', 'الفريق ولماذا يستطيع')}><Text value={f.team} onChange={(team) => set({ team })} /></Field>}
      <div className="space-y-2">
        <div className="flex items-end justify-between gap-2"><p className="text-[13px] font-semibold">{L('Timeline, in months', 'الجدول الزمني بالأشهر')}</p>
          <label className="text-[12px] font-semibold">{L('Starts', 'يبدأ')} <input type="month" className="input !min-h-[40px] !w-auto px-2 text-[14px]" min={thisMonth} value={begins} onChange={(e) => e.target.value && redate(phases, `${e.target.value}-01T12:00:00Z`)} /></label></div>
        {begins && begins < thisMonth && <p className="rounded-[12px] bg-amber-50 px-3 py-2 text-[13px] leading-5 text-amber-900 dark:bg-amber-900/20 dark:text-amber-100">{L('This timeline starts in a month that has passed.', 'يبدأ هذا الجدول في شهر مضى.')} <button type="button" className="font-semibold underline" onClick={() => redate(phases, `${thisMonth}-01T12:00:00Z`)}>{L('Start it this month', 'ابدأه هذا الشهر')}</button></p>}
        {shorter && (
          <div className="space-y-2 rounded-[14px] border border-amber-300 bg-amber-50 p-3 text-[13px] leading-5 text-amber-900 dark:bg-amber-900/20 dark:text-amber-100" data-shorter="true">
            {shorter.late
              ? <p className="font-semibold">{L('There is no time left to prepare before the months you gave for the field work. Choose later months in the design step.', 'لم يبق وقت للتحضير قبل أشهر العمل الميداني التي ذكرتها. اختر أشهرًا لاحقة في خطوة التصميم.')}</p>
              : <>
                <p className="font-semibold">{L(`The work before the field work must fit in ${shorter.months} ${shorter.months === 1 ? 'month' : 'months'}. It could be:`, `يجب أن يتسع ما قبل العمل الميداني في ${shorter.months} أشهر. يمكن أن يكون:`)}</p>
                <p>{shorter.phases.filter((x, i) => Number(phases[i]?.months) !== x.months).map((x) => `${x.name}: ${x.months} ${x.months === 1 ? 'month' : 'months'}`).join('; ')}</p>
                <button type="button" className="btn-soft min-h-[44px] px-3 text-[14px]" onClick={() => put({ timeline: shorter.timeline })}>{L('Use the shorter steps', 'استخدم الخطوات الأقصر')}</button>
              </>}
          </div>
        )}
        {(phases.length ? phases : []).map((x, i) => (
          <div key={i}>
          <div className="flex items-center gap-1">
            <Line value={x.name} aria-label={L('Work', 'العمل')} onChange={(name) => put({ timeline: phases.map((y, k) => (k === i ? { ...y, name } : y)) })} />
            <input type="number" min="1" aria-label={L('Months', 'الأشهر')} className="input !w-[68px] shrink-0 px-2 text-center" value={x.months} onChange={(e) => redate(phases.map((y, k) => (k === i ? { ...y, months: Math.max(1, Number(e.target.value) || 1) } : y)))} />
            <button type="button" aria-label={L('Remove', 'احذف')} className="grid h-11 w-9 shrink-0 place-items-center text-slate-500" onClick={() => redate(phases.filter((_, k) => k !== i))}><Trash2 size={16} /></button>
          </div>
          <p className="muted px-1 text-[12px] leading-4" data-phase-dates="true">{span(x)}</p>
          </div>
        ))}
        <button type="button" className="btn-ghost min-h-[40px] px-3 text-[13px]" onClick={() => redate(phases.length ? [...phases, { name: '', months: 1 }] : DEFAULT_PHASES)}><Plus size={15} aria-hidden="true" /> {L('Add work', 'أضف عملًا')}</button>
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between"><p className="text-[13px] font-semibold">{L('Budget (if you are asked for one)', 'الميزانية (إن طُلبت)')}</p>{budget.length > 0 && <p className="text-[13px] font-semibold tabular">{L('Total', 'المجموع')} {money(budgetTotal(p), p.currency)}</p>}</div>
        {budget.length > 0 && <label className="flex items-center gap-2 text-[13px] font-semibold">{L('Currency', 'العملة')} <select className="input !min-h-[40px] !w-auto px-2 text-[14px]" value={p.currency || ''} onChange={(e) => put({ currency: e.target.value })}><option value="">{L('Choose', 'اختر')}</option>{CURRENCIES.map((x) => <option key={x} value={x}>{x}</option>)}</select></label>}
        {budget.map((x, i) => (
          <div key={i} className="grid grid-cols-[1fr_60px_84px_36px] items-center gap-1">
            <Line value={x.name} aria-label={L('Item', 'البند')} placeholder={L('Item', 'البند')} onChange={(name) => bill(i, { name })} />
            <input type="number" aria-label={L('Number', 'العدد')} className="input px-1 text-center" value={x.qty} onChange={(e) => bill(i, { qty: e.target.value })} />
            <input type="number" aria-label={L('Unit cost', 'تكلفة الوحدة')} className="input px-1 text-center" value={x.cost} onChange={(e) => bill(i, { cost: e.target.value })} />
            <button type="button" aria-label={L('Remove', 'احذف')} className="grid h-11 place-items-center text-slate-500" onClick={() => put({ budget: budget.filter((_, k) => k !== i) })}><Trash2 size={16} /></button>
          </div>
        ))}
        <button type="button" className="btn-ghost min-h-[40px] px-3 text-[13px]" onClick={() => put({ budget: [...budget, { name: '', qty: 1, cost: 0 }] })}><Plus size={15} aria-hidden="true" /> {L('Add an item', 'أضف بندًا')}</button>
      </div>
    </>
  );
}

// ---------- the last step ----------

/** The AI sometimes repeats the name of the section as a heading; the document has it already. */
const plainHeads = (x) => String(x || '').replace(/^\s*#{1,4}\s+[^\n]*\n+/, '').trim();
const PROSE = ['background', 'rationale', 'need', 'summary', 'significance', 'impact'];

function Document({ p, papers, put, change, L, onStep, onPanel, project }) {
  const navigate = useNavigate();
  const ready = useAiReady();
  const [settings] = useStore('settings', {});
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [draft, setDraft] = useState(null);
  const live = usePipelineLive(`proposal:${p.id}`);
  const cover = { author: settings.myName || '', ...(p.cover || {}) };
  const setCover = (x) => put({ cover: { ...cover, ...x } });
  const doc = { ...p, cover };
  const refs = papers.map((x) => formatReference(x, 'vancouver'));
  const text = useMemo(() => fullProposal(doc, refs, { papers }), [p, papers, settings.myName]); // eslint-disable-line react-hooks/exhaustive-deps
  const points = openPoints(doc, papers);
  const sources = useMemo(() => claimSources(p, papers), [p.litRefs, papers]); // eslint-disable-line react-hooks/exhaustive-deps
  const keepClaims = (claims) => change((x, mine) => settle({ ...x, claims: mergeKept(x.claims, claims) }, mine));
  const box = useRef(null);
  const own = ownSections(p);
  const t = templateOf(p);
  const thin = t.sections.filter((x) => PROSE.includes(x.id) && wordCount(p.sections?.[x.id]) < x.words / 2);
  const base = fileName(p.title);
  const act = async (name, fn) => { setBusy(name); setError(''); setNote(''); try { setNote(await fn() || ''); } catch (e) { setError(e.message); } setBusy(''); };
  const word = (name, md, title, file) => act(name, () => saveToDevice(markdownToDocx(md, title, { look: guideOf(project, 'proposal')?.look || null }), `${file}.docx`));
  const aims = aimsPage(p);
  const consents = isReview(p) ? [] : participantsOf(p.chain.f);
  const docs = [
    ['word', L('Full proposal', 'المقترح الكامل'), L('Word, to edit and send', 'Word، للتعديل والإرسال'), FileText, () => word('word', text, p.title || 'Research proposal', base)],
    ['pdf', L('Full proposal', 'المقترح الكامل'), L('PDF, to read and print', 'PDF، للقراءة والطباعة'), FileDown, () => act('pdf', async () => { const { markdownPdf } = await import('../lib/docPdf.js'); return saveToDevice(await markdownPdf(text), `${base}.pdf`); })],
    ['aims', L('One-page aims', 'صفحة الأهداف'), L('Word, for a quick reader', 'Word، لقارئ مستعجل'), ListChecks, () => word('aims', aimsText(aims.parts, aims.aims, aims.title).split('\n\n').map((x, i) => (i ? x : `# ${x}`)).join('\n\n'), 'Specific aims', `${base}-aims`)],
    ...(isReview(p) ? [] : [
      ['consent', consents.length > 1 ? L('Consent forms', 'نماذج الموافقة') : L('Consent form', 'نموذج الموافقة'), consents.length > 1 ? L(`Word: ${consents.map((x) => formName(x, p.chain.f).replace(/^(Consent|Permission) form for (the |a )?/, '')).join(', ')}`, `Word: ${consents.map((x) => formName(x, p.chain.f, true)).join('، ')}`) : L('Word, for the ethics committee', 'Word، للجنة الأخلاقيات'), FileText, () => word('consent', consentForm(doc), 'Consent form', `${base}-consent`)],
      ['form', L('Data collection form', 'نموذج جمع البيانات'), L('Word, to print and pilot', 'Word، للطباعة والتجربة'), FileText, () => word('form', dataForm(doc), 'Data collection form', `${base}-data-form`)],
    ]),
  ];
  const expand = (x) => act(`sec-${x.id}`, async () => {
    const f = p.chain.f;
    const said = [f.O && `Main outcome: ${f.O}`, f.question && `Research question: ${f.question}`, f.gap && `Gap: ${f.gap}`, f.general && `Objective: ${f.general}`, f.setting && `Place: ${f.setting}`].filter(Boolean).join('\n');
    const out = await proposalSection({ sectionName: x.name, hint: x.hint, words: x.words, proposalTitle: p.title, pico: p.pico, existing: [p.sections?.[x.id], said, guideNoteFor(p.projectId, 'proposal', x.name)].filter(Boolean).join('\n\n'), papers: papers.slice(0, 12) });
    // The draft is read against its papers before it can be used.
    const whole = readSection(plainHeads(out), f);
    const clean = withoutAbsenceCitations(whole.text, sources).text;
    setDraft({ id: x.id, name: x.name, text: clean, missing: whole.missing });
    const claims = await checkClaims({ liveId: `proposal:${p.id}`, text: clean, sources, kept: p.claims, onPartial: keepClaims }).catch(() => null);
    if (claims) keepClaims(claims);
  });
  return (
    <>
      {points.length > 0 ? (
        <div className="rounded-[14px] border border-amber-300 bg-amber-50 p-3 text-amber-900" data-open-points={points.length}>
          <p className="flex items-center gap-2 text-[14px] font-semibold"><CircleAlert size={16} aria-hidden="true" /> {L(`${points.length} ${points.length === 1 ? 'thing' : 'things'} left before you send it`, `بقي ${points.length} قبل الإرسال`)}</p>
          <ul>{points.map((x) => <li key={x.en}><button type="button" onClick={() => (x.step === 'document' ? box.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' }) : onStep(x.step))} className="flex min-h-[40px] w-full items-center gap-2 text-start text-[13px] leading-5 underline-offset-2 hover:underline"><span className="min-w-0 flex-1">{L(x.en, x.ar)}</span><ArrowRight size={14} className="flip-rtl shrink-0" aria-hidden="true" /></button></li>)}</ul>
        </div>
      ) : <p className="flex items-center gap-2 rounded-[14px] bg-emerald-50 p-3 text-[14px] font-semibold text-emerald-900"><Check size={16} aria-hidden="true" /> {L('Every section is filled in.', 'كل الأقسام مكتملة.')}</p>}

      <div ref={box} className="grid scroll-mt-24 gap-3 sm:grid-cols-2">
        <Field label={L('What the cover calls it', 'ما يسميه الغلاف')}>
          <select className="input w-full text-[15px]" value={coverLabels(p).includes(cover.label) ? cover.label : coverLabels(p)[0]} onChange={(e) => setCover({ label: e.target.value })}>{coverLabels(p).map((x) => <option key={x}>{x}</option>)}</select>
        </Field>
        <Field label={L('Researcher', 'الباحث')}><Line value={cover.author} onChange={(author) => setCover({ author })} /></Field>
        <Field label={L('Supervisor', 'المشرف')}><Line value={cover.supervisor} onChange={(supervisor) => setCover({ supervisor })} /></Field>
        <Field label={L('Institution', 'المؤسسة')}><Line value={cover.institution} onChange={(institution) => setCover({ institution })} /></Field>
        {!isReview(p) && <Field label={L('Telephone for questions', 'هاتف للاستفسار')}><Line value={cover.phone} inputMode="tel" dir="ltr" onChange={(phone) => setCover({ phone })} /></Field>}
      </div>

      {thin.length > 0 && (
        <div className="space-y-2">
          <p className="text-[13px] font-semibold">{L('Short sections', 'أقسام قصيرة')}</p>
          {thin.map((x) => (
            <div key={x.id} className="flex items-center gap-2 rounded-[14px] bg-surface-wash px-3 py-1.5">
              <span className="min-w-0 flex-1 text-[14px]">{x.name} <span className="muted text-[12px]">{L(`${wordCount(p.sections?.[x.id])} of about ${x.words} words`, `${wordCount(p.sections?.[x.id])} من نحو ${x.words} كلمة`)}</span></span>
              <button type="button" className="btn-soft min-h-[40px] shrink-0 px-3 text-[13px]" disabled={!ready || Boolean(busy)} onClick={() => expand(x)}>{busy === `sec-${x.id}` ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Sparkles size={15} aria-hidden="true" />} {L('Write it out', 'اكتبه كاملًا')}</button>
            </div>
          ))}
          {!ready && <p className="muted text-[12px]">{L('Writing out needs the AI, which is off for you now. You can write them yourself in All sections.', 'تحتاج الكتابة الكاملة إلى الذكاء الاصطناعي، وهو متوقف لديك الآن. يمكنك كتابتها في «كل الأقسام».')}</p>}
        </div>
      )}
      {busy.startsWith('sec-') && <Waiting live={live} what={L(`Writing “${t.sections.find((x) => `sec-${x.id}` === busy)?.name || ''}”, then checking each cited paper against its sentence.`, 'أكتب القسم، ثم أتحقق من كل ورقة مذكورة فيه.')} usual={L('This can take a minute or two.', 'قد يستغرق دقيقة أو دقيقتين.')} L={L} />}
      {draft && (
        <div className="space-y-2 rounded-[14px] border border-line bg-surface-wash p-3">
          <p className="text-[13px] font-semibold">{L(`${draft.name}: a draft from your steps and papers. Check it before you use it.`, `${draft.name}: مسودة من خطواتك وأوراقك. راجعها قبل استخدامها.`)}</p>
          {draft.missing?.length > 0 && <Missing items={draft.missing} L={L} />}
          <p className="max-h-72 overflow-y-auto whitespace-pre-line text-[14px] leading-6" dir="auto">{draft.text}</p>
          <ClaimCheck id={`${p.id}:draft`} text={draft.text} sources={sources} kept={p.claims} onKept={keepClaims} onText={(x) => setDraft({ ...draft, text: x })} L={L} />
          <div className="flex gap-2"><button type="button" className="btn-soft min-h-[40px] px-3 text-[13px]" onClick={() => { change((x, mine) => settle({ ...x, sections: { ...x.sections, [draft.id]: draft.text } }, mine)); setDraft(null); }}>{L('Use it', 'استخدمها')}</button><button type="button" className="btn-ghost min-h-[40px] px-3 text-[13px]" onClick={() => setDraft(null)}>{L('Leave it', 'اتركها')}</button></div>
        </div>
      )}
      {own.filter((id) => CITING.includes(id) && claimFlags(p.sections[id], sources, p.claims).length).map((id) => (
        <div key={id} className="space-y-1"><p className="text-[13px] font-semibold">{t.sections.find((x) => x.id === id)?.name}</p>
          <ClaimCheck id={`${p.id}:${id}`} text={p.sections[id]} sources={sources} kept={p.claims} onKept={keepClaims} onText={(x) => put({ sections: { ...p.sections, [id]: x } })} L={L} /></div>
      ))}
      {own.length > 0 && (
        <div className="text-[13px] leading-5">
          <p className="muted">{L('You rewrote these, so they no longer follow the steps:', 'أعدت كتابة هذه الأقسام فلم تعد تتبع الخطوات:')}</p>
          {own.map((id) => <p key={id} className="flex items-center gap-2"><span className="min-w-0 flex-1 font-semibold">{t.sections.find((x) => x.id === id)?.name}</span><button type="button" className="min-h-[40px] font-semibold text-brand-800 underline" onClick={() => { if (window.confirm(L('Replace your text with the one from the steps?', 'هل تستبدل نصك بالنص المأخوذ من الخطوات؟'))) change((x, mine) => followSteps(x, id, mine)); }}>{L('Take it from the steps', 'خذه من الخطوات')}</button></p>)}
        </div>
      )}

      <div>
        <p className="text-[13px] font-semibold">{L('Your documents', 'مستنداتك')}</p>
        <ul className="mt-1 divide-y divide-line overflow-hidden rounded-[14px] border border-line" data-documents="true">
          {docs.map(([id, name, say, Icon, go]) => (
            <li key={id}><button type="button" disabled={Boolean(busy)} onClick={go} className="flex min-h-[54px] w-full items-center gap-3 px-3 py-1.5 text-start hover:bg-surface-wash disabled:opacity-60">
              {busy === id ? <Loader2 size={18} className="shrink-0 animate-spin" aria-hidden="true" /> : <Icon size={18} className="shrink-0 text-brand-800" aria-hidden="true" />}
              <span className="min-w-0 flex-1"><span className="block text-[14px] font-semibold leading-5">{name}</span><span className="muted block text-[12px] leading-4">{say}</span></span>
              <span className="shrink-0 text-[13px] font-semibold text-brand-800">{L('Save', 'احفظ')}</span>
            </button></li>
          ))}
        </ul>
        {note && <p className="mt-1 text-[13px] font-semibold text-emerald-800">{note}</p>}
        <ErrorNote error={error} />
      </div>

      <DocView text={text} label={L('Read the proposal', 'اقرأ المقترح')} />

      <div className="space-y-2 border-t border-line pt-3">
        <p className="text-[13px] font-semibold">{L('What comes next', 'ما التالي')}</p>
        <Link to="/comments" className="btn-primary min-h-[52px] w-full text-[15px]">{L('Send it to my supervisor', 'أرسله إلى مشرفي')} <ArrowRight size={18} className="flip-rtl" aria-hidden="true" /></Link>
        <button type="button" className="btn-soft min-h-[48px] w-full text-[14px]" onClick={() => navigate(isReview(p) ? '/studies?at=gather' : '/questionnaire')}>{isReview(p) ? L('Approved? Gather the studies', 'اعتُمد؟ اجمع الدراسات') : L('Approved? Make the questionnaire from it', 'اعتُمد؟ ابنِ نموذج البيانات منه')}</button>
        <button type="button" className="btn-ghost min-h-[44px] w-full text-[14px]" disabled={!ready} onClick={onPanel}><Gavel size={16} aria-hidden="true" /> {L('Practise with the examiner panel', 'تدرّب مع لجنة المناقشة')}</button>
        {!project && <p className="muted text-[12px]">{L('This proposal is in no project yet. Choose one under All sections to carry it on.', 'هذا المقترح ليس في مشروع بعد. اختر مشروعًا من «كل الأقسام» لتكمله.')}</p>}
      </div>
    </>
  );
}

const BODIES = { idea: Idea, question: Question, known: Known, gap: Gap, aims: Aims, design: Design, sample: Sample, measures: Measures, criteria: Criteria, search: SearchPlan, synth: Synth, plan: Plan, document: Document };
