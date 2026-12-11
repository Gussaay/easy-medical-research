import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, BookMarked, Check, ChevronLeft, ChevronRight, HelpCircle, Loader2, RotateCcw, Send, Settings2, SkipForward, Trash2 } from 'lucide-react';
import { Page, Sheet } from '../components/ui.jsx';
import ProjectData from '../components/ProjectData.jsx';
import { autoVerify } from '../lib/verifyrunner.js';
import { DATA_START } from '../lib/projectdata.js';
import Logo from '../components/Logo.jsx';
import { PATHWAYS, pathwayById, positionIn, routeFor, stageById, stagesOf } from '../lib/pathways.js';
import { StageRange, StageStrip } from '../components/Stages.jsx';
import { EMPTY_GUIDE, deleteProject, setActiveProject, updateProject } from '../lib/projects.js';
import { useStore } from '../lib/store.js';
import { useArabic } from '../lib/lang.js';
import { ask, hasKey } from '../lib/ai.js';
import { suggestedStart } from '../lib/manuscript.js';
import { ManuscriptReview, ManuscriptUpload, StepFromPaper, needsUpload } from '../components/ManuscriptStart.jsx';

const Verify = lazy(() => import('./Verify.jsx'));

/** The stage of a project's current step, for knowing when it moves to a new one. */
function routeStage(project, path) {
  const g = project?.guide || {};
  if (!path || !g.start) return '';
  const route = routeFor(path, g.start);
  return route[positionIn(route, g.log || [])]?.stage || 'end';
}

