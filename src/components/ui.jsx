import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { moduleForPath } from '../lib/modules.js';
import { projectForPath } from '../lib/projects.js';
import { AlertTriangle, BookMarked, Check, ChevronLeft, Copy, ExternalLink, FileDown, FileText, Loader2, Network, Sparkles, Square, Volume2 } from 'lucide-react';
import { formatReference } from '../lib/citations.js';
import { getStore, setStore, uid, useStore } from '../lib/store.js';
import { summarizePaper } from '../lib/ai.js';
import { checkRetractionsAndAccess, europePmcFullText, relatedPapers } from '../lib/sources.js';

export function Page({ title, subtitle, back, action, children }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [settings] = useStore('settings', {});
  // Every tool page leads back to the module it was opened from (or Home).
  // A tool opened from a project leads back to that project instead.
  const guide = back ? null : projectForPath(location.pathname, location.search);
  const home = guide ? null : moduleForPath(location.pathname, location.search);
  const target = back ?? (location.pathname === '/' ? null : guide ? `/project/${guide.project.id}` : home ? `/module/${home.id}` : '/');
  const backLabel = guide
    ? (settings.lang === 'ar' ? `رجوع إلى ${guide.project.name}` : `Back to ${guide.project.name}`)
    : home
      ? (settings.lang === 'ar' ? `رجوع إلى ${home.ar}` : `Back to ${home.title}`)
      : (settings.lang === 'ar' ? 'رجوع' : 'Back');
  return (
    <div className="mx-auto min-h-screen max-w-2xl pb-28">
      <header className="pt-safe sticky top-0 z-20 border-b border-line/70 bg-paper/95 backdrop-blur">
        <div className="flex min-h-[60px] items-center gap-2 px-4">
          {target && (
            <button
              onClick={() => (typeof target === 'string' ? navigate(target) : navigate(-1))}
              aria-label={backLabel}
              title={backLabel}
              className="-ms-2 flex h-12 w-12 items-center justify-center rounded-full text-brand-800 hover:bg-brand-100"
            >
              <ChevronLeft className="flip-rtl" />
            </button>
          )}
          <div className="min-w-0 flex-1">
            {(guide || home) && !back && (
              <p className="truncate text-[12px] font-medium leading-4 text-brand-800">
                {guide
                  ? guide.project.name
                  : (settings.lang === 'ar' ? home.ar : home.title)}
              </p>
            )}
            <h1 className="truncate text-[19px] font-semibold leading-[30px]">{title}</h1>
            {subtitle && <p className="muted truncate text-sm">{subtitle}</p>}
          </div>
          {action}
        </div>
      </header>
      <main className="space-y-4 px-4 pt-4">{children}</main>
    </div>
  );
}

export function CopyButton({ text, label = 'Copy', className = 'btn-soft' }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className={`${className} min-h-[40px] px-3 text-sm`}
      onClick={async () => {
        try { await navigator.clipboard.writeText(text); } catch { /* clipboard blocked */ }
        setDone(true);
        setTimeout(() => setDone(false), 1600);
      }}
    >
      {done ? <Check size={16} /> : <Copy size={16} />} {done ? 'Copied' : label}
    </button>
  );
}

