import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowRight, BookMarked, Check, ChevronLeft, ChevronRight, Database, EllipsisVertical, HelpCircle, Loader2, RotateCcw, Settings2, SkipForward } from 'lucide-react';
import { Page, Sheet } from '../components/ui.jsx';
import { startAnalysis, useAnalysis } from '../lib/analysisrunner.js';
import { enhanceProgress, overallProgress, progressRecord, sameProgress, stageProgress } from '../lib/enhance.js';
import { lastPlace, savePlace } from '../lib/lastplace.js';
import ProjectLanding from '../components/ProjectLanding.jsx';
import ProjectFiles from '../components/ProjectFiles.jsx';
import StartChoices from '../components/StartChoices.jsx';
import { ToolRow } from './Tools.jsx';
import { placesForStage } from '../lib/modules.js';
import { DATA_START, attachData, unlinkedDatasets } from '../lib/projectdata.js';
import ProjectData from '../components/ProjectData.jsx';
import StartFiles, { DraftData, ProposalOrDraft, startNeeds } from '../components/StartFiles.jsx';
import { beginningById, beginningOf, pathwayById, positionIn, routeFor, stageById, stageNamed, stagesFor, stagesOf } from '../lib/pathways.js';
import { STUDY_KINDS, studyOf } from '../lib/studies.js';
import { chainState, papersOf, withChain, newProposal } from '../lib/proposalchain.js';
import { reopenStep } from '../lib/worksigns.js';
import { projectToolUrl } from '../lib/projectscope.js';
import { EMPTY_GUIDE, setActiveProject, updateProject } from '../lib/projects.js';
import { getStore, setStore, useStore } from '../lib/store.js';
import { progressNudge, seenStep } from '../lib/nudge.js';
import { cancelReminder, remindLater } from '../lib/reminders.js';
import { useArabic } from '../lib/lang.js';
import { STEP_PANEL, openPanel, toolsOutside, useAnyPanel } from '../lib/panels.js';
import ProjectAssistant from '../components/ProjectAssistant.jsx';
import { DeleteProjectRow } from '../components/DeleteProject.jsx';
import { track, trackStep } from '../lib/analytics.js';
import UsageMeter from '../components/UsageMeter.jsx';
import { suggestedStart } from '../lib/manuscript.js';
import { CHECK_PAGES, ManuscriptReview, ManuscriptUpload, StepFromPaper, needsUpload } from '../components/ManuscriptStart.jsx';
import { shortTitle } from '../lib/shorttitle.js';
import { SignInNudge, SyncNote } from '../components/SyncStatus.jsx';

const Verify = lazy(() => import('./Verify.jsx'));

/** The project's route and current step. */
function whereNow(project, path) {
  const g = project?.guide || {};
  if (!path || !g.start) return { route: [], index: 0, step: null };
  const route = routeFor(path, g.start, studyOf(project));
  const index = positionIn(route, g.log || [], g.ahead);
  return { route, index, step: route[index] || null };
}

/** The stage of a project's current step, for knowing when it moves to a new one. */
function routeStage(project, path) {
  if (!path || !project?.guide?.start) return '';
  return whereNow(project, path).step?.stage || 'end';
}

