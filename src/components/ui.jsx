import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { placeForPath } from '../lib/modules.js';
import { savePaperForProject, savedEvidencePaper, scopedEvidencePapers } from '../lib/evidenceWorkspace.js';
import { proposalAccess, proposalPublisherLink } from '../lib/proposalSearch.js';
import { usePick } from '../lib/pick.js';
import { explicitScope } from '../lib/projectscope.js';
import { stageById } from '../lib/pathways.js';
import { projectForPath } from '../lib/projects.js';
import { AlertTriangle, BookMarked, Check, ChevronLeft, ChevronRight, Info as InfoIcon, KeyRound, X, Copy, ExternalLink, FileDown, FileText, Loader2, Network, Sparkles, Square, Volume2 } from 'lucide-react';
import { formatReference } from '../lib/citations.js';
import { getStore, setStore, uid, useStore } from '../lib/store.js';
import { SyncPill } from './SyncStatus.jsx';
import { citedFrom, citedText } from '../lib/metricSource.js';
import { summarizePaper } from '../lib/ai.js';
import { checkRetractionsAndAccess, europePmcOpenText, relatedPapers } from '../lib/sources.js';
import { designGrade } from '../lib/answers.js';
import { plainText } from '../lib/plainText.js';
import ShareCard from './ShareCard.jsx';
import AbstractTools from './AbstractTools.jsx';
import ProjectPick from './ProjectPick.jsx';
import { DocIcon } from './DocButton.jsx';
import { showError } from '../lib/bugs.js';
import SavedWork, { useSaveResult } from './SavedWork.jsx';

