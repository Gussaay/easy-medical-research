import { Link, Navigate } from 'react-router-dom';
import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, BookOpen, BookOpenCheck, ChevronRight, FlaskConical, GraduationCap, HeartHandshake, MessageCircle, Search, Settings, Sparkles, X } from 'lucide-react';
import Logo from '../components/Logo.jsx';
import BrandLockup from '../components/BrandLockup.jsx';
import { SyncPill } from '../components/SyncStatus.jsx';
import { getStore, useStore } from '../lib/store.js';
import { greeting, nextTask } from '../lib/homefacts.js';
import { savedCount } from '../lib/checkcount.js';
import { lastPlace } from '../lib/lastplace.js';
import { findTools } from '../lib/modules.js';
import { standaloneToolUrl } from './Tools.jsx';
import { clearPick } from '../lib/pick.js';
import {useServiceInbox} from '../components/ServiceInbox.jsx';
import {isUnread} from '../lib/serviceChat.js';
import { BOOK_DISTRIBUTION_PAUSED } from '../lib/bookDistribution.js';

// Primary destinations; the book companion is a separate public resource module.
const GATES = [
  { to: '/assistant', icon: Sparkles, en: 'Research workspace', ar: 'مساعد البحث الذكي',
    say: 'Your projects, six research stages and AI-assisted tools.', sayAr: 'خذ دراستك من الفكرة إلى النشر خطوة بخطوة.' },
  { to: '/education', icon: GraduationCap, en: 'Book & training', ar: 'تعليم البحث والتدريب عليه',
    say: 'The Easy Paediatric Research Guide is the main curriculum.', sayAr: 'تعلّم بالدروس المصورة والكتب والدورات، ثم تدرّب.' },
  { to: '/companion', icon: BookOpenCheck, en: 'Book companion', ar: 'مرفقات الكتاب',
    say: 'Free chapter resources, practical worksheets, calculators and the simulated neonatal dataset.', sayAr: 'موارد الفصول وأوراق العمل والحاسبات وبيانات تدريبية مجانية.' },
  { to: '/services', icon: HeartHandshake, en: 'Research services', ar: 'خدمات البحث',
    say: 'Get help with proposals, data, analysis and manuscripts.', sayAr: 'اطلب من فريقنا كتابة مقترح، أو جمع البيانات وتحليلها، أو مراجعة رسالة أو نشرها.' },
];

/** One gate: a doorway, its name and what is behind it. */
function Gate({ gate, waiting, L }) {
  const Icon = gate.icon;
  return (
    <Link to={gate.to} className="ux-row" data-gate={gate.to}>
      <span className="ux-row-icon" aria-hidden="true"><Icon size={23} strokeWidth={1.9} /></span>
      <span className="min-w-0 flex-1">
        <span className="ux-row-title">{L(gate.en, gate.ar)}</span>
        <span className="ux-row-sub">{L(gate.say, gate.sayAr)}</span>
        {waiting > 0 && (
          <span className="mt-2 inline-block rounded-full bg-amber-100 px-2.5 py-0.5 text-[13px] font-semibold leading-5 text-amber-900">
            {L(`${waiting} waiting ${waiting===1?'conversation':'conversations'}`, `${waiting} محادثات تنتظر الرد`)}
          </span>
        )}
      </span>
      <ChevronRight size={20} className="ux-row-chevron flip-rtl" aria-hidden="true" />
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
    <Link to={task.to} className="ux-carry" data-carry-on={project.id}>
      <span className="ux-row-icon" aria-hidden="true"><FlaskConical size={22}/></span>
      <span className="min-w-0 flex-1">
        <span className="muted block text-[13px] leading-5">{task.done ? L('Your latest project', 'أحدث مشاريعك') : L('Carry on with', 'تابع')}</span>
        <span className="block truncate text-[15px] font-semibold leading-6" dir="auto">{project.name || L('Untitled project', 'مشروع بلا اسم')}</span>
      </span>
      <ChevronRight size={18} className="flip-rtl shrink-0 text-slate-400" aria-hidden="true" />
    </Link>
  );
}