// One research project. It follows one pathway, and its guide is a
// conversation: it asks where you are, then takes you one step at a time.
// Progress is kept with the project, on the device.
export default function Project() {
  const { id } = useParams();
  const [projects] = useStore('projects', []);
  const [library] = useStore('library', []);
  const project = projects.find((p) => p.id === id);
  const path = pathwayById(project?.pathway);
  const arabic = useArabic();
  const navigate = useNavigate();
  const state = { ...EMPTY_GUIDE, ...(project?.guide || {}) };
  const returning = useRef(Boolean(project?.guide?.start && (project?.guide?.log || []).length)).current;
  const [chat, setChat] = useState([]); // free questions to the assistant, this visit only
  const [question, setQuestion] = useState('');
  const [thinking, setThinking] = useState(false);
  const end = useRef(null);
  const top = useRef(null);
  const [view, setView] = useState(null); // the stage page picked, or null to follow the current step
  const [verifying, setVerifying] = useState(false);
  const [verifyJobs] = useStore('verifyJobs', {});
  const L = (en, ar) => (arabic ? ar : en);

  useEffect(() => { if (project) setActiveProject(project.id); }, [project?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // The reference check starts with the first reading of an uploaded paper and runs in the background.
  useEffect(() => { if (project?.manuscript?.analysis) autoVerify(project); }, [project?.id, project?.manuscript?.at]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (chat.length || state.help.length) end.current?.scrollIntoView?.({ block: 'end', behavior: 'smooth' }); }, [state.help.length, chat.length]);
  // A new stage, picked or reached, opens at its top.
  const stageNow = project?.guide?.start ? (view || 'follow') + routeStage(project, path) : '';
  const firstPage = useRef(true);
  useEffect(() => {
    if (firstPage.current) { firstPage.current = false; return; }
    top.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  }, [stageNow]);
  useEffect(() => { setView(null); }, [project?.guide?.start]);

  if (!project) return <Navigate to="/" replace />;
  if (!path) return <ChoosePathway project={project} L={L} />;

  const save = (next) => updateProject(id, { guide: { ...state, ...next } });
  const papers = library.filter((p) => p.projectId === id).length;
  const route = state.start ? routeFor(path, state.start) : [];
  // The place on the route comes from the log, so routes that gained steps keep everyone's place.
  const index = positionIn(route, state.log);
  const step = route[index];
  const stage = stageById(step?.stage);
  const newStage = step && route[index - 1]?.stage !== step.stage && state.log.length > 0;
  const finished = Boolean(state.start) && !step;
  const start = path.starts.find((s) => s.id === state.start);
  const nextPath = pathwayById(path.next);
  const Icon = path.icon;

  // One page per stage of the route. The page shown follows the current step,
  // unless a stage was picked; finishing a stage moves on to the next page.
  const pages = stagesOf(route);
  const followed = stageById(step?.stage) || pages[pages.length - 1] || null;
  const shown = pages.find((x) => x.id === view) || followed;
  const pageAt = Math.max(0, pages.findIndex((x) => x.id === shown?.id));
  const stageSteps = route.map((s, i) => ({ s, i })).filter(({ s }) => s.stage === shown?.id);
  const onStepPage = Boolean(step) && step.stage === shown?.id;
  const stageAhead = Boolean(step) && shown && pages.findIndex((x) => x.id === step.stage) < pageAt;
  const stageDone = Boolean(shown) && !onStepPage && !stageAhead && stageSteps.every(({ s }) => state.log.some((l) => l.step === s.id));
  const pick = (stageId) => { if (!stageId) return; setView(stageId === followed?.id ? null : stageId); setChat([]); };
  const intro = needsUpload(project) ? (
    <ManuscriptUpload project={project} L={L} onOpen={(to) => open(to)} />
  ) : project.manuscript?.analysis ? (
    <ManuscriptReview key={project.manuscript.at} project={project} L={L} arabic={arabic} onOpen={(to) => open(to)} />
  ) : (
    <Guide>{L(path.hello, path.helloAr)}</Guide>
  );

  // Checking the references can't be skipped: the step counts as done once
  // every reference has been checked (a report with no index record is fine).
  const refJob = (verifyJobs || {})[`project:${id}`] || null;
  const refsChecked = Boolean(refJob && refJob.state === 'done' && refJob.total > 0);
  const mustCheck = Boolean(step?.mustVerify) && !refsChecked;
  const answer = (kind) => {
    if (!step) return;
    if (step.mustVerify && (kind === 'skip' || !refsChecked)) return;
    save({ index: index + 1, log: [...state.log, { step: step.id, kind }] });
    setChat([]);
  };
  const toggleHelp = () => step && save({ help: state.help.includes(step.id) ? state.help : [...state.help, step.id] });
  const restart = () => { save({ ...EMPTY_GUIDE }); setChat([]); };
  const open = (to) => {
    setActiveProject(id);
    // Verify references opens over the project as a pop-up, with the paper's reference list in it.
    if (String(to).startsWith('/verify')) { setVerifying(true); return; }
    navigate(to);
  };
  const moveTo = (next) => {
    const a = project.manuscript?.analysis;
    updateProject(id, { pathway: next, guide: { ...EMPTY_GUIDE, start: a ? suggestedStart(next, a, Boolean(project.dataId)) : null } });
    setChat([]);
  };

  const askGuide = async (e) => {
    e.preventDefault();
    const q = question.trim();
    if (!q || thinking) return;
    setQuestion('');
    setChat((c) => [...c, { who: 'me', text: q }]);
    setThinking(true);
    try {
      const where = step ? `They are on the step "${step.en}": ${step.say}` : 'They have finished the pathway.';
      const reply = await ask(
        `You are a friendly research guide inside a research assistant app for doctors. The user's project is "${project.name}", on the pathway "${path.title}". ${where}\n` +
        `Answer their question in ${arabic ? 'Arabic' : 'English'}, in at most five short sentences, practical and specific. ` +
        `Do not invent references.\n\nQuestion: ${q}`,
      );
      setChat((c) => [...c, { who: 'guide', text: String(reply).trim() }]);
    } catch (err) {
      setChat((c) => [...c, { who: 'guide', text: err.message || L('I could not answer just now.', 'لم أستطع الإجابة الآن.') }]);
    } finally {
      setThinking(false);
    }
  };

  const done = state.log.filter((l) => l.kind === 'done').length;
  const progress = route.length ? Math.round((index / route.length) * 100) : 0;

  return (
    <div className={`mod-${path.tone}`}>
      <Page title={project.name} back="/" action={state.start && (
        <button onClick={restart} className="btn-soft min-h-[40px] px-3 text-sm" aria-label={L('Start again', 'ابدأ من جديد')}>
          <RotateCcw size={16} aria-hidden="true" /> <span className="hidden sm:inline">{L('Start again', 'ابدأ من جديد')}</span>
        </button>
      )}>
        <section className="mod-soft flex items-center gap-4 rounded-[20px] p-4">
          <span className="mod-solid grid h-12 w-12 shrink-0 place-items-center rounded-[14px]">
            <Icon size={24} aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold leading-6">{L(path.title, path.ar)}</span>
            {state.start ? (
              <>
                <span className="block text-[13px] leading-5 opacity-80">
                  {finished
                    ? L(`All ${route.length} steps covered`, `اكتملت الخطوات الـ${route.length}`)
                    : L(`Step ${index + 1} of ${route.length}`, `الخطوة ${index + 1} من ${route.length}`)}
                </span>
                <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-[rgb(var(--mod-solid)/0.18)]" role="progressbar" aria-valuenow={finished ? 100 : progress} aria-valuemin={0} aria-valuemax={100}>
                  <span className="mod-rule block h-full rounded-full transition-all" style={{ width: `${finished ? 100 : progress}%` }} />
                </span>
              </>
            ) : (
              <span className="block text-[13px] leading-5 opacity-80">{L(path.tag, path.tagAr)}</span>
            )}
          </span>
        </section>

        {state.start && route.length > 0 && <StageStrip route={route} at={index} L={L} shown={shown?.id} onPick={pick} />}

        <div ref={top} className="space-y-3 scroll-mt-24" aria-live="polite">
          {!state.start && (
            <>
              {intro}
              {!needsUpload(project) && ['enhance', 'publish'].includes(project.pathway) && project.manuscript?.analysis && <ProjectData project={project} L={L} onOpen={open} />}
              {project.manuscript?.analysis && <Guide>{L(path.hello, path.helloAr)}</Guide>}
              {!needsUpload(project) && (
                <div className="flex flex-wrap justify-end gap-2">
                  {path.starts.filter((s) => !s.hidden && (s.id !== DATA_START[path.id] || project.dataId)).map((s) => (
                    <button key={s.id} onClick={() => save({ start: s.id, index: 0, log: [], help: [] })} className="mod-soft min-h-[44px] rounded-full px-4 text-[15px] font-medium">
                      {L(s.en, s.ar)}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          {start && shown && (
            <>
              <div className="flex items-baseline justify-between gap-2 pt-1">
                <h2 className="text-[19px] font-bold leading-7">{L(`Stage ${shown.n}: ${shown.en}`, `المرحلة ${shown.n}: ${shown.ar}`)}</h2>
                <span className="muted shrink-0 text-[13px]">{L(`Page ${pageAt + 1} of ${pages.length}`, `الصفحة ${pageAt + 1} من ${pages.length}`)}</span>
              </div>

              {pageAt === 0 && (
                <>
                  {intro}
                  {['enhance', 'publish'].includes(project.pathway) && project.manuscript?.analysis && <ProjectData project={project} L={L} onOpen={open} />}
                  {project.manuscript?.analysis ? (
                    <Guide>
                      <p>{L(`From your paper, I picked the route for "${start.en.toLowerCase()}": ${route.length} steps in ${pages.length} ${pages.length === 1 ? 'stage' : 'stages'}.`, `من ورقتك، اخترت مسار "${start.ar}": ${route.length} خطوات في ${pages.length} مراحل.`)}</p>
                      <div className="mt-1 flex flex-wrap gap-x-3">
                        {path.starts.filter((s) => s.id !== start.id && !s.hidden && (s.id !== DATA_START[path.id] || project.dataId)).map((s) => (
                          <button key={s.id} type="button" onClick={() => { save({ start: s.id, index: 0, log: [], help: [] }); setChat([]); }} className="mod-ink text-[13px] font-semibold underline">
                            {L(`Switch to: ${s.en}`, `بدّل إلى: ${s.ar}`)}
                          </button>
                        ))}
                      </div>
                    </Guide>
                  ) : <Me>{L(start.en, start.ar)}</Me>}
                </>
              )}

              <Guide>
                <p className="mod-ink text-[13px] font-semibold leading-5">
                  {stageDone
                    ? L('You finished this stage.', 'أنهيت هذه المرحلة.')
                    : stageAhead
                      ? L(`You reach this stage after stage ${stageById(step.stage)?.n}. Here is what it holds:`, `تصل إلى هذه المرحلة بعد المرحلة ${stageById(step.stage)?.n}. هذا ما فيها:`)
                      : L(`${stageSteps.length} ${stageSteps.length === 1 ? 'step' : 'steps'} in this stage:`, `${stageSteps.length} خطوات في هذه المرحلة:`)}
                </p>
                <ol className="mt-2 space-y-1.5">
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
              </Guide>
            </>
          )}

          {step && onStepPage && (
            <>
              {returning && state.log.length > 0 && chat.length === 0 && (
                <Guide>{L(`Welcome back. Last time you reached "${step.en}". Shall we carry on?`, `مرحبًا بعودتك. وصلت في المرة السابقة إلى "${step.ar}". هل نكمل؟`)}</Guide>
              )}
              {newStage && stage && (
                <Guide>{L(`That finishes a stage. Now stage ${stage.n}: ${stage.en}.`, `انتهت مرحلة. الآن المرحلة ${stage.n}: ${stage.ar}.`)}</Guide>
              )}
              <div className="flex gap-2">
                <Avatar />
                <div className="min-w-0 flex-1 rounded-[20px] rounded-ss-md border border-line bg-card p-4 shadow-card">
                  <p className="mod-ink text-[13px] font-medium leading-5">
                    {L(`Step ${index + 1} of ${route.length}`, `الخطوة ${index + 1} من ${route.length}`)}
                  </p>
                  <p className="text-[17px] font-semibold leading-7">{L(step.en, step.ar)}</p>
                  <p className="mt-1 text-[15px] leading-6">{L(step.say, step.sayAr)}</p>
                  <StepFromPaper project={project} stepId={step.id} L={L} />
                  {step.mustVerify && (
                    <p className={`mt-2 rounded-2xl p-3 text-[14px] leading-6 ${refsChecked ? 'bg-green-50 text-green-900' : 'bg-amber-50 text-amber-950'}`}>
                      {refsChecked
                        ? L(`All ${refJob.total} references are checked. You can go on.`, `فُحصت المراجع الـ${refJob.total} كلها. يمكنك المتابعة.`)
                        : refJob && refJob.total
                          ? L(`This step can't be skipped. ${refJob.done} of ${refJob.total} references are checked so far.`, `لا يمكن تخطي هذه الخطوة. فُحص ${refJob.done} من ${refJob.total} مرجعًا حتى الآن.`)
                          : L("This step can't be skipped. Check the references once, and the step is done. A report or book that is in no index does not stop you.", 'لا يمكن تخطي هذه الخطوة. افحص المراجع مرة واحدة وتكتمل الخطوة. التقرير أو الكتاب غير الموجود في أي فهرس لا يوقفك.')}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {step.tools.map((t) => (
                      <button key={t.to + t.en} onClick={() => open(t.to)} className="mod-solid inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[14px] font-medium">
                        {L(`Open ${t.en}`, `افتح ${t.ar}`)} <ArrowRight size={16} className="flip-rtl" aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {state.help.includes(step.id) && (
                <>
                  <Me>{L('Help me with this step', 'ساعدني في هذه الخطوة')}</Me>
                  <Guide>
                    <ul className="space-y-1.5">
                      {(arabic ? step.tipsAr : step.tips).map((tip) => (
                        <li key={tip} className="flex gap-2 text-[15px] leading-6">
                          <span className="mod-ink" aria-hidden="true">•</span><span>{tip}</span>
                        </li>
                      ))}
                    </ul>
                  </Guide>
                </>
              )}

              {chat.map((m, i) => (m.who === 'me' ? <Me key={i}>{m.text}</Me> : <Guide key={i}><p className="whitespace-pre-line">{m.text}</p></Guide>))}
              {thinking && <Guide><Loader2 size={18} className="animate-spin" aria-label={L('Thinking', 'أفكر')} /></Guide>}
            </>
          )}

          {stageAhead && shown && (
            <div className="flex flex-wrap gap-2">
              {[...new Map(stageSteps.flatMap(({ s }) => s.tools).map((t) => [t.to, t])).values()].map((t) => (
                <button key={t.to + t.en} onClick={() => open(t.to)} className="btn-soft inline-flex min-h-[44px] items-center gap-2 px-4 text-[14px]">
                  {L(`Open ${t.en}`, `افتح ${t.ar}`)} <ArrowRight size={16} className="flip-rtl" aria-hidden="true" />
                </button>
              ))}
            </div>
          )}

          {finished && pageAt === pages.length - 1 && (
            <>
              <Guide>
                {L(
                  `That's the whole route: you finished ${done} of ${route.length} steps. ${nextPath ? 'When you are ready, this project can move on to publication.' : 'Well done.'}`,
                  `هذا هو المسار كاملًا: أنجزت ${done} من ${route.length} خطوات. ${nextPath ? 'عندما تكون جاهزًا، يمكن لهذا المشروع أن ينتقل إلى النشر.' : 'أحسنت.'}`,
                )}
              </Guide>
              <div className="flex flex-wrap justify-end gap-2">
                {nextPath && (
                  <button onClick={() => moveTo(nextPath.id)} className={`mod-${nextPath.tone} mod-solid inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[15px] font-medium`}>
                    {L(`Move on to ${nextPath.title}`, `انتقل إلى ${nextPath.ar}`)} <ArrowRight size={16} className="flip-rtl" aria-hidden="true" />
                  </button>
                )}
                <button onClick={restart} className="btn-soft min-h-[44px] px-4 text-[15px]">
                  <RotateCcw size={16} aria-hidden="true" /> {L('Start again', 'ابدأ من جديد')}
                </button>
              </div>
            </>
          )}
          <div ref={end} />
        </div>

        {step && onStepPage && (
          <div className="space-y-2 rounded-[20px] border border-line bg-card p-3 shadow-card">
            <div className="flex flex-wrap gap-2">
              <button onClick={() => answer('done')} disabled={mustCheck} className="disabled:opacity-40 mod-solid inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-full px-4 text-[15px] font-semibold">
                <Check size={18} aria-hidden="true" /> {index + 1 < route.length ? L('Done, next step', 'تم، الخطوة التالية') : L('Done, finish', 'تم، إنهاء')}
              </button>
              {!state.help.includes(step.id) && (
                <button onClick={toggleHelp} className="btn-soft min-h-[44px] px-4 text-[15px]">
                  <HelpCircle size={18} aria-hidden="true" /> {L('Help', 'مساعدة')}
                </button>
              )}
              {!step.mustVerify && (
                <button onClick={() => answer('skip')} className="btn-soft min-h-[44px] px-4 text-[15px]">
                  <SkipForward size={18} className="flip-rtl" aria-hidden="true" /> {L('Skip', 'تخطَّ')}
                </button>
              )}
            </div>
            {hasKey() && (
              <form onSubmit={askGuide} className="flex gap-2">
                <input
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder={L('Ask the guide about this step', 'اسأل المرشد عن هذه الخطوة')}
                  className="input min-h-[44px] flex-1"
                  dir="auto"
                />
                <button type="submit" disabled={!question.trim() || thinking} className="btn-soft min-h-[44px] px-3" aria-label={L('Send', 'إرسال')}>
                  <Send size={18} className="flip-rtl" aria-hidden="true" />
                </button>
              </form>
            )}
          </div>
        )}

        {start && pages.length > 1 && (
          <nav className="flex gap-2" aria-label={L('Stage pages', 'صفحات المراحل')}>
            <button type="button" disabled={pageAt === 0} onClick={() => pick(pages[pageAt - 1]?.id)}
              className="btn-soft inline-flex min-h-[52px] flex-1 items-center justify-center gap-1.5 px-3 text-[14px] disabled:opacity-40">
              <ChevronLeft size={18} className="flip-rtl shrink-0" aria-hidden="true" />
              <span className="min-w-0 truncate">{pageAt > 0 ? L(`Back: ${pages[pageAt - 1].en}`, `السابق: ${pages[pageAt - 1].ar}`) : L('Back', 'السابق')}</span>
            </button>
            <button type="button" disabled={pageAt === pages.length - 1} onClick={() => pick(pages[pageAt + 1]?.id)}
              className="mod-soft inline-flex min-h-[52px] flex-1 items-center justify-center gap-1.5 rounded-[14px] px-3 text-[14px] font-semibold disabled:opacity-40">
              <span className="min-w-0 truncate">{pageAt < pages.length - 1 ? L(`Next: ${pages[pageAt + 1].en}`, `التالي: ${pages[pageAt + 1].ar}`) : L('Next', 'التالي')}</span>
              <ChevronRight size={18} className="flip-rtl shrink-0" aria-hidden="true" />
            </button>
          </nav>
        )}

        <Sheet open={verifying} onClose={() => setVerifying(false)} title={L('Verify references', 'التحقق من المراجع')}>
          {verifying && (
            <Suspense fallback={<Loader2 size={20} className="animate-spin" aria-label={L('Loading', 'جارٍ التحميل')} />}>
              <Verify embedded scope={`project:${id}`} />
            </Suspense>
          )}
        </Sheet>

        <Link to="/library" onClick={() => setActiveProject(id)} className="flex min-h-[60px] items-center gap-3 rounded-[20px] border border-line bg-card px-4 py-3 shadow-card hover:bg-surface-wash">
          <span className="mod-soft grid h-10 w-10 shrink-0 place-items-center rounded-[12px]"><BookMarked size={20} aria-hidden="true" /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold leading-6">{L('Papers in this project', 'أوراق هذا المشروع')}</span>
            <span className="muted block text-[13px] leading-5">{L(`${papers} saved in your library`, `${papers} محفوظة في مكتبتك`)}</span>
          </span>
          <ChevronRight size={20} className="flip-rtl shrink-0 text-slate-400" aria-hidden="true" />
        </Link>

        <ProjectSettings project={project} L={L} onMove={moveTo} />

        {!state.start && (
          <p className="muted text-center text-[13px] leading-5">
            {L('Your progress stays on this device, so you can leave and come back.', 'يُحفظ تقدمك على هذا الجهاز، فيمكنك المغادرة والعودة.')}
          </p>
        )}
      </Page>
    </div>
  );
}

function Avatar() {
  return (
    <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full border border-line bg-card">
      <Logo size={28} />
    </span>
  );
}

function Guide({ children, muted }) {
  return (
    <div className="flex gap-2">
      <Avatar />
      <div className={`min-w-0 max-w-[85%] rounded-[20px] rounded-ss-md border border-line bg-card px-4 py-3 text-[15px] leading-6 shadow-card ${muted ? 'muted' : ''}`}>
        {children}
      </div>
    </div>
  );
}

function Me({ children }) {
  return (
    <div className="flex justify-end">
      <div className="mod-soft max-w-[80%] rounded-[20px] rounded-se-md px-4 py-2.5 text-[15px] font-medium leading-6">{children}</div>
    </div>
  );
}


// A project that has no pathway yet (for example one made in the Library) picks one here.
function ChoosePathway({ project, L }) {
  return (
    <Page title={project.name} back="/">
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
            <span className="text-[14px]">{L('Delete this project? Its papers stay in your library.', 'حذف هذا المشروع؟ تبقى أوراقه في مكتبتك.')}</span>
            <button className="btn-soft min-h-[44px] px-4 text-red-600" onClick={() => { deleteProject(project.id); navigate('/'); }}>{L('Delete', 'حذف')}</button>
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