// menu: for a page that keeps its other tools behind one button, so its header and its foot stay clear.
export function Page({ title, subtitle, back, action, pick, menu = null, children }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [settings] = useStore('settings', {});
  const arabic = settings.lang === 'ar';
  // A function opened from a project leads back to that project. Opened from a tab, it leads
  // back to the tab it belongs to; the tabs themselves have nothing behind them.
  const guide = back ? null : projectForPath(location.pathname, location.search);
  const place = back ? null : placeForPath(location.pathname, location.search);
  const returnStage = stageById(new URLSearchParams(location.search).get('fromStage')) || stageById(place?.stage);
  const home = place?.home || (place?.stage ? '/tools?show='+place.stage : place?.id === 'settings' ? '/settings' : '/tools');
  const isTab = ['/', '/tools', '/assistant', '/education'].includes(location.pathname);
  const target = back === false ? null : back || (guide ? `/project/${guide.project.id}${returnStage ? '?stage='+returnStage.id : ''}` : isTab ? null : location.pathname === '/settings' ? '/' : home);
  const backTo = guide ? (returnStage ? `${guide.project.name}: ${arabic ? returnStage.ar : returnStage.en}` : guide.project.name) : back || !place ? ''
    : place.home || place.id === 'settings' ? (arabic ? place.ar : place.title) : (arabic ? 'الأدوات' : 'Tools');
  const backLabel = backTo ? (arabic ? `رجوع إلى ${backTo}` : `Back to ${backTo}`) : (arabic ? 'رجوع' : 'Back');
  return (
    <div className="mx-auto min-h-screen max-w-2xl pb-28">
      <header className="erp-header pt-safe sticky top-0 z-20 border-b">
        <div className="flex min-h-[60px] items-center gap-2 px-4">
          {target && (
            <button
              onClick={() => (typeof target === 'string' ? navigate(target) : navigate(-1))}
              aria-label={backLabel}
              title={backLabel}
              className="erp-back -ms-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-brand-100"
            >
              <ChevronLeft className="flip-rtl" />
            </button>
          )}
          <div className="min-w-0 flex-1">
            {(guide || (place && !isTab && location.pathname !== '/settings')) && (
              <p className="truncate text-[12px] font-medium leading-4 text-brand-800" dir="auto">
                {guide ? guide.project.name : (arabic ? place.ar : place.title)}
              </p>
            )}
            <h1 className="flex min-w-0 items-center gap-1 text-[19px] font-semibold leading-[26px]">
              <span className="line-clamp-2 break-words">{title}</span>
              {subtitle && <Info title={title}>{subtitle}</Info>}
            </h1>
          </div>
          <SyncPill compact quiet={Boolean(menu) || location.pathname.startsWith('/project/')} />
          {action}
          <span id="page-tools" className="contents" />
          <DocIcon />
          {menu}
        </div>
      </header>
      <main className="erp-main space-y-4 px-4">
        {pick && <ProjectPick kind={pick} />}
        {children}
        {!menu && <SavedWork />}
      </main>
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
  // Every error shown on a page also opens the plain-words pop-up and is reported (bugs.js).
  useEffect(() => { if (error) showError(error); }, [error]);
  if (!error) return null;
  return (
    <p role="alert" className="er-banner er-banner-danger">
      <AlertTriangle aria-hidden="true" /> <span className="whitespace-pre-line">{error}</span>
    </p>
  );
}

/** Something to know that is not a fault of the app: it never opens the pop-up and is never reported. */
export function CalmNote({ children }) {
  if (!children) return null;
  return <p role="status" className="rounded-[12px] bg-amber-50 px-3 py-2 text-[13px] leading-5 text-amber-900" data-calm-note>{children}</p>;
}

/** Lets the screen show what was just set before heavy work holds it. */
export const painted = () => new Promise((resolve) => { requestAnimationFrame(() => setTimeout(resolve, 0)); });

/** A button that shows at once that it is working, also when the work itself holds the screen. */
export function BusyButton({ onClick, busyLabel = '', icon: Icon = null, size = 14, children, disabled, className = '', ...rest }) {
  const [busy, setBusy] = useState(false);
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const run = async () => {
    if (busy) return;
    setBusy(true);
    await painted();
    try { await onClick(); } finally { if (here.current) setBusy(false); }
  };
  return (
    <button type="button" {...rest} disabled={disabled || busy} aria-busy={busy} onClick={run} className={className}>
      {busy ? <Loader2 size={size} className="shrink-0 animate-spin" aria-hidden="true" /> : Icon && <Icon size={size} className="shrink-0" aria-hidden="true" />} {busy && busyLabel ? busyLabel : children}
    </button>
  );
}

/** Pops up and reports an error a page shows in its own way (renders nothing itself). */
export function ErrorReport({ error }) {
  useEffect(() => { if (error) showError(error); }, [error]);
  return null;
}

/** Light markdown: **bold** only, everything else plain. */
export function AiText({ text, save = false, label = '' }) {
  // A tool's result is kept as soon as it shows (Saved work at the foot of the page).
  useSaveResult(text, { label, off: !save });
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
  const kept = savePaperForProject(paper, projectId, getStore('library', []), uid);
  if (!kept.inserted) return false;
  setStore('library', kept.library);
  return true;
}

export function PaperCard({ paper, saved, onSaved, hideRelated, children, targetProjectId }) {
  const { pathname, search } = useLocation();
  const routeScope = explicitScope(pathname, search);
  const picked=usePick();
  const destination = targetProjectId!==undefined ? targetProjectId : routeScope ? routeScope.id : picked??projectForPath(pathname, search)?.project?.id??null;
  const [open, setOpen] = useState(false);
  const [summary, setSummary] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [library] = useStore('library', []);
  const [proposals] = useStore('proposals', []);
  const savedPaper = savedEvidencePaper(paper,scopedEvidencePapers(library,destination,proposals));
  const [related, setRelated] = useState(null);
  const [access, setAccess] = useState(paper.oaPdf || paper.retracted ? { retracted: paper.retracted, oaPdf: paper.oaPdf } : null);
  const [readingText]=useStore('readingText',{});
  const [fullText, setFullText] = useState(()=>paper.fullText || (savedPaper?readingText['lib:'+savedPaper.id]?.text:'') || '');
  const [textStatus,setTextStatus]=useState('');
  const [truncated,setTruncated]=useState(false);
  const [accessBusy, setAccessBusy] = useState('');
  const [relatedBusy, setRelatedBusy] = useState(false);
  const [settings] = useStore('settings', {});
  const style = settings.style || 'apa';
  const PL = (en, ar) => (settings.lang === 'ar' ? ar : en);
  const isSaved = Boolean(savedPaper || (saved&&pathname==='/library'&&targetProjectId===undefined));
  const publisher = proposalPublisherLink(paper);
  const fullStatus = proposalAccess(paper);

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
          {designGrade(paper) ? PL(` · Grade ${designGrade(paper)} (design)`, ` · الدرجة ${designGrade(paper)} (التصميم)`) : ''}
          {paper.citations != null ? PL(` · ${citedText(paper)}`, ` · استُشهد بها ${paper.citations} مرة${citedFrom(paper) ? ` (${citedFrom(paper)})` : ''}`) : ''}
        </p>
        {paper.url && (
          <a href={paper.url} target="_blank" rel="noreferrer" aria-label={PL('Open source', 'افتح المصدر')} className="shrink-0 text-brand-600">
            <ExternalLink size={17} />
          </a>
        )}
      </div>
      {(access?.retracted || paper.retracted) && (
        <p className="mt-2 flex items-center gap-1.5 rounded-xl bg-red-50 px-3 py-2 text-sm font-extrabold text-red-700">
          <AlertTriangle size={16} /> {PL('RETRACTED: do not cite this paper. Check Retraction Watch for the notice.', 'مسحوبة: لا تستشهد بهذه الورقة. راجع Retraction Watch لمعرفة السبب.')}
        </p>
      )}
      <h3 className="mt-1 text-[17px] font-extrabold leading-snug">{plainText(paper.title)}</h3>
      <p className="muted mt-0.5 text-sm">{authorLine(paper)}</p>
      <p className="muted mt-1 text-[12px] leading-4" data-evidence-source-status>{[...new Set(paper.foundIn || [paper.source])].filter(Boolean).join(' · ')}{paper.abstract ? PL(' · Abstract available',' · الملخص متاح') : PL(' · Metadata only',' · بيانات مرجعية فقط')}{fullStatus==='open-indexed' ? PL(' · Open text indexed',' · نص مفتوح مفهرس') : fullStatus==='open-link-only' ? PL(' · Open-access link indexed',' · رابط وصول مفتوح مفهرس') : fullStatus==='not-open-indexed' ? PL(' · No open version indexed',' · لا نسخة مفتوحة مفهرسة') : PL(' · Full-text access unknown',' · الوصول للنص غير معروف')}</p>

      {paper.abstract && (
        <>
          <p className={`mt-2 text-sm leading-relaxed text-slate-600 ${open ? '' : 'line-clamp-3'}`}>{paper.abstract}</p>
          <button className="mt-1 text-sm font-bold text-brand-700" onClick={() => setOpen(!open)}>
            {open ? PL('Show less', 'اعرض أقل') : PL('Read abstract', 'اقرأ الملخص')}
          </button>
          <AbstractTools paper={paper} ar={settings.lang === 'ar'} />
        </>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          className={isSaved ? 'btn-soft min-h-[40px] px-3 text-sm' : 'btn-primary min-h-[40px] px-3 text-sm'}
          disabled={isSaved}
          onClick={() => { if ((!destination || getStore('projects', []).some(p=>p?.id===destination)) && saveToLibrary(paper,destination)) { if(fullText){const kept=savedEvidencePaper(paper,scopedEvidencePapers(getStore('library',[]),destination,getStore('proposals',[])));if(kept)setStore('readingText',{...getStore('readingText',{}),['lib:'+kept.id]:{text:fullText.slice(0,60000),kind:'full',at:Date.now()}});} onSaved?.(); } }}
        >
          {isSaved ? <Check size={16} /> : <BookMarked size={16} />} {isSaved ? PL('In library', 'في المكتبة') : PL('Save', 'احفظ')}
        </button>
        <CopyButton text={formatReference(paper, style)} label={PL('Cite', 'استشهد')} />
        <button className="btn-soft min-h-[40px] px-3 text-sm" onClick={runSummary} disabled={busy}>
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />} {PL('AI summary', 'ملخص بالذكاء الاصطناعي')}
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
            {related ? PL('Hide related', 'أخفِ المرتبطة') : PL('Related papers', 'أوراق مرتبطة')}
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
            {PL('Free PDF?', 'PDF مجاني؟')}
          </button>
        )}
        {access?.oaPdf && (
          <a className="btn-soft min-h-[40px] px-3 text-sm" href={access.oaPdf} target="_blank" rel="noreferrer">
            <FileDown size={16} /> {PL('Free legal PDF', 'PDF مجاني وقانوني')}
          </a>
        )}
        {access && !access.oaPdf && !access.retracted && (
          <span className="muted self-center text-[13px] font-semibold">{PL('No free copy found in this check', 'لم تُعثر على نسخة مجانية في هذا الفحص')}</span>
        )}
        {(paper.pmid || paper.doi || paper.pmcid) && !fullText && (
          <button
            className="btn-soft min-h-[40px] px-3 text-sm"
            disabled={Boolean(accessBusy)}
            onClick={async () => {
              setAccessBusy('full'); setError('');
              try {
                const owner=getStore('account',null)?.uid;
                const hit = await europePmcOpenText(paper);
                if(owner!==getStore('account',null)?.uid){setAccessBusy('');return;}
                setTextStatus(hit.status);setTruncated(Boolean(hit.truncated));
                if (hit.status==='open-text'&&hit.text) {
                  const text=hit.text;
                  setFullText(text);
                  // Cache lawful text with the exact saved association only.
                  const association=savedEvidencePaper(paper,scopedEvidencePapers(getStore('library',[]),destination,getStore('proposals',[])));
                  if(association)setStore('readingText',{...getStore('readingText',{}),['lib:'+association.id]:{text:text.slice(0,60000),kind:'full',at:Date.now()}});
                }
                else setError(PL('Full text is not available in this reader. Try the publisher/access link or a lawfully held PDF. An abstract check is not full-text appraisal.', 'النص الكامل غير متاح في قارئ التطبيق. جرّب رابط الناشر أو ملف PDF متاحًا قانونيًا. فحص الملخص ليس تقييمًا للنص الكامل.'));
              } catch { setError(PL('Europe PMC could not be reached.', 'تعذّر الوصول إلى Europe PMC.')); }
              setAccessBusy('');
            }}
          >
            {accessBusy === 'full' ? <Loader2 size={16} className="animate-spin" /> : <FileText size={16} />}
            {PL('Read inside app', 'اقرأ داخل التطبيق')}
          </button>
        )}
        {publisher && <a className="btn-soft min-h-[40px] px-3 text-sm" href={publisher} target="_blank" rel="noreferrer"><ExternalLink size={16}/>{PL('Publisher / access options','الناشر / خيارات الوصول')}</a>}
        {savedPaper && <Link className="btn-soft min-h-[40px] px-3 text-sm" to={'/read?'+new URLSearchParams({paper:savedPaper.id,open:'paper',...(destination?{project:destination}:{text:'1'})}).toString()}>{PL('Study this paper','ادرس هذه الورقة')}</Link>}
        <ShareCard paper={{ ...paper, retracted: access?.retracted ?? paper.retracted, oaPdf: access?.oaPdf || paper.oaPdf }} ar={settings.lang === 'ar'} />
        {children}
      </div>
      {fullText && (
        <div className="mt-3 rounded-2xl bg-brand-50/60 p-3.5">
          <p className="eyebrow">{PL(`Open-access text (Europe PMC) · ${fullText.split(/\s+/).length.toLocaleString()} words`, `النص المفتوح (Europe PMC) · ${fullText.split(/\s+/).length.toLocaleString()} كلمة`)}</p>
          {(truncated||fullText.length>=60000)&&<p className="muted text-xs">{PL('Text excerpt is capped; use the publisher or authorized PDF for complete appraisal.','المقتطف محدود الطول؛ استخدم الناشر أو PDF مصرحًا به للتقييم الكامل.')}</p>}
          <p className="mt-1.5 max-h-64 overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{fullText}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <CopyButton text={fullText} label={PL('Copy full text', 'انسخ النص الكامل')} />
            <ListenButton text={fullText} label={PL('Listen', 'استمع')} />
          </div>
        </div>
      )}

      {textStatus&&textStatus!=='open-text'&&<p className="muted text-xs" role="status">{PL('Access check: ','فحص الوصول: ')}{textStatus}</p>}
      <ErrorNote error={error} />
      {related && (
        <div className="mt-3 space-y-3 rounded-2xl bg-brand-50/60 p-3">
          <p className="eyebrow">{PL('Around this paper: the studies keyword search misses', 'حول هذه الورقة: دراسات لا يجدها البحث بالكلمات')}</p>
          {!related.length && <p className="muted text-sm font-semibold">{PL('No related papers traced for this one.', 'لم نجد أوراقًا مرتبطة بهذه الورقة.')}</p>}
          {related.map((r) => (
            <PaperCard key={r.id} paper={r} targetProjectId={destination} hideRelated />
          ))}
        </div>
      )}
      {summary && (
        <div className="mt-3 rounded-2xl bg-brand-50 p-3.5">
          <AiText text={summary} />
          <div className="mt-2"><CopyButton text={summary} label={PL('Copy summary', 'انسخ الملخص')} /></div>
        </div>
      )}
    </article>
  );
}

