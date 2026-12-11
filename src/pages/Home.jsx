import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import {
  Award, BellRing, BookMarked, BookOpenCheck, ChevronRight, FileSearch, Filter, GraduationCap,
  BarChart3, Database, FilePenLine, FileText, Library, Loader2, MessageCircleQuestion, Mic,
  Podcast, Quote, ScanSearch, Settings, ShieldCheck, Sparkles, Stethoscope, Users, Wand2,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { getStore, setStore, useStore } from '../lib/store.js';
import { hasKey } from '../lib/ai.js';
import { searchPubMed, searchSemanticScholar } from '../lib/sources.js';
import { PaperCard } from '../components/ui.jsx';

const SECTIONS = [
  { to: '/literature', icon: ScanSearch, color: '#24497A', title: 'Literature', tag: 'Search PubMed & Semantic Scholar', ar: 'البحث في الأدبيات' },
  { to: '/library', icon: Library, color: '#5E8C2A', title: 'Library & review', tag: 'Projects, evidence tables, drafts', ar: 'المكتبة والمراجعة' },
  { to: '/citation', icon: Quote, color: '#C99A22', title: 'Citation studio', tag: 'DOI or PMID → any style', ar: 'الاستشهاد والمراجع' },
  { to: '/studio?tab=voice', icon: Wand2, color: '#7A4A8C', title: 'Human voice', tag: 'Natural academic English', ar: 'الصياغة الطبيعية' },
  { to: '/studio?tab=analysis', icon: FileSearch, color: '#B8436B', title: 'Analysis', tag: 'Critical appraisal, PICO', ar: 'التحليل النقدي' },
  { to: '/studio?tab=originality', icon: ShieldCheck, color: '#2F7D4F', title: 'Originality', tag: 'Check yourself before submission', ar: 'فحص الأصالة' },
  { to: '/screening', icon: Filter, color: '#0F766E', title: 'Screening', tag: 'Active-learning review screening', ar: 'فرز المراجعات المنهجية' },
  { to: '/podcast', icon: Podcast, color: '#7C3AED', title: 'Podcast', tag: 'Two hosts discuss your papers', ar: 'بودكاست من أوراقك' },
  { to: '/proposal', icon: FilePenLine, color: '#B45309', title: 'Proposal', tag: 'Build, enhance, then start', ar: 'مقترح البحث' },
  { to: '/data', icon: Database, color: '#0369A1', title: 'Data', tag: 'Forms, entry, Excel & SPSS', ar: 'جمع البيانات' },
  { to: '/analysis', icon: BarChart3, color: '#BE185D', title: 'Analysis', tag: 'Plan, clean, advanced stats', ar: 'التحليل الإحصائي' },
  { to: '/publishing', icon: BookOpenCheck, color: '#15803D', title: 'Publishing', tag: 'Journals, APC, waivers, editing', ar: 'النشر العلمي' },
  { to: '/meta', icon: BarChart3, color: '#1D4ED8', title: 'Meta-analysis & SR', tag: 'Forest plot, PRISMA, RoB, GRADE', ar: 'التحليل التلوي' },
  { to: '/clinical', icon: Stethoscope, color: '#0E7490', title: 'Clinical Q&A', tag: 'Ask, get cited answers', ar: 'أسئلة سريرية' },
  { to: '/case-report', icon: FileText, color: '#9333EA', title: 'Case report', tag: 'Guided CARE draft', ar: 'تقرير حالة' },
  { to: '/pdf', icon: MessageCircleQuestion, color: '#B45309', title: 'Chat with PDF', tag: 'Upload a paper, ask it', ar: 'حاور ملف PDF' },
  { to: '/thesis', icon: GraduationCap, color: '#334155', title: 'Thesis formatter', tag: 'Chapters → Word document', ar: 'تنسيق الرسالة' },
  { to: '/child-health', icon: Stethoscope, color: '#DB2777', title: 'Child health tools', tag: 'WHO z-scores, MCH indicators', ar: 'صحة الطفل' },
  { to: '/verify', icon: ShieldCheck, color: '#166534', title: 'Verify references', tag: 'Five honest states + citation audit', ar: 'التحقق من المراجع' },
  { to: '/council', icon: Users, color: '#7A4A8C', title: 'Research council', tag: 'Four minds propose & critique', ar: 'مجلس البحث' },
  { to: '/portfolio', icon: Award, color: '#A6CE39', title: 'ORCID & portfolio', tag: 'Your research CV', ar: 'ملفك البحثي' },
  { to: '/gallery', icon: FileSearch, color: '#0E7490', title: 'Illustration gallery', tag: 'Research concepts as cards', ar: 'بطاقات تعليمية مصورة' },
  { to: '/learn', icon: GraduationCap, color: '#065F46', title: 'Learn research writing', tag: 'Open books & free courses', ar: 'تعلم الكتابة البحثية' },
  { to: '/evidence', icon: FileSearch, color: '#7C2D12', title: 'Claim → source', tag: 'Passages behind every claim', ar: 'الادعاء ومصدره' },
];


// Major modules grouped by the research journey, so Home reads as a map
// of the lifecycle instead of one long tile wall.
const GROUPS = [
  ['Find & read', 'البحث والقراءة', ['/literature', '/library', '/screening', '/clinical', '/pdf', '/podcast']],
  ['Analyse', 'التحليل', ['/proposal', '/data', '/analysis', '/meta', '/child-health']],
  ['Write & check', 'الكتابة والفحص', ['/citation', '/studio?tab=voice', '/studio?tab=analysis', '/studio?tab=originality', '/verify', '/evidence', '/thesis', '/case-report']],
  ['Publish & grow', 'النشر والتطور', ['/publishing', '/learn', '/gallery', '/council', '/portfolio']],
];

export default function Home() {
  const sharedText = new URLSearchParams(window.location.search).get('text')
    || new URLSearchParams(window.location.search).get('url') || '';
  const navigate = useNavigate();
  const [settings, setSettings] = useStore('settings', {});
  const [listening, setListening] = useState(false);
  const [library, setLibrary] = useStore('library', []);
  const [projects] = useStore('projects', []);
  const [refs] = useStore('refs', []);
  const [watches, setWatches] = useStore('watches', []);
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
  useEffect(() => {
    document.documentElement.dir = arabic ? 'rtl' : 'ltr';
    document.documentElement.lang = arabic ? 'ar' : 'en';
  }, [arabic]);

  const voiceAsk = () => {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) { navigate('/clinical'); return; }
    const recognition = new Recognition();
    recognition.lang = 'ar-EG';
    setListening(true);
    recognition.onresult = (event) => {
      sessionStorage.setItem('era:clinical-question', event.results[0][0].transcript);
      setListening(false);
      navigate('/clinical');
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognition.start();
  };

  const loadDemo = () => {
    const demo = [
      { id: 'demo-1', title: 'Oral zinc for treating diarrhoea in children (example)', authors: [{ family: 'Lazzerini', given: 'M' }, { family: 'Wanzira', given: 'H' }], year: 2016, journal: 'Cochrane Database of Systematic Reviews', abstract: 'Example entry: zinc supplementation may shorten diarrhoea duration in children over six months. Replace with your own saved papers.', doi: '', tags: ['example'], note: 'Demo project — delete anytime.', savedAt: Date.now() },
      { id: 'demo-2', title: 'Zinc supplementation in acute diarrhoea: a trial (example)', authors: [{ family: 'Example', given: 'A' }], year: 2021, journal: 'Example Journal of Paediatrics', abstract: 'Example entry showing how a saved paper looks in your library.', doi: '', tags: ['example'], note: '', savedAt: Date.now() },
    ];
    setLibrary([...demo, ...library.filter((p) => !String(p.id).startsWith('demo-'))]);
  };

  useEffect(() => {
    const current = getStore('watches', []);
    const stale = current.some((w) => Date.now() - (w.lastChecked || 0) > 20 * 3600 * 1000);
    if (stale) checkWatches();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="mx-auto min-h-screen max-w-2xl px-4 pb-28">
      <div className="pt-safe" />
      <div className="space-y-4 pt-4">
        {sharedText && (
          <p className="card text-sm font-semibold">
            Shared with Easy Research: <span className="break-all">{sharedText}</span>
            <span className="mt-2 flex gap-2">
              <a className="btn-soft" href="#/citation">Cite it</a>
              <a className="btn-ghost" href="#/literature">Search it</a>
            </span>
          </p>
        )}
        <section className="hero relative overflow-hidden rounded-[1.6rem] p-5 text-white shadow-lg">
          <div className="pointer-events-none absolute -end-10 -top-14 h-44 w-44 rounded-full bg-white/10" />
          <div className="pointer-events-none absolute -bottom-16 end-16 h-32 w-32 rounded-full bg-gold-400/20" />
          <div className="relative flex items-start gap-4">
            <img src="logo.png" alt="Easy Research logo"
              className="pop-in h-14 w-14 shrink-0 rounded-2xl ring-1 ring-white/25" />
            <div className="min-w-0 flex-1">
              <h1 className="text-[21px] font-extrabold leading-tight">Easy Research Assistant</h1>
              <p className="mt-0.5 text-sm text-white/80">Literature · citation · analysis · originality · human voice</p>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-xs font-bold ring-1 ring-white/20">
                  <BookMarked size={13} className="text-gold-300" /> {library.length} saved
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-xs font-bold ring-1 ring-white/20">
                  <Library size={13} className="text-gold-300" /> {projects.length} projects
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-xs font-bold ring-1 ring-white/20">
                  <Quote size={13} className="text-gold-300" /> {refs.length} references
                </span>
              </div>
            </div>
            <Link to="/settings" aria-label="Settings" className="relative shrink-0 rounded-full bg-white/10 p-2.5 ring-1 ring-white/20">
              <Settings size={19} />
            </Link>
          </div>
        </section>

        <section className="card">
          <p className="eyebrow">Research journey · رحلة البحث</p>
          <div className="mt-3 flex items-center justify-between">
            {[['1', 'Question', 'سؤال', '/wizard'], ['2', 'Literature', 'أدبيات', '/literature'],
              ['3', 'Analyse', 'تحليل', '/analysis'], ['4', 'Write', 'كتابة', '/studio'],
              ['5', 'Publish', 'نشر', '/publishing']].map(([num, en, ar, to], i, arr) => (
              <div key={num} className="flex flex-1 items-center last:flex-none">
                <Link to={to} className="flex flex-col items-center gap-1">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-800 text-sm font-extrabold text-gold-300 ring-2 ring-gold-400/50">{num}</span>
                  <span className="text-[11px] font-bold leading-none">{en}</span>
                  <span className="muted text-[11px] font-semibold leading-none">{ar}</span>
                </Link>
                {i < arr.length - 1 && <span className="mx-1 mb-6 h-0.5 flex-1 rounded bg-brand-100" />}
              </div>
            ))}
          </div>
        </section>

        {!hasKey() && (
          <Link to="/settings" className="flex items-center gap-3 rounded-[1.4rem] bg-gold-100 p-4 shadow-sm">
            <Sparkles className="shrink-0 text-gold-600" />
            <span className="flex-1 text-sm font-semibold text-slate-700">
              Add your Gemini key to switch on AI summaries, appraisal, review drafts and human-voice editing.
            </span>
            <ChevronRight size={18} className="flip-rtl shrink-0 text-slate-500" />
          </Link>
        )}

        <section className="grid grid-cols-2 gap-3">
          <button
            className={`card flex flex-col items-start gap-1 text-start ${listening ? 'voice-pulse ring-2 ring-red-400' : ''}`}
            onClick={voiceAsk}
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-red-50 text-red-600">
              <Mic size={24} />
            </span>
            <span className="text-[17px] font-extrabold">{listening ? 'أسمعك… تكلم' : 'اسأل سؤالك'}</span>
            <span className="muted text-[13px] font-semibold">Ask by voice, Arabic or English</span>
          </button>
          <Link to="/wizard" className="card flex flex-col items-start gap-1">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
              <Sparkles size={24} />
            </span>
            <span className="text-[17px] font-extrabold">ابدأ بحثي</span>
            <span className="muted text-[13px] font-semibold">Guided start, step by step</span>
          </Link>
        </section>

        <section className="flex flex-wrap gap-2">
          <button
            className="chip bg-slate-100 text-slate-700"
            onClick={() => setSettings({ ...settings, lang: arabic ? 'en' : 'ar' })}
          >
            {arabic ? 'English interface' : 'الواجهة بالعربي'}
          </button>
          {!library.some((p) => String(p.id).startsWith('demo-')) && (
            <button className="chip bg-slate-100 text-slate-700" onClick={loadDemo}>
              Load example project · مشروع تجريبي
            </button>
          )}
        </section>

        <div className="space-y-6">
          <h2 className="text-xl font-extrabold">{arabic ? 'وحدات البحث الرئيسية' : 'Major research modules'}</h2>
          {GROUPS.map(([en, ar, routes]) => (
            <section key={en}>
              <h3 className="eyebrow mb-2">{arabic ? ar : `${en} · ${ar}`}</h3>
              <div className="grid grid-cols-2 gap-3">
                {SECTIONS.filter((x) => routes.includes(x.to)).map(({ to, icon: Icon, color, title, tag, ar: arTitle }) => (
                  <Link key={to} to={to} className="relative rounded-2xl border border-[#E6DFD3] bg-white p-4 text-left shadow-sm transition active:scale-[0.98]">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl" style={{ background: `${color}1F`, color }}>
                      <Icon size={22} />
                    </div>
                    <p className="mt-2.5 text-[15px] font-extrabold leading-tight">
                      {arabic ? arTitle : title}
                      {!['/literature', '/library', '/citation', '/screening', '/analysis'].includes(to) && !to.startsWith('/studio') && (
                        <span className="ms-1.5 rounded-full bg-[#FBF0DE] px-1.5 py-0.5 align-middle text-[10px] font-extrabold text-[#8F4A12]">BETA</span>
                      )}
                    </p>
                    <p className="muted mt-0.5 text-[12.5px] leading-snug">{tag}</p>
                  </Link>
                ))}
              </div>
            </section>
          ))}
        </div>

        {watches.length > 0 && (
          <section className="card space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-lg font-extrabold">
                <BellRing size={20} className="text-brand-700" /> Watched searches ({watches.length})
              </h2>
              <button className="btn-soft min-h-[38px] px-3 text-sm" disabled={checking} onClick={checkWatches}>
                {checking ? <Loader2 size={15} className="animate-spin" /> : null} Check now
              </button>
            </div>
            {watches.map((w) => (
              <div key={w.id} className="flex items-center gap-2 text-sm">
                <p className="min-w-0 flex-1 truncate font-semibold">{w.query}</p>
                <button
                  className="shrink-0 font-bold text-red-500"
                  onClick={() => setWatches(watches.filter((x) => x.id !== w.id))}
                >
                  Stop
                </button>
              </div>
            ))}
            {fresh.length > 0 && (
              <div className="space-y-3">
                <p className="eyebrow">{fresh.length} new paper{fresh.length === 1 ? '' : 's'} since last check</p>
                {fresh.slice(0, 6).map(({ paper, query }) => (
                  <div key={paper.id} className="space-y-1">
                    <p className="px-1 text-[13px] font-bold text-slate-500">from “{query}”</p>
                    <PaperCard paper={paper} saved={library.some((p) => p.id === paper.id)} hideRelated />
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        <section className="card">
          <p className="eyebrow">The ground rule</p>
          <p className="mt-1.5 flex gap-2 text-sm leading-relaxed text-slate-600">
            <BookOpenCheck size={18} className="mt-0.5 shrink-0 text-brand-600" />
            This assistant only cites papers it actually fetched, and only claims what their abstracts state.
            No invented references, no invented numbers — the failure mode of general chatbots, designed out.
          </p>
        </section>
      </div>
    </div>
  );
}
