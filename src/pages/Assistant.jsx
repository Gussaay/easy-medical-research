import { Link, Navigate } from 'react-router-dom';
import { useEffect } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Clock, FlaskConical, Settings } from 'lucide-react';
import StartChoices from '../components/StartChoices.jsx';
import { SignInNudge, SyncPill } from '../components/SyncStatus.jsx';
import { clearPick } from '../lib/pick.js';
import { STAGES } from '../lib/pathways.js';
import { useStore } from '../lib/store.js';
import { migratePathwayProgress } from '../lib/projects.js';
import { STALL_DAYS, daysOn } from '../lib/nudge.js';
import { lastPlace } from '../lib/lastplace.js';
import { nextTask, projectPct, standing } from '../lib/homefacts.js';
import { savedCount } from '../lib/checkcount.js';

/** One other project: where it stands, and one tap to it. */
function OtherProject({ x, L }) {
  const { step } = standing(x);
  const [counts] = useStore('checkCounts', {});
  const [notes] = useStore('workNotes', {});
  const [places] = useStore('lastPlace', {});
  const task = nextTask(x, savedCount(counts, x), notes?.[x.id], lastPlace(places, x.id));
  return (
    <li>
      <Link to={`/project/${x.id}`} className="flex min-h-[60px] items-center gap-3 px-4 py-2.5 hover:bg-surface-wash">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold leading-6" dir="auto">{x.name || L('Untitled project', 'مشروع بلا اسم')}</span>
          <span className="muted block truncate text-[12px] leading-5">{step ? L(`${task.stageEn} · ${task.en}`, `${task.stageAr} · ${task.ar}`) : L(task.en, task.ar)}</span>
        </span>
        <ChevronRight size={18} className="flip-rtl shrink-0 text-slate-400" aria-hidden="true" />
      </Link>
    </li>
  );
}

/**
 * The first gate of the main page. It answers two questions: what do I do next, and how do I start something new
 * (23 Dec 2026: "the flow is not clear"). Everything else has its own tab.
 */