// One short line, so the key prompt never takes over a page.
export function NeedKeyNote() {
  const [settings] = useStore('settings', {});
  const ar = settings.lang === 'ar';
  return (
    <Link to="/settings" className="flex min-h-[40px] items-center gap-2 rounded-full bg-gold-100 px-3.5 text-[13px] font-semibold text-slate-700">
      <KeyRound size={15} className="shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{ar ? 'سجّل الدخول لاستخدام ذكاء التطبيق المجاني، أو أضف مفتاحك' : 'Sign in to use the free app AI, or add your own key'}</span>
      <span className="shrink-0 text-brand-800 underline">{ar ? 'الإعدادات' : 'Settings'}</span>
    </Link>
  );
}

// A pop-up panel that slides up from the bottom. Its content stays mounted while
// closed, so anything typed or found inside is still there when it opens again.
// Lock the page behind a pop-up so it does not scroll or move.
let locks = 0;
export function useScrollLock(on) {
  useEffect(() => {
    if (!on) return undefined;
    const root = document.documentElement;
    if (locks === 0) {
      const gap = window.innerWidth - root.clientWidth;
      root.dataset.scrollY = String(window.scrollY);
      root.style.overflow = 'hidden';
      document.body.style.overflow = 'hidden';
      if (gap > 0) document.body.style.paddingRight = `${gap}px`;
    }
    locks += 1;
    return () => {
      locks -= 1;
      if (locks === 0) {
        root.style.overflow = '';
        document.body.style.overflow = '';
        document.body.style.paddingRight = '';
      }
    };
  }, [on]);
}

