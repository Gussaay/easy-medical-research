import { Link, Navigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { ArrowRight, BellRing, ChevronRight, Clock, Loader2, Mic, Plus, Settings } from 'lucide-react';
import Logo from '../components/Logo.jsx';
import { useNavigate } from 'react-router-dom';
import { getStore, setStore, useStore } from '../lib/store.js';
import { searchPubMed, searchSemanticScholar } from '../lib/sources.js';
import { PaperCard } from '../components/ui.jsx';
import { PATHWAYS, pathwayById, positionIn, routeFor, stageById } from '../lib/pathways.js';
import { StageRange } from '../components/Stages.jsx';
import { migratePathwayProgress } from '../lib/projects.js';
import { STALL_DAYS, daysOn, isStalled, progressNudge } from '../lib/nudge.js';
import { overallProgress, stageProgress } from '../lib/enhance.js';
import { SignInNudge, SyncPill } from '../components/SyncStatus.jsx';
import { MODULES } from '../lib/modules.js';
import { uniqueWorks } from '../lib/recordQuality.js';
import StudyBlock from '../components/StudyBlock.jsx';

// Short pathway names for the chip on each project row.
const SHORT = { develop: ['New study', 'دراسة جديدة'], enhance: ['Improve', 'تحسين'], publish: ['Publish', 'نشر'] };

export default function Home() {
  const sharedText = new URLSearchParams(window.location.search).get('text')
    || new URLSearchParams(window.location.search).get('url') || '';
  const navigate = useNavigate();
  const [settings] = useStore('settings', {});
  const [listening, setListening] = useState(false);
  const [library] = useStore('library', []);
  const [watches, setWatches] = useStore('watches', []);
  const [projects] = useStore('projects', []);
  const [account] = useStore('account', null);
  const [stepSeen] = useStore('stepSeen', {});
  const [snooze, setSnooze] = useStore('stallSnooze', {});
  const [fresh, setFresh] = useState([]);
  const [checking, setChecking] = useState(false);

  const checkWatches = async () => {
    const current = getStore('watches', []);
    if (!current.length) return;
    setChecking(true);
    const found = [];
    const updated = [];
    for (const watch of current) {
      try {
        const papers = watch.source === 'scholar'
          ? await searchSemanticScholar(watch.query, 10)
          : await searchPubMed(watch.query, 10);
        const seen = new Set(watch.seenIds || []);
        const news = papers.filter((p) => !seen.has(p.id));
        news.forEach((p) => found.push({ paper: p, query: watch.query }));
        updated.push({ ...watch, lastChecked: Date.now(), seenIds: [...seen, ...papers.map((p) => p.id)].slice(-200) });
      } catch {
        updated.push(watch);
      }
    }
    setStore('watches', updated);
    setFresh(found);
    setChecking(false);
  };

  const arabic = settings.lang === 'ar';
  const L = (en, ar) => (arabic ? ar : en);

  const voiceAsk = () => {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) { sessionStorage.setItem('era:voice-failed', '1'); navigate('/ask?mode=clinical'); return; }
    const recognition = new Recognition();
    recognition.lang = arabic ? 'ar-EG' : 'en-GB';
    setListening(true);
    // Any failure (microphone refused, no speech service in the Android app,
    // nothing heard) opens the question page with a typing box and a short
    // note, so the card never does nothing (QA 2026-12-15).
    let heard = false;
    let left = false;
    const typeInstead = () => {
      setListening(false);
      if (heard || left) return;
      left = true;
      sessionStorage.setItem('era:voice-failed', '1');
      navigate('/ask?mode=clinical');
    };
    recognition.onresult = (event) => {
      heard = true;
      sessionStorage.setItem('era:clinical-question', event.results[0][0].transcript);
      setListening(false);
      navigate('/ask?mode=clinical');
    };
    recognition.onerror = typeInstead;
    recognition.onend = () => { if (!heard) typeInstead(); };
    try { recognition.start(); } catch { typeInstead(); }
  };

  useEffect(() => {
    try { sessionStorage.removeItem('era:from'); } catch { /* storage blocked */ }
    migratePathwayProgress();
    const current = getStore('watches', []);
    const stale = current.some((w) => Date.now() - (w.lastChecked || 0) > 20 * 3600 * 1000);
    if (stale) checkWatches();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sorted = [...projects].sort((a, b) => (b.updated || 0) - (a.updated || 0));
  // Where each project stands, and which one has waited longest on one step.
  const now = Date.now();
  const where = (x) => {
    const p = pathwayById(x.pathway);
    const route = p && x.guide?.start ? routeFor(p, x.guide.start) : [];
    const at = positionIn(route, x.guide?.log);
    return { p, route, at, step: route[at] };
  };
  const stalled = sorted
    .map((x) => ({ x, ...where(x) }))
    .filter(({ x, step }) => step && isStalled((stepSeen || {})[x.id], step.id, now, (snooze || {})[x.id]))
    .sort((a, b) => daysOn((stepSeen || {})[b.x.id], b.step.id, now) - daysOn((stepSeen || {})[a.x.id], a.step.id, now))[0];

  // A newcomer starts with the one-minute welcome: upload, score, next step.
  // Someone signed in to an account is not new: their projects may still be on the way from the cloud.
  if (!settings.onboarded && !projects.length && !sharedText && !account) return <Navigate to="/welcome" replace />;

  return (
    <div className="min-h-screen pb-28">
      <header className="hero pt-safe">
        <div className="mx-auto max-w-2xl space-y-4 px-4 pb-5 pt-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <Logo size={44} variant="light" title={L('Easy Research Assistant', 'مساعد البحث السهل')} />
              <div className="min-w-0">
                <h1 className="truncate text-[19px] font-semibold leading-7">{L('Easy Research Assistant', 'مساعد البحث السهل')}</h1>
              </div>
            </div>
            <SyncPill compact className="ms-auto" />
            <Link to="/settings" aria-label={L('Settings', 'الإعدادات')} className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-white/10 ring-1 ring-white/20 transition-colors duration-quick hover:bg-white/20">
              <Settings size={20} />
            </Link>
          </div>
          <button type="button" className="er-voice" aria-pressed={listening} onClick={voiceAsk}>
            <span className="er-voice-mic"><Mic aria-hidden="true" /></span>
            <span className="min-w-0 flex-1">
              {listening ? L('Listening…', 'أسمعك… تكلم') : L('Ask a clinical question', 'اسأل سؤالك السريري')}
              <span className="er-voice-hint">
                {listening ? L('Speak now', 'تكلم الآن') : L('Speak it and get answers with their sources', 'تكلم واحصل على إجابات بمصادرها')}
              </span>
            </span>
            {listening && <span className="er-wave" aria-hidden="true"><i /><i /><i /><i /><i /></span>}
          </button>
          {/* Headline figures, as on the Easy Science of MCH hero. Each names what it counts. */}
          <div className="st-stats">
            <Link to="/">
              <b className="tabular">{projects.length}</b>
              <span>{L(projects.length === 1 ? 'project' : 'projects', 'مشاريعك')}</span>
            </Link>
            <Link to="/library">
              <b className="tabular">{uniqueWorks(library).length}</b>
              <span>{L('different papers in your library', 'ورقة مختلفة في مكتبتك')}</span>
            </Link>
            <Link to="/tools">
              <b className="tabular">{MODULES.length}</b>
              <span>{L('research modules', 'وحدات البحث')}</span>
            </Link>
          </div>
        </div>
      </header>
      <span className="er-band" aria-hidden="true" />

      <div className="mx-auto max-w-2xl space-y-5 px-4 pt-5">
        {sharedText && (
          <p className="card text-sm font-medium">
            {L('Shared with you:', 'تمت مشاركته معك:')} <span className="break-all">{sharedText}</span>
            <span className="mt-2 flex gap-2">
              <a className="btn-soft" href="#/citation">{L('Cite it', 'استشهد به')}</a>
              <a className="btn-ghost" href="#/literature">{L('Search it', 'ابحث عنه')}</a>
            </span>
          </p>
        )}

        {stalled && (() => {
          const days = daysOn(stepSeen[stalled.x.id], stalled.step.id, now);
          const nudge = progressNudge({ route: stalled.route, index: stalled.at, pct: overallProgress(stageProgress(stalled.route, stalled.x.guide?.log || [])) });
          return (
            <section className={`mod-${stalled.p.tone} rounded-[20px] border border-amber-300 bg-amber-50 p-4 dark:border-amber-700 dark:bg-amber-900/25`} aria-label={L('Reminder', 'تذكير')}>
              <p className="flex items-center gap-2 text-[13px] font-semibold text-amber-900 dark:text-amber-100">
                <Clock size={16} aria-hidden="true" /> {L(`Waiting ${days} days`, `في الانتظار منذ ${days} أيام`)}
              </p>
              <p className="mt-1 text-[16px] font-semibold leading-6" dir="auto">{stalled.x.name}</p>
              <p className="text-[14px] leading-5">{L(nudge.en, nudge.ar)}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Link to={`/project/${stalled.x.id}?nudge=1`} className="btn-primary min-h-[44px] px-4 text-[15px]">
                  {L('Pick up where you left off', 'أكمل من حيث توقفت')} <ArrowRight size={16} className="flip-rtl" aria-hidden="true" />
                </Link>
                <button type="button" onClick={() => setSnooze({ ...(snooze || {}), [stalled.x.id]: now + 2 * 24 * 3600 * 1000 })} className="btn-ghost min-h-[44px] px-3 text-[14px]">
                  {L('Later', 'لاحقًا')}
                </button>
              </div>
            </section>
          );
        })()}
        <SignInNudge />

        {/* Each part of Home is a band that folds away, as on the lecture pages of Easy Science of MCH. */}
        <StudyBlock id="home-projects" n={1} title={projects.length ? L('Your projects', 'مشاريعك') : L('Start your first project', 'ابدأ مشروعك الأول')}
          sub={projects.length ? L(`${projects.length} ${projects.length === 1 ? 'project' : 'projects'}, the most recent first`, `${projects.length} مشروع، الأحدث أولًا`) : null}
          bodyClassName="st-bb space-y-3">
            {projects.length > 0 && (
              <Link to="/project/new" className="btn-primary min-h-[44px] w-full px-4 text-[15px]">
                <Plus size={18} aria-hidden="true" /> {L('New project', 'مشروع جديد')}
              </Link>
            )}

          {projects.length > 0 ? (
            <ul className="overflow-hidden rounded-[16px] border border-line bg-card">
              {sorted.map((x, i) => {
                const { p, route, at, step } = where(x);
                const waited = step ? daysOn((stepSeen || {})[x.id], step.id, now) : 0;
                const status = !p
                  ? L('Choose a pathway', 'اختر مسارًا')
                  : !route.length
                    ? L('Not started yet', 'لم يبدأ بعد')
                    : !step
                      ? L('All steps done', 'اكتملت كل الخطوات')
                      : L(`Stage ${stageById(step.stage)?.n} · Step ${at + 1} of ${route.length} · ${step.en}`, `المرحلة ${stageById(step.stage)?.n} · الخطوة ${at + 1} من ${route.length} · ${step.ar}`);
                const pct = route.length ? Math.round((Math.min(at, route.length) / route.length) * 100) : 0;
                const untitled = !x.name || PATHWAYS.some((q) => q.title === x.name);
                const short = p ? SHORT[p.id] : null;
                return (
                  <li key={x.id} className={`${p ? `mod-${p.tone}` : ''} ${i ? 'border-t border-line' : ''}`}>
                    <Link to={`/project/${x.id}`} className="flex min-h-[64px] items-center gap-3 px-3.5 py-2.5 hover:bg-surface-wash">
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className={`line-clamp-2 min-w-0 break-words text-[15px] font-semibold leading-6 ${untitled ? 'text-slate-500' : ''}`} dir="auto">
                            {untitled ? L('Untitled project', 'مشروع بلا اسم') : x.name}
                          </span>
                          {short && (
                            <span className="mod-soft shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold leading-4">{L(short[0], short[1])}</span>
                          )}
                          {waited >= STALL_DAYS && (
                            <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold leading-4 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100">{L(`${waited} days`, `${waited} أيام`)}</span>
                          )}
                        </span>
                        <span className="muted block truncate text-[12px] leading-5">{status}</span>
                        {route.length > 0 && (
                          <span className="mt-1 flex items-center gap-2">
                            <span className="block h-1 flex-1 overflow-hidden rounded-full bg-[rgb(var(--mod-solid)/0.15)]" role="progressbar" aria-valuemin={0} aria-valuemax={route.length} aria-valuenow={Math.min(at, route.length)} aria-label={L('Steps done', 'الخطوات المنجزة')}>
                              <span className="mod-rule block h-full rounded-full" style={{ width: `${pct}%` }} />
                            </span>
                            <span className="muted shrink-0 text-[11px] leading-4 tabular">{L(`${Math.min(at, route.length)} of ${route.length} done`, `${Math.min(at, route.length)} من ${route.length} منجزة`)}</span>
                          </span>
                        )}
                      </span>
                      <ChevronRight size={18} className="flip-rtl shrink-0 text-slate-400" aria-hidden="true" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <>
              <p className="muted text-[14px] leading-[22px]">
                {L('Pick the pathway that fits where you are. You can add more projects later.', 'اختر المسار الذي يناسب ما وصلت إليه. يمكنك إضافة مشاريع أخرى لاحقًا.')}
              </p>
              <ul className="overflow-hidden rounded-[16px] border border-line bg-card">
                {PATHWAYS.map((p, i) => {
                  const Icon = p.icon;
                  return (
                    <li key={p.id} className={`mod-${p.tone} ${i ? 'border-t border-line' : ''}`}>
                      <Link to={`/project/new?path=${p.id}`} className="flex min-h-[60px] items-center gap-3 px-3.5 py-2 hover:bg-surface-wash">
                        <span className="mod-solid grid h-9 w-9 shrink-0 place-items-center rounded-[11px]"><Icon size={18} aria-hidden="true" /></span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-semibold leading-6">{L(p.title, p.ar)}</span>
                          <span className="muted block truncate text-[12px] leading-4">{L(p.tag, p.tagAr)}</span>
                          <StageRange pathway={p} L={L} />
                        </span>
                        <ChevronRight size={18} className="flip-rtl shrink-0 text-slate-400" aria-hidden="true" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </StudyBlock>

        {/* Every module as the same tile, as on the course monitor's main menu. */}
        <StudyBlock id="home-modules" n={2} title={L('Research modules', 'وحدات البحث')} sub={L(`${MODULES.filter((m) => m.id !== 'learning').length} steps from the proposal to publishing, and learning alongside`, `${MODULES.filter((m) => m.id !== 'learning').length} خطوات من المقترح إلى النشر، والتعلم معها`)} bodyClassName="st-bb space-y-3">
          <div className="st-grid">
            {MODULES.map((m) => {
              const Icon = m.icon;
              return (
                <Link key={m.id} to={`/module/${m.id}`} className={`mod-${m.id} st-tile`}>
                  <span className="mod-soft st-tile-icon"><Icon size={28} strokeWidth={1.8} aria-hidden="true" /></span>
                  <span className="st-tile-name">{L(m.title, m.ar)}</span>
                  <span className="st-tile-count">{L(`${m.components.length} tools`, `${m.components.length} أدوات`)}</span>
                </Link>
              );
            })}
          </div>
          <Link to="/tools" className="btn-soft min-h-[44px] w-full px-4 text-[15px]">{L('All tools', 'كل الأدوات')}</Link>
        </StudyBlock>

        {watches.length > 0 && (
          <section className="card space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-[17px] font-semibold">
                <BellRing size={20} className="text-brand-700" /> {L(`Watched searches (${watches.length})`, `عمليات بحث متابعة (${watches.length})`)}
              </h2>
              <button className="btn-soft min-h-[38px] px-3 text-sm" disabled={checking} onClick={checkWatches}>
                {checking ? <Loader2 size={15} className="animate-spin" /> : null} {L('Check now', 'تحقق الآن')}
              </button>
            </div>
            {watches.map((w) => (
              <div key={w.id} className="flex items-center gap-2 text-sm">
                <p className="min-w-0 flex-1 truncate font-semibold">{w.query}</p>
                <button
                  className="shrink-0 font-bold text-red-500"
                  onClick={() => setWatches(watches.filter((x) => x.id !== w.id))}
                >
                  {L('Stop', 'إيقاف')}
                </button>
              </div>
            ))}
            {fresh.length > 0 && (
              <div className="space-y-3">
                <p className="eyebrow">{L(`${fresh.length} new paper${fresh.length === 1 ? '' : 's'} since last check`, `${fresh.length} ورقة جديدة منذ آخر فحص`)}</p>
                {fresh.slice(0, 6).map(({ paper, query }) => (
                  <div key={paper.id} className="space-y-1">
                    <p className="px-1 text-[13px] font-bold text-slate-500">{L('from', 'من')} “{query}”</p>
                    <PaperCard paper={paper} saved={library.some((p) => p.id === paper.id)} hideRelated />
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

      </div>
    </div>
  );
}
