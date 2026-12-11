import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import {
  ArrowRight, BellRing, CircleDashed, Plus, BookOpenCheck, ChevronRight, FolderPlus, Languages, Loader2, Mic, Moon, Settings,
  Sparkles, Sun, SunMoon,
} from 'lucide-react';
import Logo from '../components/Logo.jsx';
import { useNavigate } from 'react-router-dom';
import { getStore, setStore, useStore } from '../lib/store.js';
import { hasKey } from '../lib/ai.js';
import { searchPubMed, searchSemanticScholar } from '../lib/sources.js';
import { PaperCard } from '../components/ui.jsx';
import { MODULES } from '../lib/modules.js';
import { PATHWAYS, pathwayById, routeFor } from '../lib/pathways.js';
import { migratePathwayProgress } from '../lib/projects.js';

export default function Home() {
  const sharedText = new URLSearchParams(window.location.search).get('text')
    || new URLSearchParams(window.location.search).get('url') || '';
  const navigate = useNavigate();
  const [settings, setSettings] = useStore('settings', {});
  const [listening, setListening] = useState(false);
  const [library, setLibrary] = useStore('library', []);
  const [watches, setWatches] = useStore('watches', []);
  const [projects] = useStore('projects', []);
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
    if (!Recognition) { navigate('/clinical'); return; }
    const recognition = new Recognition();
    recognition.lang = arabic ? 'ar-EG' : 'en-GB';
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
    try { sessionStorage.removeItem('era:from'); } catch { /* storage blocked */ }
    migratePathwayProgress();
    const current = getStore('watches', []);
    const stale = current.some((w) => Date.now() - (w.lastChecked || 0) > 20 * 3600 * 1000);
    if (stale) checkWatches();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const theme = settings.theme || 'system';
  const nextTheme = { system: 'light', light: 'dark', dark: 'system' }[theme] || 'light';
  const themeLabel = arabic
    ? { system: 'المظهر: حسب الجهاز', light: 'المظهر: فاتح', dark: 'المظهر: داكن' }[theme]
    : { system: 'Theme: follow phone', light: 'Theme: light', dark: 'Theme: dark' }[theme];
  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : SunMoon;


  const journey = MODULES.filter((m) => m.id !== 'learning');
  const learning = MODULES.find((m) => m.id === 'learning');
  const LearnIcon = learning.icon;

  return (
    <div className="min-h-screen pb-28">
      <header className="hero pt-safe">
        <div className="mx-auto max-w-2xl space-y-5 px-4 pb-6 pt-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <Logo size={44} variant="light" title={L('Easy Research Assistant', 'مساعد البحث السهل')} />
              <div className="min-w-0">
                <p className="text-[13px] leading-5 text-white/80">
                  {L('Welcome to', 'مرحبًا بك في')}
                </p>
                <h1 className="truncate text-[19px] font-semibold leading-7">{L('Easy Research Assistant', 'مساعد البحث السهل')}</h1>
              </div>
            </div>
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
        </div>
      </header>
      <span className="er-band" aria-hidden="true" />

      <div className="mx-auto max-w-2xl space-y-6 px-4 pt-6">
        {sharedText && (
          <p className="card text-sm font-medium">
            {L('Shared with you:', 'تمت مشاركته معك:')} <span className="break-all">{sharedText}</span>
            <span className="mt-2 flex gap-2">
              <a className="btn-soft" href="#/citation">{L('Cite it', 'استشهد به')}</a>
              <a className="btn-ghost" href="#/literature">{L('Search it', 'ابحث عنه')}</a>
            </span>
          </p>
        )}

        {!hasKey() && (
          <Link to="/settings" className="er-banner er-banner-warning">
            <Sparkles aria-hidden="true" />
            <span className="flex-1">
              {L('Add your Gemini key in Settings to switch on the AI tools.', 'أضف مفتاح Gemini في الإعدادات لتشغيل أدوات الذكاء الاصطناعي.')}
            </span>
            <ChevronRight size={18} className="flip-rtl shrink-0" />
          </Link>
        )}

        <section aria-labelledby="projects-title" className="space-y-4">
          <div className="flex items-end justify-between gap-3">
            <div className="min-w-0">
              <h2 id="projects-title" className="text-[19px] font-semibold leading-[30px]">{L('Your projects', 'مشاريعك')}</h2>
              <p className="muted text-[14px] leading-[22px]">
                {projects.length
                  ? L('Each project follows one pathway. Open one to carry on where you stopped.', 'كل مشروع يتبع مسارًا واحدًا. افتح مشروعًا لتكمل من حيث توقفت.')
                  : L('Start a project on the pathway that fits where you are.', 'ابدأ مشروعًا على المسار الذي يناسب ما وصلت إليه.')}
              </p>
            </div>
            {projects.length > 0 && (
              <Link to="/project/new" className="btn-primary min-h-[44px] shrink-0 px-4 text-[15px]">
                <Plus size={18} aria-hidden="true" /> {L('New project', 'مشروع جديد')}
              </Link>
            )}
          </div>

          {PATHWAYS.map((p) => {
            const Icon = p.icon;
            const mine = projects.filter((x) => x.pathway === p.id).sort((a, b) => (b.updated || 0) - (a.updated || 0));
            return (
              <div key={p.id} className={`mod-${p.tone} overflow-hidden rounded-[20px] border border-line bg-card shadow-card`}>
                <div className="mod-soft flex items-center gap-3 px-4 py-3">
                  <span className="mod-solid grid h-10 w-10 shrink-0 place-items-center rounded-[12px]"><Icon size={20} aria-hidden="true" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[16px] font-semibold leading-6">{L(p.title, p.ar)}</span>
                    <span className="block text-[13px] leading-5 opacity-80">{L(p.tag, p.tagAr)}</span>
                  </span>
                  {mine.length > 0 && (
                    <span className="mod-solid grid h-7 min-w-7 place-items-center rounded-full px-2 text-[13px] font-semibold tabular">{mine.length}</span>
                  )}
                </div>
                <ul>
                  {mine.map((x) => {
                    const route = x.guide?.start ? routeFor(p, x.guide.start) : [];
                    const at = x.guide?.index ?? 0;
                    const step = route[at];
                    const status = !route.length
                      ? L('Not started: tell the guide where you are', 'لم يبدأ: أخبر المرشد أين أنت')
                      : !step
                        ? L('All steps covered', 'اكتملت كل الخطوات')
                        : L(`Step ${at + 1} of ${route.length}: ${step.en}`, `الخطوة ${at + 1} من ${route.length}: ${step.ar}`);
                    const pct = route.length ? Math.round((Math.min(at, route.length) / route.length) * 100) : 0;
                    return (
                      <li key={x.id} className="border-t border-line">
                        <Link to={`/project/${x.id}`} className="flex min-h-[68px] items-center gap-3 px-4 py-3 hover:bg-surface-wash">
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[16px] font-semibold leading-6" dir="auto">{x.name}</span>
                            <span className="muted block truncate text-[13px] leading-5">{status}</span>
                            <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-[rgb(var(--mod-solid)/0.15)]">
                              <span className="mod-rule block h-full rounded-full" style={{ width: `${pct}%` }} />
                            </span>
                          </span>
                          <ChevronRight size={20} className="flip-rtl shrink-0 text-slate-400" aria-hidden="true" />
                        </Link>
                      </li>
                    );
                  })}
                  <li className="border-t border-line">
                    <Link to={`/project/new?path=${p.id}`} className="mod-ink flex min-h-[52px] items-center gap-2 px-4 text-[15px] font-semibold hover:bg-surface-wash">
                      <Plus size={18} aria-hidden="true" />
                      {mine.length ? L('Add a project here', 'أضف مشروعًا هنا') : L('Start a project here', 'ابدأ مشروعًا هنا')}
                    </Link>
                  </li>
                </ul>
              </div>
            );
          })}

          {projects.some((x) => !pathwayById(x.pathway)) && (
            <div className="overflow-hidden rounded-[20px] border border-dashed border-line-strong bg-card">
              <p className="flex items-center gap-2 px-4 pt-3 text-[15px] font-semibold">
                <CircleDashed size={18} aria-hidden="true" /> {L('Not on a pathway yet', 'لم تُربط بمسار بعد')}
              </p>
              <ul>
                {projects.filter((x) => !pathwayById(x.pathway)).map((x) => (
                  <li key={x.id}>
                    <Link to={`/project/${x.id}`} className="flex min-h-[52px] items-center gap-3 px-4 py-2 hover:bg-surface-wash">
                      <span className="min-w-0 flex-1 truncate text-[15px] font-medium" dir="auto">{x.name}</span>
                      <span className="muted shrink-0 text-[13px]">{L('Choose a pathway', 'اختر مسارًا')}</span>
                      <ChevronRight size={18} className="flip-rtl shrink-0 text-slate-400" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section aria-labelledby="modules-title" className="space-y-3">
          <div>
            <h2 id="modules-title" className="text-[19px] font-semibold leading-[30px]">
              {L('All tools by module', 'كل الأدوات حسب الوحدة')}
            </h2>
            <p className="muted text-[14px] leading-[22px]">
              {L('Every tool, when you just need one of them.', 'كل الأدوات، عندما تحتاج إحداها فقط.')}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {journey.map((m) => {
              const Icon = m.icon;
              return (
                <Link key={m.id} to={`/module/${m.id}`} className={`mod-${m.id} mod-tile`}>
                  <span className="flex items-start justify-between gap-2">
                    <span className="mod-solid grid h-11 w-11 place-items-center rounded-[14px]">
                      <Icon size={22} aria-hidden="true" />
                    </span>
                    <span className="mod-soft grid h-7 min-w-7 place-items-center rounded-full px-2 text-[13px] font-semibold tabular" aria-hidden="true">
                      {m.step}
                    </span>
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[16px] font-semibold leading-6">{L(m.title, m.ar)}</span>
                    <span className="muted mt-0.5 block text-[13px] leading-5">{L(m.tag, m.tagAr)}</span>
                  </span>
                  <span className="mod-ink mt-auto text-[13px] font-medium leading-5">
                    {L(`${m.components.length} tools`, `${m.components.length} أدوات`)}
                  </span>
                </Link>
              );
            })}
          </div>

          <Link to={`/module/${learning.id}`} className={`mod-${learning.id} mod-tile !min-h-0 !flex-row items-center`}>
            <span className="mod-solid grid h-11 w-11 shrink-0 place-items-center rounded-[14px]">
              <LearnIcon size={22} aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[16px] font-semibold leading-6">{L(learning.title, learning.ar)}</span>
              <span className="muted block text-[13px] leading-5">
                {L(`${learning.tag}, alongside every step`, `${learning.tagAr}، مع كل خطوة`)}
              </span>
            </span>
            <ChevronRight size={20} className="flip-rtl shrink-0 text-slate-400" aria-hidden="true" />
          </Link>
        </section>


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

        <footer className="space-y-3 border-t border-line pt-5">
          <div className="flex flex-wrap gap-2">
            <button className="chip" onClick={() => setSettings({ ...settings, lang: arabic ? 'en' : 'ar' })}>
              <Languages size={16} /> {L('Switch to Arabic', 'التبديل إلى الإنجليزية')}
            </button>
            <button className="chip" onClick={() => setSettings({ ...settings, theme: nextTheme })} aria-label={themeLabel}>
              <ThemeIcon size={16} /> {themeLabel}
            </button>
            {!library.some((p) => String(p.id).startsWith('demo-')) && (
              <button className="chip" onClick={loadDemo}>
                <FolderPlus size={16} /> {L('Load an example project', 'حمّل مشروعًا تجريبيًا')}
              </button>
            )}
          </div>
          <p className="muted flex gap-2 text-[13px] leading-5">
            <BookOpenCheck size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            {L('Only real papers it fetched, and only what their abstracts state. No invented references or numbers.',
              'لا يستشهد إلا بأوراق حقيقية جلبها، ولا يذكر إلا ما في ملخصاتها. لا مراجع ولا أرقام مختلقة.')}
          </p>
        </footer>
      </div>
    </div>
  );
}