// A pop-up in the middle of the screen (a native <dialog>, as in the course
// monitor): the page behind is dimmed, cannot be scrolled or tapped, Escape
// and a tap outside close it. size="full" fills the screen (the editor).
// note: a small sign beside the title; actions: buttons beside the X.
export function Sheet({ open, onClose, title, info, note, actions, children, size, footer }) {
  const [settings] = useStore('settings', {});
  const ref = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;
  useScrollLock(open);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (open && !node.open) {
      try { node.showModal(); } catch { node.setAttribute('open', ''); }
      // showModal() puts focus on the first control inside, which drew a ring round the
      // info icon on every phone tap (review, 18 Dec 2026). The dialog itself takes the
      // focus instead: Escape and the tab order still work, and no control is ringed.
      try { node.focus({ preventScroll: true }); } catch { /* older webview */ }
    }
    if (!open && node.open) node.close();
  }, [open]);
  useEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    const onCancel = (e) => { e.preventDefault(); close.current?.(); };
    // Closing on a tap outside is decided by where the press and release were,
    // so dragging the scroll bar or coming back from a file picker never closes it.
    const outside = (e) => {
      if (e.clientX === 0 && e.clientY === 0) return false;
      const r = node.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressed = false;
    const down = (e) => { pressed = e.target === node && outside(e); };
    const up = (e) => { if (pressed && e.target === node && outside(e)) close.current?.(); pressed = false; };
    node.addEventListener('cancel', onCancel);
    node.addEventListener('pointerdown', down);
    node.addEventListener('pointerup', up);
    return () => { node.removeEventListener('cancel', onCancel); node.removeEventListener('pointerdown', down); node.removeEventListener('pointerup', up); };
  }, []);
  const full = size === 'full' || size === 'wide';
  return (
    <dialog ref={ref} tabIndex={-1} aria-label={typeof title === 'string' ? title : undefined}
      className={`sheet text-[color:inherit] m-auto hidden flex-col overflow-hidden border-0 bg-paper p-0 shadow-2xl open:flex backdrop:bg-slate-900/50 ${full
        ? `sheet-full h-[100dvh] max-h-[100dvh] w-screen max-w-[100vw] sm:h-[94dvh] sm:max-h-[94dvh] ${size === 'wide' ? 'sm:w-[min(1560px,98vw)]' : 'sm:w-[min(1100px,96vw)]'} sm:rounded-[24px]`
        : 'sheet-small w-[calc(100vw-1.5rem)] max-w-2xl rounded-[24px]'}`}>
      <header className="flex min-h-[56px] shrink-0 items-center gap-2 border-b border-line px-4">
        <h2 className="flex min-w-0 flex-1 items-center gap-1 text-[17px] font-semibold">
          <span className="truncate">{title}</span>
          {info && <Info title={title}>{info}</Info>}
          {note}
        </h2>
        {actions}
        <button type="button" onClick={onClose} aria-label={settings.lang === 'ar' ? 'إغلاق' : 'Close'}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-surface-wash">
          <X size={20} />
        </button>
      </header>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 pb-6 pt-4">{children}</div>
      {footer && open && <footer className="shrink-0 border-t border-line px-4 py-3">{footer}</footer>}
    </dialog>
  );
}

