import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowRight, BookMarked, Check, ChevronLeft, ChevronRight, Database, HelpCircle, Loader2, RotateCcw, Settings2, SkipForward, Trash2 } from 'lucide-react';
import { Page, Sheet } from '../components/ui.jsx';
import { startAnalysis, useAnalysis } from '../lib/analysisrunner.js';
import { enhanceProgress, overallProgress, progressRecord, sameProgress, stageProgress } from '../lib/enhance.js';
import ProjectLanding, { stageTools } from '../components/ProjectLanding.jsx';
import { DATA_START, attachData, unlinkedDatasets } from '../lib/projectdata.js';
import ProjectData from '../components/ProjectData.jsx';
import { PATHWAYS, pathwayById, positionIn, routeFor, stageById, stagesOf } from '../lib/pathways.js';
import { StageRange, StageStrip } from '../components/Stages.jsx';
import { EMPTY_GUIDE, deleteProject, setActiveProject, updateProject } from '../lib/projects.js';
import { getStore, setStore, useStore } from '../lib/store.js';
import { progressNudge, seenStep } from '../lib/nudge.js';
import { cancelReminder, remindLater } from '../lib/reminders.js';
import { useArabic } from '../lib/lang.js';
import { STEP_PANEL, openPanel, toolsOutside, useAnyPanel } from '../lib/panels.js';
import ProjectAssistant from '../components/ProjectAssistant.jsx';
import { track, trackStep } from '../lib/analytics.js';
import UsageMeter from '../components/UsageMeter.jsx';
import { suggestedStart } from '../lib/manuscript.js';
import { ManuscriptReview, ManuscriptUpload, StepFromPaper, needsUpload } from '../components/ManuscriptStart.jsx';
import { SignInNudge, SyncNote } from '../components/SyncStatus.jsx';

const Verify = lazy(() => import('./Verify.jsx'));

/** The project's route and current step. */
function whereNow(project, path) {
  const g = project?.guide || {};
  if (!path || !g.start) return { route: [], index: 0, step: null };
  const route = routeFor(path, g.start);
  const index = positionIn(route, g.log || []);
  return { route, index, step: route[index] || null };
}

/** The stage of a project's current step, for knowing when it moves to a new one. */
function routeStage(project, path) {
  if (!path || !project?.guide?.start) return '';
  return whereNow(project, path).step?.stage || 'end';
}

// One research project. It follows one pathway, and its guide is a
// conversation: it asks where you are, then takes you one step at a time.
// Progress is kept with the project, on the device.
// The panels that sit on the paper's page, not on the landing page.
const PAPER_PANELS = ['review', 'references', 'results', 'methods', 'readiness', 'originality', 'health', 'writing'];

