import { Link, Navigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { ChevronRight, GraduationCap, HeartHandshake, Settings, Sparkles } from 'lucide-react';
import Logo from '../components/Logo.jsx';
import BrandLockup from '../components/BrandLockup.jsx';
import { SyncPill } from '../components/SyncStatus.jsx';
import { getStore, useStore } from '../lib/store.js';
import { greeting, nextTask } from '../lib/homefacts.js';
import { savedCount } from '../lib/checkcount.js';
import { lastPlace } from '../lib/lastplace.js';

// The three gates (Dr Qusay, 27 Dec 2026), in his order.
const GATES = [
  { to: '/assistant', icon: Sparkles, en: 'AI research assistant', ar: 'مساعد البحث الذكي',
    say: 'Take your study from an idea to a published paper, step by step.', sayAr: 'خذ دراستك من الفكرة إلى النشر خطوة بخطوة.' },
  { to: '/education', icon: GraduationCap, en: 'Research education and training', ar: 'تعليم البحث والتدريب عليه',
    say: 'Learn with Easy Paediatric Research Guide, then practise in the app.', sayAr: 'تعلّم بالدروس المصورة والكتب والدورات، ثم تدرّب.' },
  { to: '/services', icon: HeartHandshake, en: 'Research services', ar: 'خدمات البحث',
    say: 'Ask our team to write a proposal, collect and analyse data, or revise or publish a thesis.', sayAr: 'اطلب من فريقنا كتابة مقترح، أو جمع البيانات وتحليلها، أو مراجعة رسالة أو نشرها.' },
];

/** One gate: a doorway, its name and what is behind it. */
function Gate({ gate, waiting, L }) {
  const Icon = gate.icon;
  return (
    <Link to={gate.to} className="gate mod-gate" data-gate={gate.to}>
      <span className="gate-door" aria-hidden="true"><span><Icon size={30} strokeWidth={1.8} /></span></span>
      <span className="gate-words">
        <span className="font-display block text-[19px] font-semibold leading-[26px]">{L(gate.en, gate.ar)}</span>
        <span className="muted mt-1 block text-[14px] leading-[21px]">{L(gate.say, gate.sayAr)}</span>
        {waiting > 0 && (
          <span className="mt-2 inline-block rounded-full bg-amber-100 px-2.5 py-0.5 text-[13px] font-semibold leading-5 text-amber-900">
            {L(`${waiting} new ${waiting === 1 ? 'request' : 'requests'}`, `${waiting} طلبات جديدة`)}
          </span>
        )}
      </span>
      <ChevronRight size={20} className="gate-go flip-rtl" aria-hidden="true" />
    </Link>
  );
}

/** The latest project in one line, so work under way is one tap from the main page. */
function CarryOn({ project, L }) {
  const [counts] = useStore('checkCounts', {});
  const [notes] = useStore('workNotes', {});
  const [places] = useStore('lastPlace', {});
  const task = nextTask(project, savedCount(counts, project), notes?.[project.id], lastPlace(places, project.id));
  return (
    <Link to={task.to} className="flex min-h-[60px] items-center gap-3 rounded-[18px] border border-line bg-card px-4 py-2.5 hover:bg-surface-wash" data-carry-on={project.id}>
      <span className="min-w-0 flex-1">
        <span className="muted block text-[13px] leading-5">{task.done ? L('Your latest project', 'أحدث مشاريعك') : L('Carry on with', 'تابع')}</span>
        <span className="block truncate text-[15px] font-semibold leading-6" dir="auto">{project.name || L('Untitled project', 'مشروع بلا اسم')}</span>
      </span>
      <ChevronRight size={18} className="flip-rtl shrink-0 text-slate-400" aria-hidden="true" />
    </Link>
  );
}

/** The main page: three gates, and the work under way below them. */
export default function Home() {
  const [settings] = useStore('settings', {});
  const [account] = useStore('account', null);
  const [projects] = useStore('projects', []);
  const [waiting, setWaiting] = useState(0);
  const L = (en, ar) => (settings.lang === 'ar' ? ar : en);
  const manager = ['super_user', 'admin'].includes(account?.role);

  // A page opened from here leads back here, not to the project visited before.
  useEffect(() => { try { sessionStorage.removeItem('era:from'); } catch { /* storage blocked */ } }, []);
  useEffect(() => {
    if (!manager) return undefined;
    let on = true;
    import('../lib/cloud.js').then((m) => m.countNewRequests()).then((n) => { if (on) setWaiting(n); }).catch(() => {});
    return () => { on = false; };
  }, [manager]);

  // Text shared to the app from another one is handled on the assistant's page.
  const shared = new URLSearchParams(window.location.search);
  if (shared.get('text') || shared.get('url')) return <Navigate to="/assistant" replace />;

  const hello = greeting(new Date().getHours(), account?.name || '');
  const list = (Array.isArray(projects) ? projects : []).filter((x) => x?.id).sort((a, b) => (b.updated || 0) - (a.updated || 0));
  // As on the assistant's page: a finished project never hides one with something left to do.
  const counts = getStore('checkCounts', {});
  const notes = getStore('workNotes', {});
  const latest = list.find((x) => !nextTask(x, savedCount(counts, x), notes?.[x.id]).done) || list[0];

  return (
    <div className="min-h-screen pb-28">
      <header className="hero pt-safe">
        <div className="mx-auto max-w-5xl px-4 pb-4 pt-4 md:pb-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <Logo size={40} variant="light" />
              <BrandLockup nameTag="p" />
            </div>
            <Link to="/settings" aria-label={L('Settings', 'الإعدادات')} className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-white/10 ring-1 ring-white/20 transition-colors duration-quick hover:bg-white/20">
              <Settings size={20} />
            </Link>
          </div>
          <div className="mt-3 flex items-center justify-between gap-3">
            <h1 className="font-display min-w-0 text-[22px] font-semibold leading-8" dir="auto">{L(hello.en, hello.ar)}</h1>
            <SyncPill compact />
          </div>
        </div>
      </header>
      <span className="er-band" aria-hidden="true" />

      <main className="mx-auto max-w-5xl space-y-3 px-4 pt-4 md:space-y-5 md:pt-8">
        <nav className="grid gap-3 md:grid-cols-3 md:gap-5" aria-label={L('Main page', 'الصفحة الرئيسية')}>
          {GATES.map((g) => <Gate key={g.to} gate={g} L={L} waiting={g.to === '/services' ? waiting : 0} />)}
        </nav>
        {latest && <CarryOn project={latest} L={L} />}
      </main>
    </div>
  );
}
