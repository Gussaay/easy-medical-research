import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, ClipboardPaste, FileUp, Lightbulb, Loader2, ShieldCheck } from 'lucide-react';
import Logo from '../components/Logo.jsx';
import { ErrorNote } from '../components/ui.jsx';
import { getStore, setStore, useStore } from '../lib/store.js';
import { createProject, deleteProject } from '../lib/projects.js';
import { readManuscriptFile } from '../lib/manuscript.js';
import { firstFix, paperScore } from '../lib/nudge.js';
import { takeManuscript } from '../components/ManuscriptStart.jsx';

const TONE = {
  good: { ring: '#14786C', chip: 'bg-emerald-50 text-emerald-900 dark:bg-emerald-900/30 dark:text-emerald-100' },
  fair: { ring: '#E9A23B', chip: 'bg-amber-50 text-amber-950 dark:bg-amber-900/30 dark:text-amber-100' },
  low: { ring: '#C2410C', chip: 'bg-orange-50 text-orange-950 dark:bg-orange-900/30 dark:text-orange-100' },
};

/** The score as a ring, with the number in the middle. */
function ScoreRing({ score, band, label }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative mx-auto h-[150px] w-[150px]" role="img" aria-label={`${score} / 100, ${label}`}>
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
        <circle cx="60" cy="60" r={r} fill="none" stroke="currentColor" strokeOpacity="0.12" strokeWidth="10" />
        <circle cx="60" cy="60" r={r} fill="none" stroke={TONE[band].ring} strokeWidth="10" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - score / 100)} style={{ transition: 'stroke-dashoffset 900ms ease-out' }} />
      </svg>
      <span className="absolute inset-0 grid place-items-center">
        <span className="text-center">
          <span className="block text-[40px] font-bold leading-none" dir="ltr">{score}</span>
          <span className="muted block text-[12px]">/ 100</span>
        </span>
      </span>
    </div>
  );
}