/** The main page: primary destinations, and the work under way below them. */
export default function Home() {
  const [settings] = useStore('settings', {});
  const [account] = useStore('account', null);
  const [projects] = useStore('projects', []);
  const [query, setQuery] = useState('');
  const arabic = settings.lang === 'ar';
  const matches = useMemo(() => query.trim() ? findTools(query, arabic).slice(0, 8) : [], [query, arabic]);
  const L = (en, ar) => (settings.lang === 'ar' ? ar : en);
  const manager = ['super_user', 'admin'].includes(account?.role);

  // A page opened from here leads back here, not to the project visited before.
  useEffect(() => { try { sessionStorage.removeItem('era:from'); } catch { /* storage blocked */ } clearPick(); }, []);
  const inbox=useServiceInbox(account?.uid,manager);
  const waiting=(inbox.list||[]).filter(r=>isUnread(r,inbox.receipts[r.id],account?.uid)||(manager&&r.status==='new')).length;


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
    <div className="ux-home min-h-screen">
      <header className="ux-home-header pt-safe">
        <div className="ux-home-head-inner">
          <Logo size={39} />
          <div className="min-w-0 flex-1">
            <BrandLockup nameTag="p" nameClass="text-[16px] font-bold leading-5" underClass="text-[11px] leading-4 muted" />
          </div>
          <Link to={manager?"/admin?tab=requests":"/services?view=inbox"} className="ux-home-settings relative" aria-label={L('Research team inbox','صندوق فريق البحث')}><MessageCircle size={21} strokeWidth={1.9}/>{waiting>0&&<span className="ux-inbox-badge">{waiting>99?'99+':waiting}</span>}</Link>
          <Link to="/settings" aria-label={L('Settings', 'الإعدادات')} className="ux-home-settings"><Settings size={20} strokeWidth={1.8}/></Link>
        </div>
      </header>
      <main className="ux-home-main">
        <div>
          <div className="ux-home-greeting">
            <div className="min-w-0">
              <h1 className="font-display" dir="auto">{L(hello.en, hello.ar)}</h1>
              <p>{L('Learn with the guide. Carry out your research in the workspace.', 'بحثك وتعلّمك وأدواتك العملية في مكان واحد.')}</p>
            </div>
            <SyncPill compact/>
          </div>
          <div className="mt-4">
            <div className="ux-searchbox">
              <Search size={21} aria-hidden="true" className="shrink-0"/>
              <input type="search" value={query} onChange={e=>setQuery(e.target.value)} dir="auto" aria-label={L('Find a research tool', 'ابحث عن أداة بحث')} placeholder={L('Find a tool, e.g. sample size', 'ابحث عن أداة مثل حجم العينة')}/>
              {query && <button type="button" className="grid size-8 place-items-center rounded-full hover:bg-surface-wash" aria-label={L('Clear search', 'مسح البحث')} onClick={()=>setQuery('')}><X size={17}/></button>}
            </div>
            {query.trim() && <div className="ux-list ux-pill-search-results" aria-live="polite">
              {matches.length ? matches.map(tool=>{
                const Icon=tool.icon;
                return <Link key={tool.to} to={standaloneToolUrl(tool.to)} className="ux-row"><span className="ux-row-icon"><Icon size={20}/></span><span className="min-w-0 flex-1"><span className="ux-row-title">{L(tool.title,tool.ar)}</span><span className="ux-row-sub">{L(tool.tag,tool.tagAr)}</span></span><ChevronRight size={18} className="ux-row-chevron flip-rtl"/></Link>;
              }) : <p className="p-4 text-sm muted">{L('No matching tools. Try another term.', 'لا توجد أداة مطابقة. جرّب كلمة أخرى.')}</p>}
              <Link to={standaloneToolUrl("/literature")} className="ux-row"><span className="ux-row-icon"><Search size={21}/></span><span className="flex-1 ux-row-title">{L('Search scientific literature', 'ابحث في الأدبيات العلمية')}</span><ChevronRight size={18} className="ux-row-chevron flip-rtl"/></Link>
            </div>}
          </div>
        </div>
        <div className="ux-home-grid">
          <div className="space-y-5">
            {latest && <section aria-label={L('Continue your work','تابع عملك')}><div className="ux-section-heading"><h2>{L('Continue your work','تابع عملك')}</h2><Link to="/projects" className="text-sm font-semibold text-[color:var(--brand-ink)]">{L('All projects','كل المشاريع')}</Link></div><CarryOn project={latest} L={L}/></section>}
            <section aria-label={L('Main page', 'الصفحة الرئيسية')}>
              <div className="ux-section-heading"><h2>{L('Choose where to start','اختر نقطة البداية')}</h2><p className="hidden sm:block">{L('Learn, practise, work or get support','تعلّم وتدرّب واعمل أو اطلب الدعم')}</p></div>
              <nav className="ux-list" aria-label={L('Main page', 'الصفحة الرئيسية')}>
                {GATES.map(g=><Gate key={g.to} gate={g} L={L} waiting={g.to==='/services'?waiting:0}/>)}
              </nav>
            </section>
          </div>
          <section aria-label={L('Featured learning','تعلّم مميز')}>
            <div className="ux-section-heading"><h2>{L('Main learning programme','البرنامج التعليمي الرئيسي')}</h2></div>
            <div className="ux-feature">
              <p className="ux-feature-label"><BookOpen size={15}/>{L('Main training course','الدورة التدريبية الرئيسية')}</p>
              <h2 className="ux-feature-heading">Easy Paediatric<br className="hidden sm:inline"/> Research Guide</h2>
              <p className="ux-feature-copy">{BOOK_DISTRIBUTION_PAUSED?L('Full digital book and matching course temporarily paused; the independent workshops remain open.', 'الكتاب الإلكتروني الكامل والدورة المطابقة متوقفان مؤقتاً؛ والورش المستقلة متاحة.'):L('Read the full illustrated book or practise step by step.', 'اقرأ الكتاب المصوّر أو تابع الدورة خطوة بخطوة مع التمارين العملية.')}</p>
              <div className="ux-feature-actions">
                <Link to="/book" className="ux-feature-primary"><BookOpen size={16}/>{BOOK_DISTRIBUTION_PAUSED?L('Book status','حالة الكتاب'):L('Read book','اقرأ الكتاب')}</Link>
                <Link to="/learn?tab=path" className="ux-feature-secondary"><GraduationCap size={17}/>{BOOK_DISTRIBUTION_PAUSED?L('Course status','حالة الدورة'):L('Open course','افتح الدورة')}<ArrowRight size={15} className="flip-rtl"/></Link>
              </div>
            </div>

          </section>
        </div>
      </main>
    </div>
  );
}