// One research project: its six stages, and a page for each. The stage page shows the
// step to do now, and every other function of that stage folded under "More tools".
// Progress is kept with the project, on the device.
// The panels that sit on the paper's page, not on the landing page.
const PAPER_PANELS = ['review', 'references', 'sources', 'results', 'methods', 'readiness', 'originality', 'health', 'writing'];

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
  // The landing page lists the six stages; ?stage= opens one of them.
  const [params, setParams] = useSearchParams();
  const view = stageById(params.get('stage'))?.id || null;
  const an = useAnalysis(project);
  useEffect(() => { if (project) savePlace(project.id, view, params.get('page')); }, [project?.id, params]); // eslint-disable-line react-hooks/exhaustive-deps
  const [verifying, setVerifying] = useState(false);
  const [verifyJobs] = useStore('verifyJobs', {});
  const [datasets] = useStore('datasets', []);
  // Data files saved in the app that no project has taken yet, and the notice that offers them.
  const looseData = unlinkedDatasets(datasets);
  // What this study is about, for the tools that only some designs need.
  const aboutStudy = [project?.name, project?.title, ...(getStore('proposals', []) || []).filter((p) => p && p.projectId === project?.id).map((p) => `${p.title || ''} ${p.chain?.f?.question || ''} ${p.chain?.f?.O || ''} ${(p.chain?.f?.vars || []).map((v) => v?.name).join(' ')}`)].filter(Boolean).join(' ');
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
    const n = progressNudge({ ...nowStep, pct: overallProgress(stageProgress(nowStep.route, project.guide?.log || [], { ahead: project.guide?.ahead })) });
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
    const r = routeFor(path, state.start, studyOf(project));
    const items = an.units.flatMap((u) => u.items || []);
    const research = project.manuscript?.analysis ? enhanceProgress(an, items) : null;
    const st = stageProgress(r, state.log, { research, ahead: state.ahead });
    const allDone = r.every((s) => (state.log || []).some((l) => l.step === s.id));
    return { pct: allDone ? 100 : overallProgress(st), done: st.reduce((n, x) => n + x.done, 0), total: r.length };
  })();
  useEffect(() => {
    if (!project || !progressNow) return;
    const all = getStore('projectProgress', {}) || {};
    if (sameProgress(all[project.id], progressNow)) return;
    setStore('projectProgress', { ...all, [project.id]: progressRecord(all[project.id], progressNow) });
  }, [project?.id, progressNow?.pct, progressNow?.done, progressNow?.total]); // eslint-disable-line react-hooks/exhaustive-deps
  // Every hook stays above the early returns: one below them made React stop with error 300
  // the moment the project was deleted (test on a real thesis, 24 Dec 2026).
  const [notes] = useStore('workNotes', {});
  if (!project) return <Navigate to="/assistant" replace />;
  if (!path) return <ChooseBeginning project={project} L={L} />;

  const save = (next) => updateProject(id, { guide: { ...state, ...next } });
  const papers = library.filter((p) => p.projectId === id).length;
  const route = state.start ? routeFor(path, state.start, studyOf(project)) : [];
  // The place on the route comes from the log, so routes that gained steps keep everyone's place.
  const nowAt = positionIn(route, state.log, state.ahead);
  const finished = Boolean(state.start) && !route[nowAt];
  // Any stage you open shows its own next open step: work is not held back by the stage before it.
  const openHere = view ? route.findIndex((s) => s.stage === view && !state.log.some((l) => l.step === s.id)) : -1;
  const index = openHere !== -1 ? openHere : nowAt;
  const step = route[index];
  const saidBy = notes?.[id]?.steps || {};
  const start = path.starts.find((s) => s.id === state.start);
  const nextPath = pathwayById(path.next);

  // One page per stage of the route. The page shown follows the current step,
  // unless a stage was picked; finishing a stage moves on to the next page.
  // Stages are named for this project's work and numbered as they show: a case report has no data stage.
  const study = studyOf(project);
  const seen = stagesFor(route, study);
  const named = (x) => x && (seen.find((y) => y.id === x.id) || stageNamed(x, study));
  const pages = stagesOf(route).map(named);
  const followed = named(stageById(step?.stage)) || pages[pages.length - 1] || null;
  const shown = named(stageById(view)) || followed;
  const pageAt = Math.max(0, pages.findIndex((x) => x.id === shown?.id));
  const stageSteps = route.map((s, i) => ({ s, i })).filter(({ s }) => s.stage === shown?.id);
  const onStepPage = Boolean(step) && step.stage === shown?.id;
  // A stage page counts its own steps, like the list under the card: "step 1 of 2", never "1 of 13".
  const stepAt = stageSteps.findIndex(({ s }) => s.id === step?.id) + 1;
  const stageAhead = Boolean(step) && shown && pages.findIndex((x) => x.id === step.stage) < pageAt;
  const stageDone = Boolean(shown) && !onStepPage && !stageAhead && stageSteps.every(({ s }) => state.log.some((l) => l.step === s.id));
  // A stage that was being worked on opens on the page that was open in it.
  const pick = (stageId) => {
    const was = lastPlace(getStore('lastPlace', {}), project.id);
    if (stageId) setParams(was?.stage === stageId && was.page && stages.find((x) => x.id === stageId)?.state === 'now' ? { stage: stageId, page: was.page } : { stage: stageId });
  };
  const hasPaperNow = Boolean(project.manuscript?.analysis);
  // The improving steps of the Write stage go by how far the analysis and the fixes are.
  const items = an.units.flatMap((u) => u.items || []);
  const researchPct = hasPaperNow ? enhanceProgress(an, items) : null;
  const stages = stageProgress(route, state.log, { research: researchPct, ahead: state.ahead }).filter((x) => seen.some((y) => y.id === x.id)).map((x) => ({ ...x, ...named(x) }));
  const overall = overallProgress(stages);
  const onStage = Boolean(state.start && view && stageById(view));
  const shownStage = stages.find((x) => x.id === shown?.id) || null;
  // The paper is one document, on the Write stage whatever the project started from.
  const enhancing = onStage && hasPaperNow && shown?.id === 'write';
  const leftToImprove = route.filter((s) => s.improve && !state.log.some((l) => l.step === s.id));
  paperNav.current = (id) => {
    if (!hasPaperNow || enhancing || !PAPER_PANELS.includes(id)) return;
    setParams({ stage: 'write' });
    for (const ms of [700, 1600]) setTimeout(() => openPanel(id), ms);
  };
  // With a paper, the improving steps are one piece of work on the document's page, so the assistant names them that way.
  const read = an.coverage ? an.coverage.complete : an.finished;
  const assistantRoute = hasPaperNow
    ? route.map((s) => (s.improve ? { ...s, en: read ? 'Improve your research chapter by chapter' : 'Analysing your research', ar: read ? 'حسّن بحثك فصلًا فصلًا' : 'تحليل بحثك' } : s))
    : route;
  /** The research is improved: its steps are marked done, and the next step shows above it. */
  const researchDone = () => {
    save({ log: [...state.log, ...leftToImprove.map((s) => ({ step: s.id, kind: 'done', at: Date.now() }))] });
    setParams({ stage: 'write' });
  };
  // One check of the document fills the page by itself: the stage around it waits on the page before.
  const pageNow = params.get('page') === 'originality' ? 'finish' : params.get('page'); // originality moved to the last step (25 Dec 2026)
  const onCheck = enhancing && CHECK_PAGES.includes(pageNow);
  // The files the project starts from are asked for first, and nothing else shows until they are in or said to be missing.
  const askFiles = startNeeds(project, datasets);
  const askData = !askFiles && project.asksData && project.manuscript?.analysis && !project.dataId;
  const askKind = !askFiles && !askData && project.asksKind && project.manuscript?.analysis && Boolean(project.dataId);
  const intro = needsUpload(project) ? (
    <ManuscriptUpload project={project} L={L} onOpen={(to) => open(to)} />
  ) : project.manuscript?.analysis ? (
    <>
      <ManuscriptReview key={project.manuscript.at} project={project} L={L} arabic={arabic} onOpen={(to) => open(to)} />
      {/* The data step stays on the page after the paper is read: the upload screen used to
          move on the moment the PDF was accepted, and the data file was never linked
          (developer review, 17 Dec 2026). */}
      {study === 'data' && <ProjectData project={project} L={L} onOpen={(to) => open(to)} compact />}
    </>
  ) : (
    <Guide>{L(path.hello, path.helloAr)}</Guide>
  );

  // The idea, the question and the proposal are one chain of steps, each filled in from the one before it.
  const stepsHere = path.id === 'develop' && study !== 'case' && ['question', 'known', 'proposal'].includes(step?.id);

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
    if (kind === 'done' && study === 'data' && looseData.length && !project.dataId && !project.dataDeclined) { setDataAsk(true); return; }
    save({ index: index + 1, log: [...state.log, { step: step.id, kind, at: Date.now() }] });
    const where = { pathway: path.id, start: state.start, total: route.length };
    trackStep(kind === 'skip' ? 'step_skipped' : 'step_done', { ...where, step: step.id, index });
    const nextStep = route[positionIn(route, [...state.log, { step: step.id, kind }], state.ahead)];
    if (nextStep) { trackStep('step_reached', { ...where, step: nextStep.id, index: route.indexOf(nextStep) }); if (nextStep.stage !== shown?.id) setParams({ stage: nextStep.stage }); }
    else track('route_finished', { pathway: path.id, start: state.start, steps: route.length });
  };
  const choose = (startId) => {
    save({ start: startId, index: 0, log: [], help: [] });
    const first = routeFor(path, startId, studyOf(project));
    track('route_chosen', { pathway: path.id, start: startId, steps: first.length });
    if (first[0]) trackStep('step_reached', { pathway: path.id, start: startId, step: first[0].id, index: 0, total: first.length });
  };
  const restart = () => { save({ ...EMPTY_GUIDE }); setParams({}); track('route_restarted', { pathway: path.id, start: state.start || '' }); };
  const open = (to) => {
    setActiveProject(id);
    // Verify references opens over the project as a pop-up, with the paper's reference list in it.
    if (String(to).startsWith('/verify')) { setVerifying(true); return; }
    const scoped = /^\/(learn|book|education|companion)(\?|$)/.test(to) ? to : projectToolUrl(to, id);
    if (scoped !== to && shown?.id) { const [path, query] = scoped.split('?'); const params = new URLSearchParams(query); params.set('fromStage',shown.id); navigate(path+'?'+params); }
    else navigate(scoped);
  };
  const moveTo = (next, begin = null) => {
    const a = project.manuscript?.analysis;
    updateProject(id, { pathway: next, guide: { ...EMPTY_GUIDE, start: a ? suggestedStart(next, a, Boolean(project.dataId)) : begin } });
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
  const stepTools = onStepPage ? (stepPanel ? toolsOutside(step, stepPanel) : step.tools)
    .filter(t => !(stepsHere && ['/proposal', '/literature', '/library'].includes(t.to)))
    .filter((t,k) => (!k && !stepsHere) || !inMoreTools(shown.id,t.to,study))
    .filter(t => !t.when || t.when.test(aboutStudy)) : [];
  const hiddenTools = [...stepTools.map(t => t.to), ...(stepsHere ? ['/proposal'] : [])];
  const stageList = (
    <details className="group rounded-[14px] bg-surface-wash px-3 py-2">
      <summary className="flex min-h-[36px] cursor-pointer list-none items-center gap-2 text-[13px] font-semibold">
        <ChevronRight size={15} className="shrink-0 transition-transform group-open:rotate-90 rtl:rotate-180 rtl:group-open:rotate-90" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          {L(`Stage ${shown?.n}: ${shown?.en} · ${stageSteps.length} ${stageSteps.length === 1 ? 'step' : 'steps'}`, `المرحلة ${shown?.n}: ${shown?.ar} · ${stageSteps.length} خطوات`)}
        </span>
      </summary>
      <ol className="mt-1 space-y-1.5 pb-1">
        {stageSteps.map(({ s, i }, k) => {
          const log = state.log.find((l) => l.step === s.id);
          return (
            <li key={s.id} className="flex items-center gap-2 text-[14px] leading-5">
              <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold ${log ? 'mod-solid' : 'mod-soft'}`}>
                {log?.kind === 'done' ? <Check size={12} aria-hidden="true" /> : k + 1}
              </span>
              <span className={`min-w-0 flex-1 ${i === index ? 'font-semibold' : 'muted'}`}>{L(s.en, s.ar)}
                {saidBy[s.id] && <span className="muted block text-[12px] font-normal leading-4 [overflow-wrap:anywhere]" dir="auto">{log?.auto ? L(`Marked by your work: ${saidBy[s.id].en}`, `علّمه عملك: ${saidBy[s.id].ar}`) : L(saidBy[s.id].en, saidBy[s.id].ar)}</span>}
              </span>
              {log && !log.auto && <span className="muted shrink-0 text-[12px]">{log.kind === 'done' ? L('Done', 'تم') : L('Skipped', 'تخطيت')}</span>}
              {log?.auto && (
                <button type="button" className="btn-ghost min-h-[36px] shrink-0 px-2 text-[12px]" onClick={() => updateProject(id, { guide: reopenStep(project.guide, s.id) })}
                  aria-label={L(`Not done yet: ${s.en}`, `لم يتم بعد: ${s.ar}`)}>{L('Not done yet', 'لم يتم بعد')}</button>
              )}
              {i === nowAt && <span className="mod-ink shrink-0 text-[12px] font-semibold">{L('Now', 'الآن')}</span>}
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
      <Page title={enhancing ? <span dir="auto" title={project.manuscript.analysis.facts.title || project.name}>{shortTitle(project.manuscript.analysis.facts.title) || project.name}</span> : project.name}
        back={onCheck || (enhancing && pageNow === 'finish') ? `/project/${id}?stage=write` : onStage ? `/project/${id}` : '/assistant'}
        menu={enhancing ? (
          <button type="button" data-open-menu onClick={() => openPanel('paper-menu')} aria-label={L('More for this paper', 'المزيد لهذه الورقة')} className="-me-2 grid h-11 w-9 shrink-0 place-items-center rounded-full text-brand-800 hover:bg-brand-100">
            <EllipsisVertical size={22} aria-hidden="true" />
          </button>
        ) : null}>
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

          {!onStage && askFiles && <StartFiles project={project} L={L} />}
          {!onStage && askData && <DraftData project={project} L={L} />}
          {!onStage && askKind && <ProposalOrDraft project={project} L={L} />}
          {state.start && !onStage && !askFiles && !askData && !askKind && (
            <ProjectLanding project={project} stages={stages} overall={overall} finished={finished} L={L} onPick={pick}
              hasPaper={hasPaper} analysis={an} />
          )}

          {onStage && shown && !enhancing && (
            // The stage's own page: where it stands, and its work.
            <section className="flex items-center gap-3 px-1">
              <span className="mod-solid grid h-9 w-9 shrink-0 place-items-center rounded-full text-[15px] font-bold">{shown.n}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-[17px] font-bold leading-6">{L(shown.en, shown.ar)}</span>
                <span className="muted block text-[13px] leading-5">
                  {shownStage?.pct == null ? L(shown.say, shown.sayAr) : L(`${shownStage.pct}% done`, `أُنجز ${shownStage.pct}%`)}
                </span>
              </span>
            </section>
          )}

          {onStage && shown?.chapter && !enhancing && (
            <Link to={`/book?chapter=${shown.chapter}`} className="ux-carry" data-stage-learning={shown.id}>
              <span className="ux-row-icon"><BookMarked size={20} aria-hidden="true"/></span>
              <span className="min-w-0 flex-1"><span className="ux-row-title">{L('Learn this concept in the guide','تعلّم المفهوم في الدليل')}</span><span className="ux-row-sub">{L(`Easy Paediatric Research Guide · Chapter ${shown.chapter}`, `دليل أبحاث الأطفال · الفصل ${shown.chapter}`)}</span></span>
              <ChevronRight size={18} className="ux-row-chevron flip-rtl" aria-hidden="true"/>
            </Link>
          )}

          {/* The data step, on relevant stage pages of a paper project, until the data is linked or
              said not to belong here: it used to exist only on the upload screen, which the flow
              left the moment the PDF was accepted (developer review, 17 Dec 2026). */}
          {onStage && shown?.id === 'data' && !onCheck && hasPaper && !project.dataId && !project.dataDeclined && study === 'data' && (
            <ProjectData project={project} L={L} onOpen={open} slim />
          )}

          {onStage && !enhancing && shownStage?.state === 'before' && (
            <p className="rounded-[18px] border border-line bg-card px-4 py-3 text-[15px] leading-6">
              {notes?.[id]?.aside?.[shown.id] && <button type="button" onClick={() => open('/data')} className="mb-1 block min-h-[40px] w-full text-start font-semibold underline">{L(notes[id].aside[shown.id].en, notes[id].aside[shown.id].ar)}</button>}
              {L('You did not need this stage for what you started with. Its tools are below if you want them.', 'لم تحتج هذه المرحلة لما بدأت به. أدواتها أدناه إن أردتها.')}
            </p>
          )}

          {onStage && !enhancing && shown?.id === 'publish' && hasPaper && (
            <ManuscriptReview key={project.manuscript.at} project={project} L={L} arabic={arabic} onOpen={(to) => open(to)} page="compact" />
          )}

          {/* On the document's page the card waits until the improving is done, then names what comes next. */}
          {onStage && start && shown && shownStage?.state !== 'before' && !(enhancing && (leftToImprove.length > 0 || !onStepPage || pageNow === 'finish' || onCheck)) && (
            // One card for where you are: the step, what it needs, and how to move on.
            <section className="rounded-[20px] border-2 border-[rgb(var(--mod-solid)/0.35)] bg-card p-4 shadow-card">
              {step && onStepPage ? (
                <>
                  <p className="mod-ink text-[12px] font-semibold uppercase tracking-wide">
                    {index === nowAt ? L(`Now · step ${stepAt} of ${stageSteps.length}`, `الآن · الخطوة ${stepAt} من ${stageSteps.length}`) : L(`Step ${stepAt} of ${stageSteps.length}`, `الخطوة ${stepAt} من ${stageSteps.length}`)}
                  </p>
                  <h2 className="mt-0.5 text-[18px] font-bold leading-7">{L(step.en, step.ar)}</h2>
                  {saidBy[step.id] && <p className="mod-ink mt-0.5 text-[14px] font-semibold leading-6 [overflow-wrap:anywhere]" dir="auto">{L(saidBy[step.id].en, saidBy[step.id].ar)}</p>}
                  <p className="mt-1 text-[15px] leading-6">{L(step.say, step.sayAr)}</p>
                  {stepsHere && <ProposalPath project={project} step={step.id} library={library} L={L} onOpen={open} />}
                  {!stepPanel && <StepFromPaper project={project} stepId={step.id} L={L} />}
                  {step.mustVerify && (
                    <p className={`mt-3 flex items-start gap-2 rounded-[12px] px-3 py-2 text-[13px] leading-5 ${refsChecked ? 'bg-emerald-50 text-emerald-900 dark:bg-emerald-900/30 dark:text-emerald-100' : 'bg-amber-50 text-amber-900 dark:bg-amber-900/30 dark:text-amber-100'}`}>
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
                    <div className="mt-3 rounded-[14px] border-2 border-amber-300 bg-amber-50 p-3 text-[13px] leading-5 text-amber-900" role="note" data-dataset-unlinked="true">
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
                    {stepTools.map((t, k) => (
                      <button key={t.to + t.en} onClick={() => open(t.to)} className={`${k || stepPanel || stepsHere ? 'btn-soft' : 'mod-solid rounded-full'} inline-flex min-h-[44px] items-center gap-2 px-4 text-[14px] font-semibold`}>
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
                        ? L(`You reach this stage after stage ${named(stageById(step.stage))?.n}.`, `تصل إلى هذه المرحلة بعد المرحلة ${named(stageById(step.stage))?.n}.`)
                        : finished ? L('You covered the whole route.', 'أنهيت المسار كله.') : ''}
                  </p>
                  {stageDone && path.id === 'develop' && study !== 'case' && ['question', 'literature', 'proposal'].includes(shown.id)
                    && <ProposalPath project={project} step={shown.id === 'question' ? ['question'] : shown.id === 'literature' ? ['known'] : ['proposal']} library={library} L={L} onOpen={open} />}
                </>
              )}
              <div className="mt-3">{stageList}</div>
            </section>
          )}

          {onStage && enhancing && (
            <ManuscriptReview key={project.manuscript.at} project={project} L={L} arabic={arabic} onOpen={(to) => open(to)}
              page={pageNow === 'finish' || onCheck ? pageNow : 'enhance'}
              onPage={(pg) => setParams(pg === 'finish' || CHECK_PAGES.includes(pg) ? { stage: shown.id, page: pg } : { stage: shown.id })}
              onDone={leftToImprove.length ? researchDone : null}
              menu={(close) => (
                <>
                  <Link className="btn-soft" to="/book?chapter=8">{L('Read the manuscript-writing chapter','اقرأ فصل كتابة المخطوطة')}</Link>
                  <MoreTools stage={shown.id} study={study} L={L} onOpen={open} startOpen={false} />
                  <section>
                    <p className="px-1 pb-1.5 text-[14px] font-semibold">{L('Other stages of this project', 'مراحل المشروع الأخرى')}</p>
                    <div className="flex flex-wrap gap-2">
                      {pages.filter((x) => x.id !== shown.id).map((x) => (
                        <button key={x.id} type="button" onClick={() => { close(); pick(x.id); }} className="btn-soft min-h-[44px] px-4 text-[14px]">{x.n}. {L(x.en, x.ar)}</button>
                      ))}
                    </div>
                  </section>
                </>
              )} />
          )}

          {onStage && shown && !enhancing && (
            <MoreTools key={shown.id} stage={shown.id} study={study} exclude={hiddenTools} L={L} onOpen={open} startOpen={shownStage?.state === 'before' || stageAhead} />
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
              </div>
            </section>
          )}


          {onStage && start && pages.length > 1 && pages.some((x) => x.id === shown?.id) && !enhancing && (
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

        {!onStage && !askFiles && !askData && !askKind && <div className="space-y-2 pt-2">
          <Link to={projectToolUrl("/library", id)} onClick={() => setActiveProject(id)} className="flex min-h-[56px] items-center gap-3 rounded-[16px] border border-line bg-card px-4 py-2.5 hover:bg-surface-wash">
            <BookMarked size={20} className="mod-ink shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-semibold leading-5">{L('Papers in this project', 'أوراق هذا المشروع')}</span>
              <span className="muted block text-[12px] leading-4">{L(`${papers} saved in your library`, `${papers} محفوظة في مكتبتك`)}</span>
            </span>
            <ChevronRight size={18} className="flip-rtl shrink-0 text-slate-400" aria-hidden="true" />
          </Link>
          <ProjectFiles project={project} L={L} />
          <ProjectSettings project={project} L={L} onMove={moveTo} onRestart={state.start ? restart : null} />
          <DeleteProjectRow project={project} L={L} onDeleted={() => navigate('/projects')} />
        </div>}

        <SignInNudge />
        {!enhancing && <SyncNote className="justify-center text-center" />}

        <ProjectAssistant project={project} path={path} start={start} route={assistantRoute} index={nowAt} pct={finished ? 100 : overall} log={state.log} refJob={refJob} L={L} arabic={arabic} onOpen={open} inMenu={enhancing} />
      </Page>
    </div>
  );
}

/** The chain of steps from the idea to the proposal: what this stage holds, what each step handed on, and one button to carry on. */
function ProposalPath({ project, step, library, L, onOpen }) {
  const [proposals] = useStore('proposals', []);
  const saved = (Array.isArray(proposals) ? proposals : []).find((x) => x?.projectId === project.id);
  const p = withChain(saved || newProposal({ id: 'new', projectId: project.id, templateId: studyOf(project) === 'review' ? 'sr' : 'thesis' }), project);
  const chain = chainState(p, papersOf(p, library));
  const mine = chain.steps.filter((x) => [].concat(step).includes(x.stage));
  // One to look at again, then the first open step of this stage; with none left, the first open one anywhere.
  const to = mine.find((x) => x.state === 'check') || mine.find((x) => (x.state === 'now' || x.state === 'later') && x.id !== 'document');
  return (
    <div className="mt-3 space-y-3" data-proposal-path={[].concat(step).join(' ')}>
      <ol className="divide-y divide-line overflow-hidden rounded-[14px] border border-line">
        {mine.map((x) => (
          <li key={x.id}>
            <button type="button" onClick={() => onOpen(`/proposal?step=${x.id}`)} className="flex min-h-[48px] w-full items-center gap-3 px-3 py-2 text-start hover:bg-surface-wash">
              <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-[12px] font-bold ${x.state === 'done' ? 'mod-solid' : x.state === 'check' ? 'bg-amber-100 text-amber-900' : 'mod-soft'}`}>{x.state === 'done' ? <Check size={13} aria-hidden="true" /> : x.state === 'check' ? '!' : chain.steps.indexOf(x) + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold leading-5">{L(x.en, x.ar)}</span>
                {x.out && <span className="muted block text-[12px] leading-4 [overflow-wrap:anywhere]" dir="auto">{x.out}</span>}
              </span>
              <ChevronRight size={16} className="flip-rtl shrink-0 text-slate-400" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ol>
      {to && (
        <button type="button" onClick={() => onOpen(`/proposal?step=${to.id}`)} className="mod-solid inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full px-4 text-[15px] font-semibold">
          {to.state === 'check' ? L(`Look again: ${to.en}`, `راجع: ${to.ar}`) : to.id === 'document' ? L('Open the full proposal', 'افتح المقترح الكامل') : chain.done || chain.steps[0].out ? L(`Carry on: ${to.en}`, `تابع: ${to.ar}`) : L('Start with your idea', 'ابدأ بفكرتك')} <ArrowRight size={17} className="flip-rtl" aria-hidden="true" />
        </button>
      )}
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


// One main button on the step; a second function that is listed under "More tools" is not repeated.
const inMoreTools = (stage, to, study) => placesForStage(stage, study).some((p) => p.tools.some((t) => t.to === to));

/** Every other function of the stage, folded, so the step to do now stays the one main thing on the page. */
function MoreTools({ stage, study, L, onOpen, startOpen, exclude = [] }) {
  const [open, setOpen] = useState(startOpen);
  const places = placesForStage(stage, study).map(p => ({ ...p, tools: p.tools.filter(t => !exclude.includes(t.to)) })).filter(p => p.tools.length);
  if (!places.length) return null;
  return (
    <section className="overflow-hidden rounded-[18px] border border-line bg-card">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-[52px] w-full items-center gap-3 px-4 py-2 text-start hover:bg-surface-wash">
        <span className="min-w-0 flex-1 text-[15px] font-semibold">{L('More tools for this stage', 'أدوات أخرى لهذه المرحلة')}</span>
        <span className="muted text-[13px] tabular">{places.reduce((n, p) => n + p.tools.length, 0)}</span>
        <ChevronRight size={18} className={`shrink-0 text-slate-400 transition-transform ${open ? 'rotate-90' : 'flip-rtl'}`} aria-hidden="true" />
      </button>
      {open && places.map((p) => (
        <div key={p.id} className="border-t border-line">
          {places.length > 1 && <p className="muted px-4 pb-1 pt-3 text-[12px] font-semibold">{L(p.title, p.ar)}</p>}
          <ul className="divide-y divide-line">
            {p.tools.map((t) => <li key={t.to}><ToolRow tool={t} tone={p.tone} sub={L(t.tag, t.tagAr)} L={L} onOpen={onOpen} /></li>)}
          </ul>
        </div>
      ))}
    </section>
  );
}

// A project with no start yet (for example one made in the Library) is asked the same question as a new one.
function ChooseBeginning({ project, L }) {
  return (
    <Page title={project.name} back="/projects">
      <p className="text-[17px] font-semibold leading-7">{L('What do you have for this project?', 'ماذا لديك لهذا المشروع؟')}</p>
      <StartChoices L={L} onPick={(id) => { const b = beginningById(id); updateProject(project.id, { pathway: b.pathway, study: b.study || '', guide: { ...EMPTY_GUIDE, start: b.start } }); }} />
    </Page>
  );
}

function ProjectSettings({ project, L, onMove, onRestart }) {
  const [name, setName] = useState(project.name);
  const began = beginningOf(project.pathway, project.guide?.start)?.id || '';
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
          <p className="text-[13px] font-medium">{L('What you started with (changing it starts the steps again; your work stays)', 'ما بدأت به (تغييره يبدأ الخطوات من جديد، ويبقى عملك)')}</p>
          <StartChoices L={L} value={began} onPick={(id) => { const b = beginningById(id); if (id !== began) { updateProject(project.id, { study: b.study || '' }); onMove(b.pathway, b.start); } }} />
        </div>
        <div className="space-y-2">
          <p className="text-[13px] font-medium">{L('What this project is made of (your work stays)', 'ممَّ يتكون هذا المشروع (يبقى عملك)')}</p>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={L('What this project is made of', 'ممَّ يتكون هذا المشروع')}>
            {STUDY_KINDS.map((k) => (
              <button key={k.id} type="button" role="radio" aria-checked={studyOf(project) === k.id} className={`chip ${studyOf(project) === k.id ? 'chip-on' : ''}`}
                onClick={() => updateProject(project.id, { study: k.id })}>{L(k.en, k.ar)}</button>
            ))}
          </div>
        </div>
        {onRestart && (
          <button type="button" onClick={onRestart} className="btn-soft min-h-[44px] px-4 text-[14px]">
            <RotateCcw size={16} aria-hidden="true" /> {L('Start the steps again (finished work stays marked)', 'ابدأ الخطوات من جديد (يبقى ما أنجزته معلّمًا)')}
          </button>
        )}
      </div>
    </details>
  );
}