// The first minute in the app, in Arabic unless the researcher switches:
// upload a paper, get one score, and see one clear next step.
export default function Welcome() {
  const navigate = useNavigate();
  const [settings] = useStore('settings', {});
  const arabic = settings.lang !== 'en';
  const L = (en, ar) => (arabic ? ar : en);
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState('');
  const [result, setResult] = useState(null); // { project, analysis }

  // Arabic first: a newcomer sees Arabic until they pick English.
  useEffect(() => {
    if (!getStore('settings', {}).lang) setStore('settings', { ...getStore('settings', {}), lang: 'ar' });
  }, []);
  const setLang = (lang) => setStore('settings', { ...getStore('settings', {}), lang });
  const finish = () => setStore('settings', { ...getStore('settings', {}), onboarded: true });

  const read = async (name, getText) => {
    setBusy(true); setError('');
    let project = null;
    try {
      const text = await getText();
      const title = String(name || '').replace(/\.(pdf|docx|txt|md)$/i, '').trim();
      project = createProject(title || L('My paper', 'ورقتي'), 'enhance');
      const analysis = takeManuscript(project, name, text, L);
      const named = analysis.facts?.title;
      if (named && named.length > 8) {
        setStore('projects', getStore('projects', []).map((p) => (p.id === project.id ? { ...p, name: named.slice(0, 120) } : p)));
      }
      finish();
      setResult({ project, analysis });
    } catch (e) {
      if (project) deleteProject(project.id);
      setError(e.message || String(e));
    } finally { setBusy(false); }
  };

  const onFile = (file) => { if (file) read(file.name, () => readManuscriptFile(file)); };
  const score = result ? paperScore(result.analysis) : null;
  const fix = result ? firstFix(result.analysis.gaps || []) : null;
  const a = result?.analysis;

  return (
    <div className="min-h-screen pb-10">
      <header className="hero pt-safe">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-3 px-4 pb-4 pt-4">
          <span className="flex items-center gap-2.5">
            <Logo size={36} variant="light" title={L('Easy Research Assistant', 'مساعد البحث السهل')} />
            <span className="text-[16px] font-semibold">{L('Easy Research Assistant', 'مساعد البحث السهل')}</span>
          </span>
          <button type="button" onClick={() => setLang(arabic ? 'en' : 'ar')} className="min-h-[40px] rounded-full bg-white/10 px-3.5 text-[14px] font-semibold ring-1 ring-white/25">
            {arabic ? 'English' : 'العربية'}
          </button>
        </div>
      </header>
      <span className="er-band" aria-hidden="true" />

      <main className="mx-auto max-w-xl space-y-5 px-4 pt-6" aria-live="polite">
        <ol className="flex items-center justify-center gap-2 text-[12px] font-semibold" aria-label={L('Three steps', 'ثلاث خطوات')}>
          {[L('Upload', 'ارفع'), L('Your score', 'درجتك'), L('Your next step', 'خطوتك التالية')].map((t, i) => {
            const at = result ? 2 : busy ? 1 : 0;
            return (
              <li key={t} className="flex items-center gap-2">
                {i > 0 && <span className="h-px w-5 bg-line" aria-hidden="true" />}
                <span className={`rounded-full px-2.5 py-1 ${i <= at ? 'bg-brand-100 text-brand-800' : 'muted'}`}>{i + 1}. {t}</span>
              </li>
            );
          })}
        </ol>

        {!result && (
          <>
            <div className="space-y-2 text-center">
              <h1 className="text-[24px] font-bold leading-9">{L('Upload your paper. Get a score in under a minute.', 'ارفع ورقتك، وخذ تقييمًا في أقل من دقيقة')}</h1>
              <p className="muted text-[15px] leading-6">{L('A proposal, a thesis or a manuscript. We read it and give you one score and one step to start with.', 'مقترح أو رسالة أو مخطوطة. نقرؤها ونعطيك درجة واحدة وخطوة واحدة تبدأ بها.')}</p>
            </div>
            <div className="rounded-[20px] border border-line bg-card p-4 shadow-card">
              <input ref={input} type="file" accept=".pdf,.docx,.txt,.md,application/pdf" className="hidden"
                onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
              <button type="button" disabled={busy} onClick={() => input.current?.click()} className="btn-primary flex min-h-[60px] w-full items-center justify-center gap-2 text-[17px]">
                {busy ? <Loader2 size={22} className="animate-spin" aria-hidden="true" /> : <FileUp size={22} aria-hidden="true" />}
                {busy ? L('Reading your paper…', 'أقرأ ورقتك…') : L('Upload PDF or Word file', 'ارفع ملف PDF أو Word')}
              </button>
              {pasting ? (
                <div className="mt-3 space-y-2">
                  <textarea className="input min-h-[150px] w-full" dir="auto" value={pasted} onChange={(e) => setPasted(e.target.value)}
                    placeholder={L('Paste the whole document, with its reference list', 'الصق المستند كاملًا مع قائمة المراجع')} />
                  <button type="button" disabled={busy || !pasted.trim()} onClick={() => read(L('Pasted text', 'نص ملصوق'), () => pasted)} className="btn-soft min-h-[48px] w-full">
                    {L('Read this text', 'اقرأ هذا النص')}
                  </button>
                </div>
              ) : (
                <button type="button" onClick={() => setPasting(true)} className="btn-ghost mx-auto mt-2 flex min-h-[44px] px-3 text-[14px]">
                  <ClipboardPaste size={16} aria-hidden="true" /> {L('Paste text instead', 'الصق النص بدلًا من ذلك')}
                </button>
              )}
              <p className="muted mt-2 flex items-start justify-center gap-1.5 text-center text-[12px] leading-5">
                <ShieldCheck size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                {L('Read on this device. Your text is not sent anywhere for the score.', 'تُقرأ على جهازك. لا يُرسل نصك إلى أي مكان لحساب الدرجة.')}
              </p>
              <ErrorNote error={error} />
            </div>
            <div className="flex flex-col items-center gap-1">
              <button type="button" onClick={() => { finish(); navigate('/project/new?path=develop', { replace: true }); }} className="btn-ghost min-h-[44px] px-3 text-[15px] font-semibold">
                <Lightbulb size={17} aria-hidden="true" /> {L('No paper yet? Start from an idea', 'ليس لديك ورقة بعد؟ ابدأ من فكرة')}
              </button>
              <button type="button" onClick={() => { finish(); navigate('/', { replace: true }); }} className="muted min-h-[40px] px-3 text-[13px] underline">
                {L('Skip for now', 'تخطَّ الآن')}
              </button>
            </div>
          </>
        )}

        {result && score && (
          <>
            <section className="rounded-[20px] border border-line bg-card p-5 text-center shadow-card">
              <p className="muted text-[13px] font-semibold">{L('Your paper\'s score', 'درجة ورقتك')}</p>
              <p className="mt-0.5 truncate text-[15px] font-semibold" dir="auto">{a.facts?.title || result.project.name}</p>
              <div className="mt-3"><ScoreRing score={score.score} band={score.band} label={L(score.en, score.ar)} /></div>
              <span className={`mt-3 inline-block rounded-full px-3 py-1 text-[14px] font-semibold ${TONE[score.band].chip}`}>{L(score.en, score.ar)}</span>
              <p className="muted mt-3 text-[13px] leading-5">
                {L(
                  `${a.readiness.passed} of ${a.readiness.total} parts a reviewer looks for are there · ${a.references.length} references found${a.design ? ` · ${a.design.en}` : ''}`,
                  `${a.readiness.passed} من ${a.readiness.total} أجزاء يبحث عنها المراجع موجودة · ${a.references.length} مرجعًا${a.design ? ` · ${a.design.ar}` : ''}`,
                )}
              </p>
            </section>

            <section className="rounded-[20px] border-2 border-brand-700/40 bg-card p-4 shadow-card">
              <p className="text-[12px] font-semibold uppercase tracking-wide text-brand-800">{L('Your one next step', 'خطوتك التالية')}</p>
              <p className="mt-1 text-[17px] font-semibold leading-7">
                {fix ? L(fix.en, fix.ar || fix.en) : L('Check your references against the published record.', 'افحص مراجعك مقابل السجل المنشور.')}
              </p>
              <button type="button" onClick={() => navigate(`/project/${result.project.id}?open=${fix?.panel || 'references'}`, { replace: true })}
                className="btn-primary mt-3 flex min-h-[54px] w-full items-center justify-center gap-2 text-[16px]">
                {L('Start with this', 'ابدأ بهذا')} <ArrowRight size={18} className="flip-rtl" aria-hidden="true" />
              </button>
              <p className="muted mt-2 text-center text-[12px] leading-5">{L('Your references are being checked in the background meanwhile.', 'في الأثناء تُفحص مراجعك في الخلفية.')}</p>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