/** Read text aloud with the device voice — listen to your literature. */
export function ListenButton({ text, label = 'Listen' }) {
  const [speaking, setSpeaking] = useState(false);
  const toggle = () => {
    if (speaking) { speechSynthesis.cancel(); setSpeaking(false); return; }
    const clean = String(text).replace(/\*\*/g, '').replace(/[#>|]/g, ' ');
    const utterance = new SpeechSynthesisUtterance(clean.slice(0, 6000));
    utterance.lang = /[\u0600-\u06FF]/.test(clean) ? 'ar-SA' : 'en-US';
    utterance.rate = 0.98;
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    speechSynthesis.cancel();
    speechSynthesis.speak(utterance);
    setSpeaking(true);
  };
  return (
    <button className="btn-soft min-h-[40px] px-3 text-sm" onClick={toggle}>
      {speaking ? <Square size={15} /> : <Volume2 size={16} />} {speaking ? 'Stop' : label}
    </button>
  );
}

export function Spinner({ label = 'Working…' }) {
  return (
    <p className="muted flex items-center gap-2 py-3 text-sm font-semibold">
      <Loader2 size={18} className="animate-spin" /> {label}
    </p>
  );
}

export function ErrorNote({ error }) {
  if (!error) return null;
  return (
    <p role="alert" className="er-banner er-banner-danger">
      <AlertTriangle aria-hidden="true" /> <span>{error}</span>
    </p>
  );
}

/** Light markdown: **bold** only, everything else plain. */
export function AiText({ text }) {
  const parts = String(text).split(/(\*\*[^*]+\*\*)/g);
  return (
    <div className="ai-text">
      {parts.map((part, i) =>
        part.startsWith('**') && part.endsWith('**')
          ? <strong key={i}>{part.slice(2, -2)}</strong>
          : <span key={i}>{part}</span>,
      )}
    </div>
  );
}

export function authorLine(paper) {
  const names = (paper.authors || []).map((a) => `${a.given} ${a.family}`.trim());
  if (!names.length) return 'Authors not listed';
  return names.length > 4 ? `${names.slice(0, 4).join(', ')} et al.` : names.join(', ');
}

/** Save a paper into the library (first project, or unfiled). */
export function saveToLibrary(paper, projectId = null) {
  const library = getStore('library', []);
  if (library.some((p) => p.id === paper.id)) return false;
  setStore('library', [{ ...paper, projectId, savedAt: Date.now() }, ...library]);
  return true;
}

export function PaperCard({ paper, saved, onSaved, hideRelated, children }) {
  const [open, setOpen] = useState(false);
  const [summary, setSummary] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [justSaved, setJustSaved] = useState(false);
  const [related, setRelated] = useState(null);
  const [access, setAccess] = useState(paper.oaPdf || paper.retracted ? { retracted: paper.retracted, oaPdf: paper.oaPdf } : null);
  const [fullText, setFullText] = useState(paper.fullText || '');
  const [accessBusy, setAccessBusy] = useState('');
  const [relatedBusy, setRelatedBusy] = useState(false);
  const [settings] = useStore('settings', {});
  const style = settings.style || 'apa';
  const isSaved = saved || justSaved;

  const runSummary = async () => {
    setBusy(true); setError('');
    try { setSummary(await summarizePaper(paper)); }
    catch (e) { setError(e.message); }
    setBusy(false);
  };

  return (
    <article className="card animate-rise">
      <div className="flex items-start justify-between gap-2">
        <p className="eyebrow">
          {paper.journal || paper.source}{paper.year ? ` · ${paper.year}` : ''}
          {paper.citations != null ? ` · cited ${paper.citations}×` : ''}
        </p>
        {paper.url && (
          <a href={paper.url} target="_blank" rel="noreferrer" aria-label="Open source" className="shrink-0 text-brand-600">
            <ExternalLink size={17} />
          </a>
        )}
      </div>
      {(access?.retracted || paper.retracted) && (
        <p className="mt-2 flex items-center gap-1.5 rounded-xl bg-red-50 px-3 py-2 text-sm font-extrabold text-red-700">
          <AlertTriangle size={16} /> RETRACTED — do not cite this paper. Check Retraction Watch for the notice.
        </p>
      )}
      <h3 className="mt-1 text-[17px] font-extrabold leading-snug">{paper.title}</h3>
      <p className="muted mt-0.5 text-sm">{authorLine(paper)}</p>

      {paper.abstract && (
        <>
          <p className={`mt-2 text-sm leading-relaxed text-slate-600 ${open ? '' : 'line-clamp-3'}`}>{paper.abstract}</p>
          <button className="mt-1 text-sm font-bold text-brand-700" onClick={() => setOpen(!open)}>
            {open ? 'Show less' : 'Read abstract'}
          </button>
        </>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          className={isSaved ? 'btn-soft min-h-[40px] px-3 text-sm' : 'btn-primary min-h-[40px] px-3 text-sm'}
          disabled={isSaved}
          onClick={() => { if (saveToLibrary(paper)) { setJustSaved(true); onSaved?.(); } }}
        >
          {isSaved ? <Check size={16} /> : <BookMarked size={16} />} {isSaved ? 'In library' : 'Save'}
        </button>
        <CopyButton text={formatReference(paper, style)} label="Cite" />
        <button className="btn-soft min-h-[40px] px-3 text-sm" onClick={runSummary} disabled={busy}>
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />} AI summary
        </button>
        {!hideRelated && (
          <button
            className="btn-soft min-h-[40px] px-3 text-sm"
            disabled={relatedBusy}
            onClick={async () => {
              if (related) { setRelated(null); return; }
              setRelatedBusy(true); setError('');
              try { setRelated(await relatedPapers(paper)); }
              catch (e) { setError(e.message); }
              setRelatedBusy(false);
            }}
          >
            {relatedBusy ? <Loader2 size={16} className="animate-spin" /> : <Network size={16} />}
            {related ? 'Hide related' : 'Related papers'}
          </button>
        )}
        {paper.doi && !access && (
          <button
            className="btn-soft min-h-[40px] px-3 text-sm"
            disabled={Boolean(accessBusy)}
            onClick={async () => {
              setAccessBusy('access'); setError('');
              const found = await checkRetractionsAndAccess([paper]);
              setAccess(found.get(paper.doi.toLowerCase()) || { retracted: false, oaPdf: '' });
              setAccessBusy('');
            }}
          >
            {accessBusy === 'access' ? <Loader2 size={16} className="animate-spin" /> : <FileDown size={16} />}
            Free PDF?
          </button>
        )}
        {access?.oaPdf && (
          <a className="btn-soft min-h-[40px] px-3 text-sm" href={access.oaPdf} target="_blank" rel="noreferrer">
            <FileDown size={16} /> Free legal PDF
          </a>
        )}
        {access && !access.oaPdf && !access.retracted && (
          <span className="muted self-center text-[13px] font-semibold">No free copy found · not retracted</span>
        )}
        {(paper.pmid || paper.doi) && !fullText && (
          <button
            className="btn-soft min-h-[40px] px-3 text-sm"
            disabled={Boolean(accessBusy)}
            onClick={async () => {
              setAccessBusy('full'); setError('');
              try {
                const text = await europePmcFullText(paper);
                if (text) setFullText(text);
                else setError('No open-access full text in Europe PMC for this paper — the abstract is what we can lawfully use.');
              } catch { setError('Europe PMC could not be reached.'); }
              setAccessBusy('');
            }}
          >
            {accessBusy === 'full' ? <Loader2 size={16} className="animate-spin" /> : <FileText size={16} />}
            Full text
          </button>
        )}
        {children}
      </div>
      {fullText && (
        <div className="mt-3 rounded-2xl bg-brand-50/60 p-3.5">
          <p className="eyebrow">Open-access full text (Europe PMC) · {fullText.split(/\s+/).length.toLocaleString()} words</p>
          <p className="mt-1.5 max-h-64 overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{fullText}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <CopyButton text={fullText} label="Copy full text" />
            <ListenButton text={fullText} label="Listen" />
          </div>
        </div>
      )}

      <ErrorNote error={error} />
      {related && (
        <div className="mt-3 space-y-3 rounded-2xl bg-brand-50/60 p-3">
          <p className="eyebrow">Around this paper — the studies keyword search misses</p>
          {!related.length && <p className="muted text-sm font-semibold">No related papers traced for this one.</p>}
          {related.map((r) => (
            <PaperCard key={r.id} paper={r} hideRelated />
          ))}
        </div>
      )}
      {summary && (
        <div className="mt-3 rounded-2xl bg-brand-50 p-3.5">
          <AiText text={summary} />
          <div className="mt-2"><CopyButton text={summary} label="Copy summary" /></div>
        </div>
      )}
    </article>
  );
}

export function NeedKeyNote() {
  const [settings] = useStore('settings', {});
  if (settings.lang === 'ar') {
    return (
      <p className="rounded-2xl bg-gold-100 p-3.5 text-sm font-semibold text-slate-700">
        تعمل أدوات الذكاء الاصطناعي بمفتاح Gemini الخاص بك.{' '}
        <Link to="/settings" className="font-extrabold text-brand-800 underline">أضفه في الإعدادات</Link>. البحث والاستشهاد يعملان بدونه.
      </p>
    );
  }
  return (
    <p className="rounded-2xl bg-gold-100 p-3.5 text-sm font-semibold text-slate-700">
      AI tools use your own Gemini key.{' '}
      <Link to="/settings" className="font-extrabold text-brand-800 underline">Add it in Settings</Link>. Search and citations work without it.
    </p>
  );
}

export { uid };