// A small (i) button. The explanation shows only when it is tapped.
export function Info({ title, children }) {
  const [open, setOpen] = useState(false);
  useScrollLock(open);
  const [settings] = useStore('settings', {});
  const ar = settings.lang === 'ar';
  return (
    <>
      <button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(true); }}
        aria-label={ar ? 'شرح' : 'What is this?'}
        className="inline-grid h-8 w-8 shrink-0 place-items-center rounded-full text-slate-400 hover:bg-surface-wash hover:text-brand-800">
        <InfoIcon size={17} />
      </button>
      {open && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50" onClick={() => setOpen(false)}>
          <div role="dialog" aria-modal="true" className="m-3 w-full max-w-md rounded-[20px] bg-paper p-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 flex items-center gap-2">
              <InfoIcon size={18} className="shrink-0 text-brand-700" aria-hidden="true" />
              <p className="line-clamp-2 min-w-0 flex-1 break-words text-[15px] font-semibold">{title}</p>
              <button type="button" onClick={() => setOpen(false)} aria-label={ar ? 'إغلاق' : 'Close'} className="grid h-9 w-9 place-items-center rounded-full hover:bg-surface-wash"><X size={18} /></button>
            </div>
            <div className="text-[14px] font-normal leading-[22px] text-slate-700">{children}</div>
          </div>
        </div>
      )}
    </>
  );
}

// A feature as one row in a list; tapping it opens the feature in a pop-up.
// Put several inside <FeatureList> to show them as one table of rows.
export function Feature({ icon: Icon, title, meta, info, defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="feature-row">
      <button type="button" onClick={() => setOpen(true)}
        className="flex min-h-[56px] w-full items-center gap-3 px-3.5 py-2 text-start hover:bg-surface-wash">
        {Icon && <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] bg-brand-100 text-brand-800"><Icon size={18} aria-hidden="true" /></span>}
        <span className="line-clamp-2 min-w-0 flex-1 break-words text-[15px] font-semibold leading-6">{title}</span>
        {meta != null && meta !== '' && <span className="muted shrink-0 text-[12px] tabular">{meta}</span>}
        <ChevronRight size={18} className="flip-rtl shrink-0 text-slate-400" aria-hidden="true" />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={title} info={info}>{children}</Sheet>
    </div>
  );
}

export function FeatureList({ title, children }) {
  return (
    <section className="space-y-1.5">
      {title && <p className="eyebrow px-1">{title}</p>}
      <div className="feature-list overflow-hidden rounded-[18px] border border-line bg-card">{children}</div>
    </section>
  );
}

export { uid };