export default function Assistant() {
  const params = new URLSearchParams(window.location.search);
  const sharedText = params.get('text') || params.get('url') || '';
  const [settings] = useStore('settings', {});
  const [projects] = useStore('projects', []);
  const [account] = useStore('account', null);
  const [stepSeen] = useStore('stepSeen', {});
  const [counts] = useStore('checkCounts', {});
  const [notes] = useStore('workNotes', {});
  const [progress] = useStore('projectProgress', {});
  const [places] = useStore('lastPlace', {});
  const arabic = settings.lang === 'ar';
  const L = (en, ar) => (arabic ? ar : en);

  useEffect(() => {
    try { sessionStorage.removeItem('era:from'); } catch { /* storage blocked */ }
    clearPick();
    migratePathwayProgress();
  }, []);

  // A newcomer starts with the one-minute welcome: upload, score, next step.
  // Someone signed in to an account is not new: their projects may still be on the way from the cloud.
  if (!settings.onboarded && !projects.length && !sharedText && !account) return <Navigate to="/welcome" replace />;

  const sorted = [...projects].sort((a, b) => (b.updated || 0) - (a.updated || 0));
  // The same count as the projects page: started, and not finished.
  const underway = sorted.filter((x) => standing(x).step);
  // A finished project never hides one that still has something to do.
  const now = sorted.find((x) => !nextTask(x, savedCount(counts, x), notes?.[x.id]).done) || sorted[0] || null;
  const others = sorted.filter((x) => x !== now);
  const task = now ? nextTask(now, savedCount(counts, now), notes?.[now.id], lastPlace(places, now.id)) : null;
  const pct = now ? projectPct(now, progress) : 0;
  const waited = now && standing(now).step ? daysOn((stepSeen || {})[now.id], standing(now).step.id, Date.now()) : 0;

  return (
    <div className="min-h-screen pb-28">
      <header className="ux-home-header pt-safe">
        <div className="mx-auto max-w-2xl px-4 pb-4 pt-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-1">
              <Link to="/" aria-label={L('Back to the main page', 'رجوع إلى الصفحة الرئيسية')} className="ux-home-settings -ms-1">
                <ChevronLeft className="flip-rtl" aria-hidden="true" />
              </Link>
              <h1 className="font-display min-w-0 text-[21px] font-semibold leading-7">{L('Research workspace', 'مساحة البحث')}</h1>
            </div>
            <Link to="/settings" aria-label={L('Settings', 'الإعدادات')} className="ux-home-settings">
              <Settings size={20} />
            </Link>
          </div>
          <div className="mt-1 flex items-center justify-between gap-3">
            <p className="muted text-[14px] leading-6">
              {!projects.length ? L('Start your first project below', 'ابدأ مشروعك الأول أدناه')
                : L(`${underway.length} ${underway.length === 1 ? 'project' : 'projects'} under way`, `${underway.length} مشاريع قيد العمل`)}
            </p>
            <SyncPill compact />
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-2xl space-y-4 px-4 pt-5">
        {sharedText && (
          <p className="card text-sm font-medium">
            {L('Shared with you:', 'تمت مشاركته معك:')} <span className="break-all">{sharedText}</span>
            <span className="mt-2 flex gap-2">
              <a className="btn-soft" href="#/citation">{L('Cite it', 'استشهد به')}</a>
              <a className="btn-ghost" href="#/literature">{L('Search it', 'ابحث عنه')}</a>
            </span>
          </p>
        )}

        {now && (
          <section className="card ux-project-current space-y-1" aria-label={L('Carry on', 'تابع')} data-carry-on={now.id}>
            <p className="flex items-center gap-2 text-[13px] font-semibold leading-5 text-[color:var(--brand-ink)]"><FlaskConical size={16}/>{task.done ? L('Your latest project', 'أحدث مشاريعك') : L('Carry on', 'تابع')}</p>
            <h2 className="font-display mt-0.5 line-clamp-2 text-[20px] font-semibold leading-7" dir="auto">{now.name || L('Untitled project', 'مشروع بلا اسم')}</h2>
            <p className="muted mt-0.5 text-[14px] leading-6">{[L(task.stageEn, task.stageAr), L(task.en, task.ar)].filter(Boolean).join(' · ')}</p>
            {waited >= STALL_DAYS && (
              <p className="mt-1 flex items-center gap-1.5 text-[13px] font-semibold text-amber-800 dark:text-amber-200">
                <Clock size={15} aria-hidden="true" /> {L(`Waiting for you for ${waited} days`, `ينتظرك منذ ${waited} أيام`)}
              </p>
            )}
            {standing(now).route.length > 0 && (
              <div className="mt-3 flex items-center gap-3">
                <span className="block h-1.5 flex-1 overflow-hidden rounded-full bg-brand-100" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={L('Share of the project done', 'نسبة المنجز من المشروع')}>
                  <span className="block h-full rounded-full bg-[color:var(--ux-mint)]" style={{ width: `${pct}%` }} />
                </span>
                <span className="muted shrink-0 text-[13px] font-semibold tabular">{pct}%</span>
              </div>
            )}
            <Link to={task.to} className="btn-primary mt-4 flex min-h-[52px] w-full items-center justify-center gap-2 text-[16px]">
              {L(task.button, task.buttonAr)} <ArrowRight size={18} className="flip-rtl" aria-hidden="true" />
            </Link>
          </section>
        )}
        <SignInNudge />

        {others.length > 0 && (
          <section aria-label={L('Your other projects', 'مشاريعك الأخرى')}>
            <ul className="divide-y divide-line overflow-hidden rounded-[18px] border border-line bg-card shadow-card">
              {others.slice(0, 3).map((x) => <OtherProject key={x.id} x={x} L={L} />)}
            </ul>
          </section>
        )}
        {projects.length > 0 && (
          <Link to="/projects" className="flex min-h-[44px] items-center justify-center text-[14px] font-semibold text-brand-800 underline">
            {L(`All your projects (${projects.length})`, `كل مشاريعك (${projects.length})`)}
          </Link>
        )}

        <section className="space-y-2" aria-labelledby="start-new">
          <div className="px-1">
            <h2 id="start-new" className="font-display text-[18px] font-semibold leading-6">{projects.length ? L('Start something new', 'ابدأ شيئًا جديدًا') : L('Start your first project', 'ابدأ مشروعك الأول')}</h2>
            <p className="muted text-[14px] leading-6">{L('What do you have?', 'ماذا لديك؟')}</p>
          </div>
          <StartChoices L={L} />
        </section>
        <section className="card space-y-2" aria-label={L('Research pathway','مسار البحث')}>
          <p className="font-semibold">{L('Your research pathway','مسار بحثك')}</p>
          <ol className="grid grid-cols-2 gap-2 sm:grid-cols-3">{STAGES.map(stage => <li key={stage.id} className="flex items-center gap-2 rounded-xl bg-surface-wash p-2 text-[13px]"><span className="rounded-full bg-brand-100 px-2 py-0.5 text-brand-800 font-bold">{stage.n}</span>{L(stage.en,stage.ar)}</li>)}</ol>
          <p className="muted text-[13px]">{L('Learn the methods in the book and course; use these stages to do the work in your own project.', 'تعلّم المنهجية في الكتاب والدورة، واستخدم هذه المراحل لتنفيذ العمل في مشروعك.')}</p>
          <Link className="text-sm text-brand-800 font-semibold underline" to="/education">{L('Open book & training','افتح الكتاب والتدريب')}</Link>
        </section>
      </div>
    </div>
  );
}