export default function Project() {
  const { id } = useParams();
  const [projects] = useStore('projects', []);
  const [library] = useStore('library', []);
  const project = projects.find((p) => p.id === id);
  const path = pathwayById(project?.pathway);
  const arabic = useArabic();
  const navigate = useNavigate();
  const state = { ...EMPTY_GUIDE, ...(project?.guide || {}) };
  const top = useRef(null);
  // The landing page lists the five stages; ?stage= opens one of them.
  const [params, setParams] = useSearchParams();
  const view = params.get('stage') || null;
  const an = useAnalysis(project);
  const [verifying, setVerifying] = useState(false);
  const [verifyJobs] = useStore('verifyJobs', {});
  const [datasets] = useStore('datasets', []);
  // Data files saved in the app that no project has taken yet, and the notice that offers them.
  const looseData = unlinkedDatasets(datasets);
  const [dataAsk, setDataAsk] = useState(false);
  const [dataMsg, setDataMsg] = useState('');
  const L = (en, ar) => (arabic ? ar : en);

  useEffect(() => { if (project) setActiveProject(project.id); }, [project?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // The reference check starts with the first reading of an uploaded paper and runs in the background.
  // A new stage, picked or reached, opens at its top.
  const stageNow = project?.guide?.start ? (view || 'follow') + routeStage(project, path) : '';
  const firstPage = useRef(true);
  useEffect(() => {
    if (firstPage.current) { firstPage.current = false; return; }
    top.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  }, [stageNow]);
  // Opened from the welcome screen or a reminder: open the panel or the assistant asked for.
  useEffect(() => {
    const want = params.get('open') || (params.get('nudge') ? 'assistant' : '');
    if (!want) return undefined;
    const t = setTimeout(() => {
      openPanel(want);
      const keep = {};
      if (params.get('stage')) keep.stage = params.get('stage');
      setParams(keep, { replace: true });
    }, 450);
    return () => clearTimeout(t);
  }, [project?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // A paper's panels live on the stage page where the paper is improved. Asked
  // for one from elsewhere (the assistant on the landing page), go there first
  // (owner's test on 1.0.65: "suggested edits wait in the full review" opened nothing).
  const paperNav = useRef(null);
  useAnyPanel((id) => paperNav.current?.(id));
  // The analysis of the paper runs once, in the background, and carries on here if it was cut off.
  useEffect(() => { if (project?.manuscript?.analysis) startAnalysis(project); }, [project?.id, project?.manuscript?.at]); // eslint-disable-line react-hooks/exhaustive-deps
  // When the current step started, so the assistant can tell when a project stalls,
  // and (on Android, if allowed) a reminder for when it would.
  const nowStep = whereNow(project, path);
  const [prefs] = useStore('settings', {});
  useEffect(() => {
    if (!project) return;
    const all = getStore('stepSeen', {}) || {};
    const next = seenStep(all[project.id], nowStep.step?.id);
    if (next !== all[project.id]) setStore('stepSeen', { ...all, [project.id]: next });
    if (!nowStep.step || !prefs.reminders) { cancelReminder(project.id); return; }
    const n = progressNudge({ ...nowStep, pct: overallProgress(stageProgress(nowStep.route, project.guide?.log || [])) });
    const ar = prefs.lang === 'ar';
    remindLater(project.id, {
      title: ar ? `بحثك ينتظرك: ${project.name}` : `Your research is waiting: ${project.name}`,
      body: ar ? n.ar : n.en,
    });
  }, [project?.id, nowStep.step?.id, prefs.reminders]); // eslint-disable-line react-hooks/exhaustive-deps

  // The project's one progress number, kept for the project list, Home and the assistant,
  // so no screen shows a different share (QA 2026-12-17: list 0 of 13, page 28%, stage 52%).
  const progressNow = (() => {
    if (!project || !path || !state.start) return null;
    const r = routeFor(path, state.start);
    const items = an.units.flatMap((u) => u.items || []);
    const research = project.manuscript?.analysis ? enhanceProgress(an, items) : null;
    const st = stageProgress(r, state.log, { research });
    const allDone = r.every((s) => (state.log || []).some((l) => l.step === s.id));
    return { pct: allDone ? 100 : overallProgress(st), done: st.reduce((n, x) => n + x.done, 0), total: r.length };
  })();
  useEffect(() => {
    if (!project || !progressNow) return;
    const all = getStore('projectProgress', {}) || {};
    if (sameProgress(all[project.id], progressNow)) return;
    setStore('projectProgress', { ...all, [project.id]: progressRecord(all[project.id], progressNow) });
  }, [project?.id, progressNow?.pct, progressNow?.done, progressNow?.total]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!project) return <Navigate to="/" replace />;
  if (!path) return <ChoosePathway project={project} L={L} />;

  const save = (next) => updateProject(id, { guide: { ...state, ...next } });
  const papers = library.filter((p) => p.projectId === id).length;
  const route = state.start ? routeFor(path, state.start) : [];
  // The place on the route comes from the log, so routes that gained steps keep everyone's place.
  const index = positionIn(route, state.log);
  const step = route[index];
  const finished = Boolean(state.start) && !step;
  const start = path.starts.find((s) => s.id === state.start);
  const nextPath = pathwayById(path.next);
  const Icon = path.icon;

  // One page per stage of the route. The page shown follows the current step,
  // unless a stage was picked; finishing a stage moves on to the next page.
  const pages = stagesOf(route);
  const followed = stageById(step?.stage) || pages[pages.length - 1] || null;
  const shown = stageById(view) || followed;
  const pageAt = Math.max(0, pages.findIndex((x) => x.id === shown?.id));
  const stageSteps = route.map((s, i) => ({ s, i })).filter(({ s }) => s.stage === shown?.id);
  const onStepPage = Boolean(step) && step.stage === shown?.id;
  const stageAhead = Boolean(step) && shown && pages.findIndex((x) => x.id === step.stage) < pageAt;
  const stageDone = Boolean(shown) && !onStepPage && !stageAhead && stageSteps.every(({ s }) => state.log.some((l) => l.step === s.id));
  const pick = (stageId) => { if (stageId) setParams({ stage: stageId }); };
  const hasPaperNow = Boolean(project.manuscript?.analysis);
  // The writing-the-research stage, for a paper being enhanced, goes by how far the analysis and the fixes are.
  const items = an.units.flatMap((u) => u.items || []);
  const researchPct = hasPaperNow ? enhanceProgress(an, items) : null;
  const stages = stageProgress(route, state.log, { research: researchPct });
  const overall = overallProgress(stages);
  const onStage = Boolean(state.start && view && stageById(view));
  const shownStage = stages.find((x) => x.id === shown?.id) || null;
  // The paper is improved on the research stage; a paper that starts at publishing is improved on the paper stage.
  const enhancing = onStage && hasPaperNow && (shown?.id === 'research' || (shown?.id === 'paper' && !route.some((s) => s.stage === 'research')));
  paperNav.current = (id) => {
    if (!hasPaperNow || enhancing || !PAPER_PANELS.includes(id)) return;
    setParams({ stage: route.some((s) => s.stage === 'research') ? 'research' : 'paper' });
    for (const ms of [700, 1600]) setTimeout(() => openPanel(id), ms);
  };
  // With a paper, the research stage is one piece of work on the enhance page, so the assistant names it that way.
  const assistantRoute = hasPaperNow
    ? route.map((s) => (s.stage === 'research' ? { ...s, en: (an.coverage ? an.coverage.complete : an.finished) ? 'Improve your research chapter by chapter' : 'Analysing your research', ar: (an.coverage ? an.coverage.complete : an.finished) ? 'حسّن بحثك فصلًا فصلًا' : 'تحليل بحثك' } : s))
    : route;
  /** The research is done: its steps are marked done, and the paper stage opens. */
  const researchDone = () => {
    const ids = route.filter((s) => s.stage === 'research' && !state.log.some((l) => l.step === s.id)).map((s) => s.id);
    save({ log: [...state.log, ...ids.map((sid) => ({ step: sid, kind: 'done', at: Date.now() }))] });
    setParams({ stage: 'paper' });
  };
  const intro = needsUpload(project) ? (
    <ManuscriptUpload project={project} L={L} onOpen={(to) => open(to)} />
  ) : project.manuscript?.analysis ? (
    <>
      <ManuscriptReview key={project.manuscript.at} project={project} L={L} arabic={arabic} onOpen={(to) => open(to)} />
      {/* The data step stays on the page after the paper is read: the upload screen used to
          move on the moment the PDF was accepted, and the data file was never linked
          (developer review, 17 Dec 2026). */}
      <ProjectData project={project} L={L} onOpen={(to) => open(to)} compact />
    </>
  ) : (
    <Guide>{L(path.hello, path.helloAr)}</Guide>
  );

  // Checking the references can't be skipped: the step counts as done once
  // every reference has been checked (a report with no index record is fine).
  const refJob = (verifyJobs || {})[`project:${id}`] || null;
  // The background check and the paper's own checks are one result: either being complete is enough.
  const paperRefs = project.manuscript?.analysis?.references || [];
  const paperChecks = project.manuscript?.checks || [];
  const paperDone = paperRefs.length > 0 && paperRefs.every((_, i) => paperChecks[i]?.state && paperChecks[i].state !== 'could-not-check');
  const refsChecked = paperDone || Boolean(refJob && refJob.state === 'done' && refJob.total > 0);
  const refsTotal = paperDone ? paperRefs.length : refJob?.total || paperRefs.length;
  const mustCheck = Boolean(step?.mustVerify) && !refsChecked;
  const answer = (kind) => {
    if (!step) return;
    if (step.mustVerify && (kind === 'skip' || !refsChecked)) return;
    // A data file that is saved in the app but linked to no project stops the flow here, with
    // the link offered, so the steps are never finished with a dataset uploaded and unlinked
    // (developer review, 17 Dec 2026).
    if (kind === 'done' && looseData.length && !project.dataId && !project.dataDeclined) { setDataAsk(true); return; }
    save({ index: index + 1, log: [...state.log, { step: step.id, kind, at: Date.now() }] });
    const where = { pathway: path.id, start: state.start, total: route.length };
    trackStep(kind === 'skip' ? 'step_skipped' : 'step_done', { ...where, step: step.id, index });
    const nextStep = route[positionIn(route, [...state.log, { step: step.id, kind }])];
    if (nextStep) trackStep('step_reached', { ...where, step: nextStep.id, index: route.indexOf(nextStep) });
    else track('route_finished', { pathway: path.id, start: state.start, steps: route.length });
  };
  const choose = (startId) => {
    save({ start: startId, index: 0, log: [], help: [] });
    const first = routeFor(path, startId);
    track('route_chosen', { pathway: path.id, start: startId, steps: first.length });
    if (first[0]) trackStep('step_reached', { pathway: path.id, start: startId, step: first[0].id, index: 0, total: first.length });
  };
  const restart = () => { save({ ...EMPTY_GUIDE }); setParams({}); track('route_restarted', { pathway: path.id, start: state.start || '' }); };
  const open = (to) => {
    setActiveProject(id);
    // Verify references opens over the project as a pop-up, with the paper's reference list in it.
    if (String(to).startsWith('/verify')) { setVerifying(true); return; }
    navigate(to);
  };
  const moveTo = (next) => {
    const a = project.manuscript?.analysis;
    updateProject(id, { pathway: next, guide: { ...EMPTY_GUIDE, start: a ? suggestedStart(next, a, Boolean(project.dataId)) : null } });
   
  };

  const done = state.log.filter((l) => l.kind === 'done').length;
  const progress = route.length ? Math.round((index / route.length) * 100) : 0;
  const hasPaper = Boolean(project.manuscript?.analysis);
  // The panel that holds this step's tools on the page, when the paper is there.
  const stepPanel = '';
  const PANEL_NAME = {
    references: ['References and citations', 'المراجع والاستشهادات'],
    results: ['Results and analysis', 'النتائج والتحليل'],
    methods: ['Methods and design', 'المنهجية والتصميم'],
    review: ['Language and full review', 'اللغة والمراجعة الكاملة'],
    originality: ['Originality', 'الأصالة'],
    readiness: ['Gaps and reviewer\'s view', 'الثغرات ورأي المراجع'],
  };
  const stageList = (
    <details className="group rounded-[14px] bg-surface-wash px-3 py-2">
      <summary className="flex min-h-[36px] cursor-pointer list-none items-center gap-2 text-[13px] font-semibold">
        <ChevronRight size={15} className="shrink-0 transition-transform group-open:rotate-90 rtl:rotate-180 rtl:group-open:rotate-90" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          {L(`Stage ${shown?.n}: ${shown?.en} · ${stageSteps.length} ${stageSteps.length === 1 ? 'step' : 'steps'}`, `المرحلة ${shown?.n}: ${shown?.ar} · ${stageSteps.length} خطوات`)}
        </span>
      </summary>
      <ol className="mt-1 space-y-1.5 pb-1">
        {stageSteps.map(({ s, i }) => {
          const log = state.log.find((l) => l.step === s.id);
          return (
            <li key={s.id} className="flex items-center gap-2 text-[14px] leading-5">
              <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold ${log ? 'mod-solid' : 'mod-soft'}`}>
                {log?.kind === 'done' ? <Check size={12} aria-hidden="true" /> : i + 1}
              </span>
              <span className={`min-w-0 flex-1 ${i === index ? 'font-semibold' : 'muted'}`}>{L(s.en, s.ar)}</span>
              {log && <span className="muted shrink-0 text-[12px]">{log.kind === 'done' ? L('Done', 'تم') : L('Skipped', 'تخطيت')}</span>}
              {i === index && <span className="mod-ink shrink-0 text-[12px] font-semibold">{L('Now', 'الآن')}</span>}
            </li>
          );
        })}
      </ol>
      {pageAt === 0 && start && (
        <div className="border-t border-line pt-2 text-[12px] leading-5">
          <span className="muted">{L(`Route: ${start.en.toLowerCase()}, ${route.length} steps.`, `المسار: ${start.ar}، ${route.length} خطوات.`)} </span>
          {path.starts.filter((s) => s.id !== start.id && !s.hidden && (s.id !== DATA_START[path.id] || project.dataId)).map((s) => (
            <button key={s.id} type="button" onClick={() => choose(s.id)} className="mod-ink me-2 font-semibold underline">
              {L(`Switch to: ${s.en}`, `بدّل إلى: ${s.ar}`)}
            </button>
          ))}
        </div>
      )}
    </details>
  );

  return (
    <div className={`mod-${path.tone}`}>
      <Page title={project.name} back={onStage ? `/project/${id}` : '/'} action={state.start && !onStage && (
        <button onClick={restart} className="btn-soft min-h-[40px] px-3 text-sm" aria-label={L('Start again', 'ابدأ من جديد')}>
          <RotateCcw size={16} aria-hidden="true" /> <span className="hidden sm:inline">{L('Start again', 'ابدأ من جديد')}</span>
        </button>
      )}>
        <div ref={top} className="space-y-3 scroll-mt-24" aria-live="polite">
          {!state.start && (
            <>
              {intro}
              {hasPaper && <Guide>{L(path.hello, path.helloAr)}</Guide>}
              {!needsUpload(project) && (
                <div className="flex flex-wrap gap-2">
                  {path.starts.filter((s) => !s.hidden && (s.id !== DATA_START[path.id] || project.dataId)).map((s) => (
                    <button key={s.id} onClick={() => choose(s.id)} className="mod-soft min-h-[44px] rounded-full px-4 text-[15px] font-medium">
                      {L(s.en, s.ar)}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          {state.start && !onStage && (
            <ProjectLanding project={project} path={path} stages={stages} overall={overall} finished={finished} L={L} onPick={pick}
              hasPaper={hasPaper} analysis={an} />
          )}

          {onStage && shown && (
            // The stage's own page: where it stands, and its work.
            <section className="flex items-center gap-3 px-1">
              <span className="mod-solid grid h-9 w-9 shrink-0 place-items-center rounded-full text-[15px] font-bold">{shown.n}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-[17px] font-bold leading-6">{L(shown.en, shown.ar)}</span>
                <span className="muted block text-[13px] leading-5">
                  {shownStage?.pct == null ? L('Your route starts after this step', 'يبدأ مسارك بعد هذه الخطوة') : L(`${shownStage.pct}% done`, `أُنجز ${shownStage.pct}%`)}
                </span>
              </span>
            </section>
          )}

          {/* The data step, on every stage page of a paper project, until the data is linked or
              said not to belong here: it used to exist only on the upload screen, which the flow
              left the moment the PDF was accepted (developer review, 17 Dec 2026). */}
          {onStage && hasPaper && !project.dataId && (
            <ProjectData project={project} L={L} onOpen={open} slim />
          )}

          {onStage && enhancing && (
            <ManuscriptReview key={project.manuscript.at} project={project} L={L} arabic={arabic} onOpen={(to) => open(to)}
              page={params.get('page') === 'finish' ? 'finish' : 'enhance'}
              onPage={(pg) => setParams(pg === 'finish' ? { stage: shown.id, page: 'finish' } : { stage: shown.id })}
              onDone={shown.id === 'research' && path.id !== 'publish' ? researchDone : null} />
          )}

          {onStage && !enhancing && shownStage?.state === 'before' && (
            <section className="rounded-[20px] border border-line bg-card p-4 shadow-card">
              <p className="text-[15px] leading-6">{L('You started your project after this step, so it is not on your route. Its tools are here if you need them.', 'بدأت مشروعك بعد هذه الخطوة، فهي ليست على مسارك. أدواتها هنا إن احتجتها.')}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {stageTools(shown.id).map((t) => (
                  <button key={t.to + t.en} onClick={() => open(t.to)} className="btn-soft inline-flex min-h-[40px] items-center gap-2 px-3 text-[13px]">
                    {L(t.en, t.ar)} <ArrowRight size={14} className="flip-rtl" aria-hidden="true" />
                  </button>
                ))}
              </div>
            </section>
          )}

          {onStage && !enhancing && hasPaper && (
            <ManuscriptReview key={project.manuscript.at} project={project} L={L} arabic={arabic} onOpen={(to) => open(to)} page="compact" />
          )}

          {onStage && !enhancing && start && shown && shownStage?.state !== 'before' && (
            // One card for where you are: the step, what it needs, and how to move on.
            <section className="rounded-[20px] border-2 border-[rgb(var(--mod-solid)/0.35)] bg-card p-4 shadow-card">
              {step && onStepPage ? (
                <>
                  <p className="mod-ink text-[12px] font-semibold uppercase tracking-wide">
                    {L(`Now · step ${index + 1} of ${route.length}`, `الآن · الخطوة ${index + 1} من ${route.length}`)}
                  </p>
                  <h2 className="mt-0.5 text-[18px] font-bold leading-7">{L(step.en, step.ar)}</h2>
                  <p className="mt-1 text-[15px] leading-6">{L(step.say, step.sayAr)}</p>
                  {!stepPanel && <StepFromPaper project={project} stepId={step.id} L={L} />}
                  {step.mustVerify && (
                    <p className={`mt-3 flex items-start gap-2 rounded-[12px] px-3 py-2 text-[13px] leading-5 ${refsChecked ? 'bg-emerald-50 text-emerald-900 dark:bg-emerald-900/30 dark:text-emerald-100' : 'bg-amber-50 text-amber-950 dark:bg-amber-900/30 dark:text-amber-100'}`}>
                      {refsChecked ? <Check size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> : <Loader2 size={16} className={`mt-0.5 shrink-0 ${refJob && refJob.state !== 'done' && refJob.state !== 'limit' ? 'animate-spin' : 'hidden'}`} aria-hidden="true" />}
                      <span>
                        {refsChecked
                          ? L(`All ${refsTotal} references are checked. Fix any that need a look, then go on.`, `فُحصت المراجع الـ${refsTotal} كلها. أصلح ما يحتاج مراجعة ثم تابع.`)
                          : refJob && refJob.total
                            ? L(`Checking your references: ${refJob.done} of ${refJob.total}. This step opens once all are checked.`, `أفحص مراجعك: ${refJob.done} من ${refJob.total}. تكتمل هذه الخطوة بعد فحصها كلها.`)
                            : L('This step is done once every reference is checked. A report or book in no index does not stop you.', 'تكتمل هذه الخطوة بعد فحص كل مرجع. التقرير أو الكتاب غير الموجود في أي فهرس لا يوقفك.')}
                      </span>
                    </p>
                  )}
                  {step.mustVerify && !refsChecked && <UsageMeter id="refChecks" className="mt-2" />}
                  {dataMsg && <p className="mt-2 text-[13px] font-semibold text-emerald-700">{dataMsg}</p>}
                  {dataAsk && looseData.length > 0 && (
                    <div className="mt-3 rounded-[14px] border-2 border-amber-300 bg-amber-50 p-3 text-[13px] leading-5 text-amber-950" role="note" data-dataset-unlinked="true">
                      <p className="font-semibold">
                        {looseData.length === 1
                          ? L(`You have a data file saved here but not linked to this project: “${looseData[0].name}” (${looseData[0].records?.length || 0} records). Link it before you move on?`, `لديك ملف بيانات محفوظ هنا وغير مرتبط بهذا المشروع: «${looseData[0].name}» (${looseData[0].records?.length || 0} سجلًا). أربطه قبل أن تتابع؟`)
                          : L(`You have ${looseData.length} data files saved here but linked to no project. Link one before you move on?`, `لديك ${looseData.length} ملفات بيانات محفوظة هنا وغير مرتبطة بأي مشروع. اربط واحدًا قبل أن تتابع؟`)}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {looseData.slice(0, 3).map((ds) => (
                          <button key={ds.id} type="button" onClick={() => { attachData(project, ds); setDataAsk(false); setDataMsg(L(`“${ds.name}” is linked to this project. Press Done again to carry on.`, `تم ربط «${ds.name}» بهذا المشروع. اضغط «تم» مجددًا للمتابعة.`)); }}
                            className="btn-soft inline-flex min-h-[38px] items-center gap-1.5 px-3 text-[13px] font-semibold">
                            <Database size={14} aria-hidden="true" /> {L(`Link “${ds.name}”`, `اربط «${ds.name}»`)}
                          </button>
                        ))}
                        <button type="button" onClick={() => { updateProject(id, { dataDeclined: true }); setDataAsk(false); }}
                          className="btn-ghost inline-flex min-h-[38px] items-center px-3 text-[13px]">
                          {L('It is not for this paper', 'ليست لهذه الورقة')}
                        </button>
                      </div>
                    </div>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {stepPanel && (
                      <button type="button" onClick={() => openPanel(stepPanel)} className="mod-solid inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[14px] font-semibold">
                        {L(`Open ${PANEL_NAME[stepPanel]?.[0] || 'the tools'}`, `افتح ${PANEL_NAME[stepPanel]?.[1] || 'الأدوات'}`)} <ArrowDown size={16} aria-hidden="true" />
                      </button>
                    )}
                    {(stepPanel ? toolsOutside(step, stepPanel) : step.tools).map((t, k) => (
                      <button key={t.to + t.en} onClick={() => open(t.to)} className={`${k || stepPanel ? 'btn-soft' : 'mod-solid rounded-full'} inline-flex min-h-[44px] items-center gap-2 px-4 text-[14px] font-semibold`}>
                        {L(`Open ${t.en}`, `افتح ${t.ar}`)} <ArrowRight size={16} className="flip-rtl" aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                    <button onClick={() => answer('done')} disabled={mustCheck} className="mod-soft inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-full px-4 text-[14px] font-semibold disabled:opacity-40">
                      <Check size={18} aria-hidden="true" /> {index + 1 < route.length ? L('Done, next step', 'تم، الخطوة التالية') : L('Done, finish', 'تم، إنهاء')}
                    </button>
                    {!step.mustVerify && (
                      <button onClick={() => answer('skip')} className="btn-ghost min-h-[44px] px-3 text-[14px]">
                        <SkipForward size={16} className="flip-rtl" aria-hidden="true" /> {L('Skip', 'تخطَّ')}
                      </button>
                    )}
                    <button onClick={() => openPanel('assistant')} className="btn-ghost min-h-[44px] px-3 text-[14px]">
                      <HelpCircle size={16} aria-hidden="true" /> {L('Help', 'مساعدة')}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-[15px] font-semibold leading-6">
                    {stageDone
                      ? L('You finished this stage.', 'أنهيت هذه المرحلة.')
                      : stageAhead
                        ? L(`You reach this stage after stage ${stageById(step.stage)?.n}.`, `تصل إلى هذه المرحلة بعد المرحلة ${stageById(step.stage)?.n}.`)
                        : finished ? L('You covered the whole route.', 'أنهيت المسار كله.') : ''}
                  </p>
                  {stageAhead && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {[...new Map(stageSteps.flatMap(({ s }) => s.tools).map((t) => [t.to, t])).values()].map((t) => (
                        <button key={t.to + t.en} onClick={() => open(t.to)} className="btn-soft inline-flex min-h-[40px] items-center gap-2 px-3 text-[13px]">
                          {L(t.en, t.ar)} <ArrowRight size={14} className="flip-rtl" aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
              <div className="mt-3">{stageList}</div>
            </section>
          )}

          {onStage && finished && pageAt === pages.length - 1 && (
            <section className="rounded-[20px] border border-line bg-card p-4 shadow-card">
              <p className="text-[15px] leading-6">
                {L(
                  `That's the whole route: you finished ${done} of ${route.length} steps. ${nextPath ? 'When you are ready, this project can move on to publication.' : 'Well done.'}`,
                  `هذا هو المسار كاملًا: أنجزت ${done} من ${route.length} خطوات. ${nextPath ? 'عندما تكون جاهزًا، يمكن لهذا المشروع أن ينتقل إلى النشر.' : 'أحسنت.'}`,
                )}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {nextPath && (
                  <button onClick={() => moveTo(nextPath.id)} className={`mod-${nextPath.tone} mod-solid inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[15px] font-medium`}>
                    {L(`Move on to ${nextPath.title}`, `انتقل إلى ${nextPath.ar}`)} <ArrowRight size={16} className="flip-rtl" aria-hidden="true" />
                  </button>
                )}
                <button onClick={restart} className="btn-soft min-h-[44px] px-4 text-[15px]">
                  <RotateCcw size={16} aria-hidden="true" /> {L('Start again', 'ابدأ من جديد')}
                </button>
              </div>
            </section>
          )}


          {onStage && start && pages.length > 1 && pages.some((x) => x.id === shown?.id) && !(enhancing && params.get('page') === 'finish') && (
            <nav className="flex gap-2 pt-1" aria-label={L('Stage pages', 'صفحات المراحل')}>
              <button type="button" disabled={pageAt === 0} onClick={() => pick(pages[pageAt - 1]?.id)}
                className="btn-soft inline-flex min-h-[48px] flex-1 items-center justify-center gap-1.5 px-3 text-[14px] disabled:opacity-40">
                <ChevronLeft size={18} className="flip-rtl shrink-0" aria-hidden="true" />
                <span className="min-w-0 truncate">{pageAt > 0 ? L(`Stage ${pages[pageAt - 1].n}`, `المرحلة ${pages[pageAt - 1].n}`) : L('Back', 'السابق')}</span>
              </button>
              <button type="button" disabled={pageAt === pages.length - 1} onClick={() => pick(pages[pageAt + 1]?.id)}
                className="mod-soft inline-flex min-h-[48px] flex-1 items-center justify-center gap-1.5 rounded-[14px] px-3 text-[14px] font-semibold disabled:opacity-40">
                <span className="min-w-0 truncate">{pageAt < pages.length - 1 ? L(`Stage ${pages[pageAt + 1].n}: ${pages[pageAt + 1].en}`, `المرحلة ${pages[pageAt + 1].n}: ${pages[pageAt + 1].ar}`) : L('Next', 'التالي')}</span>
                <ChevronRight size={18} className="flip-rtl shrink-0" aria-hidden="true" />
              </button>
            </nav>
          )}
        </div>

        <Sheet open={verifying} onClose={() => setVerifying(false)} title={L('Verify references', 'التحقق من المراجع')}>
          {verifying && (
            <Suspense fallback={<Loader2 size={20} className="animate-spin" aria-label={L('Loading', 'جارٍ التحميل')} />}>
              <Verify embedded scope={`project:${id}`} />
            </Suspense>
          )}
        </Sheet>

        {!onStage && <div className="space-y-2 pt-2">
          <Link to="/library" onClick={() => setActiveProject(id)} className="flex min-h-[56px] items-center gap-3 rounded-[16px] border border-line bg-card px-4 py-2.5 hover:bg-surface-wash">
            <BookMarked size={20} className="mod-ink shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-semibold leading-5">{L('Papers in this project', 'أوراق هذا المشروع')}</span>
              <span className="muted block text-[12px] leading-4">{L(`${papers} saved in your library`, `${papers} محفوظة في مكتبتك`)}</span>
            </span>
            <ChevronRight size={18} className="flip-rtl shrink-0 text-slate-400" aria-hidden="true" />
          </Link>
          <ProjectSettings project={project} L={L} onMove={moveTo} />
        </div>}

        <SignInNudge />
        <SyncNote className="justify-center text-center" />

        <ProjectAssistant project={project} path={path} start={start} route={assistantRoute} index={index} pct={finished ? 100 : overall} log={state.log} refJob={refJob} L={L} arabic={arabic} onOpen={open} />
      </Page>
    </div>
  );
}

// The guide's words, as a plain card across the page: no chat bubbles or
// avatars, which crowd a phone screen.
function Guide({ children, muted }) {
  return (
    <div className={`min-w-0 rounded-[16px] border border-line bg-card px-4 py-3 text-[15px] leading-6 ${muted ? 'muted' : ''}`}>
      {children}
    </div>
  );
}


// A project that has no pathway yet (for example one made in the Library) picks one here.
function ChoosePathway({ project, L }) {
  return (
    <Page title={project.name} back="/projects">
      <p className="text-[17px] font-semibold leading-7">{L('Which pathway is this project on?', 'على أي مسار هذا المشروع؟')}</p>
      <PathwayChoice L={L} onPick={(id) => updateProject(project.id, { pathway: id, guide: { ...EMPTY_GUIDE } })} />
    </Page>
  );
}

export function PathwayChoice({ L, value, onPick }) {
  return (
    <div className="space-y-3" role="radiogroup">
      {PATHWAYS.map((p) => {
        const Icon = p.icon;
        return (
          <button key={p.id} type="button" role="radio" aria-checked={value === p.id} onClick={() => onPick(p.id)}
            className={`mod-${p.tone} mod-tile !min-h-0 w-full !flex-row items-center !gap-4 ${value === p.id ? '!border-[rgb(var(--mod-solid))] ring-2 ring-[rgb(var(--mod-solid)/0.35)]' : ''}`}>
            <span className="mod-solid grid h-12 w-12 shrink-0 place-items-center rounded-[14px]"><Icon size={24} aria-hidden="true" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[16px] font-semibold leading-6">{L(p.title, p.ar)}</span>
              <span className="muted block text-[13px] leading-5">{L(p.tag, p.tagAr)}</span>
              <StageRange pathway={p} L={L} />
            </span>
            {value === p.id && <Check size={20} className="mod-ink shrink-0" aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
}

function ProjectSettings({ project, L, onMove }) {
  const navigate = useNavigate();
  const [name, setName] = useState(project.name);
  const [sure, setSure] = useState(false);
  const [library] = useStore('library', []);
  const own = library.filter((x) => x.projectId === project.id).length;
  const remove = (withPapers) => { deleteProject(project.id, { withPapers }); navigate('/projects'); };
  return (
    <details className="rounded-[20px] border border-line bg-card px-4 py-3 shadow-card">
      <summary className="flex min-h-[40px] cursor-pointer list-none items-center gap-2 text-[15px] font-semibold">
        <Settings2 size={18} aria-hidden="true" /> {L('Project settings', 'إعدادات المشروع')}
      </summary>
      <div className="space-y-4 pt-3">
        <label className="block space-y-1">
          <span className="text-[13px] font-medium">{L('Name', 'الاسم')}</span>
          <span className="flex gap-2">
            <input className="input flex-1" value={name} dir="auto" onChange={(e) => setName(e.target.value)} />
            <button className="btn-soft min-h-[48px] px-4" disabled={!name.trim() || name.trim() === project.name}
              onClick={() => updateProject(project.id, { name: name.trim() })}>{L('Save', 'حفظ')}</button>
          </span>
        </label>
        <div className="space-y-2">
          <p className="text-[13px] font-medium">{L('Pathway (changing it starts the guide again)', 'المسار (تغييره يبدأ المرشد من جديد)')}</p>
          <PathwayChoice L={L} value={project.pathway} onPick={(id) => id !== project.pathway && onMove(id)} />
        </div>
        {sure ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[14px]">{own
              ? L(`Delete this project? It has ${own} papers in your library.`, `حذف هذا المشروع؟ له ${own} ورقة في مكتبتك.`)
              : L('Delete this project?', 'حذف هذا المشروع؟')}</span>
            {project.manuscript && (
              <span className="muted w-full text-[13px]">{L('Its paper and every change made to it go too, from this device and your account.', 'وتُحذف معه ورقته وكل تعديل عليها، من هذا الجهاز ومن حسابك.')}</span>
            )}
            <span className="muted w-full text-[13px]">{L('Its readings and reference checks go too, from this device and your account. A paper uploaded again is read fresh.', 'وتُحذف معه قراءاته وفحوص مراجعه، من هذا الجهاز ومن حسابك. والورقة التي تُرفع من جديد تُقرأ قراءة جديدة.')}</span>
            <button className="btn-soft min-h-[44px] px-4 text-red-600" onClick={() => remove(true)}>
              {own ? L(`Delete it and its ${own} papers`, `احذفه مع أوراقه الـ${own}`) : L('Delete', 'حذف')}
            </button>
            {own > 0 && (
              <button className="btn-ghost min-h-[44px] px-4" onClick={() => remove(false)}>{L('Delete it, keep the papers', 'احذفه وأبقِ الأوراق')}</button>
            )}
            <button className="btn-ghost min-h-[44px] px-4" onClick={() => setSure(false)}>{L('Keep it', 'أبقِه')}</button>
          </div>
        ) : (
          <button className="btn-ghost min-h-[44px] px-0 text-red-600" onClick={() => setSure(true)}>
            <Trash2 size={16} aria-hidden="true" /> {L('Delete project', 'حذف المشروع')}
          </button>
        )}
      </div>
    </details>
  );
}
