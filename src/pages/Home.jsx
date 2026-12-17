import { Link, Navigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { ArrowRight, BellRing, BookMarked, ChevronRight, Clock, FolderKanban, Loader2, Mic, Settings, ListChecks, Sparkles } from 'lucide-react';
import Logo from '../components/Logo.jsx';
import BrandLockup from '../components/BrandLockup.jsx';
import { useNavigate } from 'react-router-dom';
import { getStore, setStore, useStore } from '../lib/store.js';
import { searchPubMed, searchSemanticScholar } from '../lib/sources.js';
import { PaperCard } from '../components/ui.jsx';
import { migratePathwayProgress } from '../lib/projects.js';
import { daysOn, isStalled, progressNudge } from '../lib/nudge.js';
import { overallProgress, stageProgress } from '../lib/enhance.js';
import { SignInNudge, SyncPill } from '../components/SyncStatus.jsx';
import { MODULES } from '../lib/modules.js';
import StudyBlock from '../components/StudyBlock.jsx';
import ProjectList, { projectWhere } from '../components/ProjectList.jsx';
import { greeting, homeFacts, homeKpis } from '../lib/homefacts.js';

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
  const [progress] = useStore('projectProgress', {});
  const [snooze, setSnooze] = useStore('stallSnooze', {});
  const [fresh, setFresh] = useState([]);
  const [checking, setChecking] = useState(false);
  const [pick, setPick] = useState(0);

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
  const where = projectWhere;
  const kpis = homeKpis({ projects, library, progress });
  const facts = homeFacts({ projects, library, watches, now });
  const fact = facts.length ? facts[pick % facts.length] : null;
  const hello = greeting(new Date().getHours(), account?.name || '');
  const latestId = sorted.find((x) => where(x).step)?.id || sorted[0]?.id || '';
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
          {/* The product name needs its own room: the Arabic name in the interface, and the
              status pill keeps its words beside its icon (owner's test, 16 Dec). So the mark,
              the name and the two actions share the first row, and the pill takes a short
              second line of its own instead of pushing the whole screen down (review, 18 Dec). */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <Logo size={44} variant="light" />
              <BrandLockup nameTag="h1" showLatin={false} />
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Link to="/projects" aria-label={L(`Your projects (${projects.length})`, `مشاريعك (${projects.length})`)} title={L('Your projects', 'مشاريعك')}
                className="relative grid h-12 w-12 shrink-0 place-items-center rounded-full bg-white/10 ring-1 ring-white/20 transition-colors duration-quick hover:bg-white/20">
                <FolderKanban size={20} aria-hidden="true" />
                {projects.length > 0 && (
                  <span className="absolute -end-1 -top-1 grid h-5 min-w-[20px] place-items-center rounded-full bg-[var(--coral)] px-1 text-[11px] font-bold leading-none text-white tabular" aria-hidden="true">{projects.length}</span>
                )}
              </Link>
              <Link to="/settings" aria-label={L('Settings', 'الإعدادات')} className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-white/10 ring-1 ring-white/20 transition-colors duration-quick hover:bg-white/20">
                <Settings size={20} />
              </Link>
            </div>
          </div>
          <div className="flex justify-end">
            <SyncPill compact />
          </div>
          {/* The welcome, as in the child health course monitor: greeting by name, today's date,
              and one highlight from their own work; a tap shows the next one. */}
          <section className="er-welcome" aria-label={L('Welcome', 'ترحيب')}>
            <div className="flex min-w-0 items-center gap-2">
              <h2 className="er-welcome-title" dir="auto">{L(hello.en, hello.ar)}</h2>
              <span className="er-welcome-chip">{new Date().toLocaleDateString(arabic ? 'ar' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</span>
            </div>
            {fact && (
              <button type="button" className="er-welcome-fact" onClick={() => setPick((x) => x + 1)} title={L('Show another highlight', 'اعرض معلومة أخرى')}>
                <Sparkles size={14} className="shrink-0" aria-hidden="true" />
                <span className="truncate" dir="auto">{L(fact.en, fact.ar)}</span>
              </button>
            )}
          </section>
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
          {/* Headline figures, as on the Easy Science of MCH hero. Each names what it counts, with a line under it. */}
          <div className="st-stats">
            {[
              { k: kpis.projects, to: '/projects', icon: FolderKanban, n: kpis.projects.n },
              { k: kpis.papers, to: '/library', icon: BookMarked, n: kpis.papers.n },
              { k: kpis.steps, to: latestId ? `/project/${latestId}` : '/projects', icon: ListChecks, n: kpis.steps.n },
            ].map(({ k, to, icon: Icon, n }) => (
              <Link key={to + k.en} to={to}>
                <Icon size={16} className="st-stat-icon" aria-hidden="true" />
                <b className="tabular">{n}</b>
                <span>{L(k.en, k.ar)}</span>
                <small>{L(k.subEn, k.subAr)}</small>
              </Link>
            ))}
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

        {/* Projects stand alone as one big icon at the top of Home, opening their own page (16 Dec). */}
        {projects.length > 0 && (
          <Link to="/projects" className="st-proj" aria-label={L(`Your projects, ${projects.length}`, `مشاريعك، ${projects.length}`)}>
            <span className="st-proj-icon"><FolderKanban size={30} strokeWidth={1.8} aria-hidden="true" /></span>
            <span className="min-w-0 flex-1">
              <span className="st-proj-name">{L('Your projects', 'مشاريعك')}</span>
              <span className="st-proj-sub" dir="auto">{L(`${projects.length} ${projects.length === 1 ? 'project' : 'projects'} · latest: ${sorted[0]?.name || 'Untitled project'}`, `${projects.length} مشروع · الأحدث: ${sorted[0]?.name || 'مشروع بلا اسم'}`)}</span>
            </span>
            <span className="st-proj-count tabular" aria-hidden="true">{projects.length}</span>
            <ChevronRight size={20} className="flip-rtl shrink-0 opacity-70" aria-hidden="true" />
          </Link>
        )}

        {/* Projects have their own page, opened from the icon at the top. Home lists none;
            with no project yet, it offers the pathways to start one. */}
        {!projects.length && (
          <StudyBlock id="home-start" n={1} title={L('Start your first project', 'ابدأ مشروعك الأول')} bodyClassName="st-bb space-y-3">
            <ProjectList L={L} />
          </StudyBlock>
        )}

        {/* Every module as the same tile, as on the course monitor's main menu. */}
        <StudyBlock id="home-modules" n={projects.length ? 1 : 2} title={L('Research modules', 'وحدات البحث')} sub={L(`${MODULES.filter((m) => m.id !== 'learning').length} steps from the proposal to publishing, and learning alongside`, `${MODULES.filter((m) => m.id !== 'learning').length} خطوات من المقترح إلى النشر، والتعلم معها`)} bodyClassName="st-bb space-y-3">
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
