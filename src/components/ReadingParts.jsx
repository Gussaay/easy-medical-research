import { useEffect, useState } from 'react';
import { CheckCircle2, ChevronRight, Circle, CircleAlert, CircleMinus, CirclePause, Loader2, Pause, Play, RefreshCw } from 'lucide-react';
import { readingTryNow } from '../lib/readingrunner.js';

/** Where a value came from: "page 4", "abstract", or a warning that its words are not in the paper. */
export function WhereChip({ cell, kind, L }) {
  if (!cell || cell.check === 'not-stated' || cell.check === 'opinion') return null;
  if (cell.check === 'not-found') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
        <CircleAlert size={12} aria-hidden="true" /> {L('Not found in the paper, check it', 'لم يُعثر عليه في الورقة، تحقّق منه')}
      </span>
    );
  }
  const where = kind === 'pdf'
    ? (cell.page ? L(`page ${cell.page}`, `صفحة ${cell.page}`) : L('in the PDF', 'في الملف'))
    : kind === 'full' ? L('free full text', 'النص الكامل المجاني') : L('abstract', 'الملخص');
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
      <CheckCircle2 size={12} aria-hidden="true" /> {where}
    </span>
  );
}

/** A value with its source; tap to see the exact words from the paper. */
export function Cell({ label, cell, kind, L }) {
  const [open, setOpen] = useState(false);
  const stated = cell && cell.check !== 'not-stated';
  return (
    <div className="min-w-0">
      {label && <p className="text-[12px] font-semibold text-slate-500">{label}</p>}
      <p className={`text-[14px] leading-5 [overflow-wrap:anywhere] ${stated ? '' : 'muted italic'}`} dir="auto">{stated ? cell.value : L('not stated', 'غير مذكور')}</p>
      {stated && (
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
          <WhereChip cell={cell} kind={kind} L={L} />
          {cell.quote && (
            <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="text-[11px] font-semibold text-brand-800 underline">
              {open ? L('Hide the words', 'أخفِ النص') : L('Show the words', 'أظهر النص')}
            </button>
          )}
        </div>
      )}
      {open && cell.quote && (
        <blockquote className="mt-1 border-s-2 border-brand-300 ps-2 text-[12px] italic leading-5 text-slate-600 [overflow-wrap:anywhere] dark:text-slate-300" dir="auto">“{cell.quote}”</blockquote>
      )}
    </div>
  );
}

/** An answer whose every statement cites the paper and page, each checked. */
export function CitedAnswer({ answer, L }) {
  if (!answer) return null;
  return (
    <div className="space-y-2">
      <p className="text-[14px] font-bold [overflow-wrap:anywhere]" dir="auto">{answer.question}</p>
      {answer.notFound && !answer.parts?.length && (
        <p className="text-[13px] leading-5 [overflow-wrap:anywhere]" dir="auto">{L('The papers do not answer this. ', 'لا تجيب الأوراق عن هذا. ')}{answer.notFound}</p>
      )}
      <ol className="space-y-2">
        {(answer.parts || []).map((p, i) => (
          <li key={i} className={`rounded-[12px] p-2.5 ${p.supported ? 'bg-brand-50 dark:bg-slate-800' : 'bg-amber-50 dark:bg-amber-950'}`}>
            <p className="text-[14px] leading-5 [overflow-wrap:anywhere]" dir="auto">{p.text}</p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {p.cites.map((c, j) => <SourceChip key={j} c={c} L={L} />)}
              {!p.supported && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                  <CircleAlert size={12} aria-hidden="true" /> {L('Its source was not found in the paper. Check before using it.', 'لم يُعثر على مصدره في الورقة. تحقّق قبل استخدامه.')}
                </span>
              )}
            </div>
          </li>
        ))}
      </ol>
      {answer.notFound && answer.parts?.length > 0 && (
        <p className="muted text-[12px] leading-4 [overflow-wrap:anywhere]" dir="auto">{L('Not in the papers: ', 'غير موجود في الأوراق: ')}{answer.notFound}</p>
      )}
    </div>
  );
}

function SourceChip({ c, L }) {
  const [open, setOpen] = useState(false);
  const ok = c.check === 'found' || c.check === 'moved';
  const where = c.kind === 'pdf' && c.page ? L(`p. ${c.page}`, `ص ${c.page}`) : c.kind === 'pdf' ? '' : c.kind === 'full' ? L('full text', 'النص الكامل') : L('abstract', 'الملخص');
  return (
    <span className="inline-flex min-w-0 max-w-full flex-col">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
        className={`inline-flex min-w-0 max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-start text-[11px] font-semibold ${ok ? 'bg-white text-brand-800 ring-1 ring-brand-200 dark:bg-slate-900' : 'bg-amber-100 text-amber-900'}`}>
        {ok ? <CheckCircle2 size={12} className="shrink-0" aria-hidden="true" /> : <CircleAlert size={12} className="shrink-0" aria-hidden="true" />}
        <span className="min-w-0 truncate">{c.cite}{where ? `, ${where}` : ''}</span>
      </button>
      {open && c.quote && <span className="mt-1 border-s-2 border-brand-300 ps-2 text-[12px] italic leading-5 [overflow-wrap:anywhere]" dir="auto">“{c.quote}”</span>}
    </span>
  );
}

/** "The AI is busy, trying again in 30 s" with a Try now button. */
export function WaitNote({ id, live, L }) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!live?.wait) return undefined;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [live?.wait]);
  if (!live) return null;
  if (!live.wait) return <p className="flex items-center gap-1.5 text-[13px] font-semibold text-brand-800" aria-live="polite"><Loader2 size={14} className="animate-spin" aria-hidden="true" /> {L('Reading…', 'جارٍ القراءة…')}</p>;
  const secs = Math.max(0, Math.round((live.wait.until - Date.now()) / 1000));
  return (
    <p className="flex flex-wrap items-center gap-2 text-[13px] text-amber-900 dark:text-amber-200" aria-live="polite">
      {L(`The AI is busy. Trying again by itself in ${secs} s.`, `الذكاء الاصطناعي مشغول. سيحاول مجددًا وحده بعد ${secs} ث.`)}
      <button type="button" onClick={() => readingTryNow(id)} className="btn-soft inline-flex min-h-[34px] items-center gap-1 px-3 text-[12px]"><RefreshCw size={13} aria-hidden="true" /> {L('Try now', 'حاول الآن')}</button>
    </p>
  );
}

/** A section that opens and closes, like the rest of the app. */
export function Fold({ icon: Icon, title, note, open, onToggle, badge, children }) {
  return (
    <section className="rounded-[18px] border border-line bg-card">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-h-[56px] w-full items-center gap-2.5 px-3.5 py-2 text-start">
        <ChevronRight size={16} className={`shrink-0 transition-transform ${open ? 'rotate-90' : 'rtl:rotate-180'}`} aria-hidden="true" />
        {Icon && <Icon size={18} className="shrink-0 text-brand-700" aria-hidden="true" />}
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold [overflow-wrap:anywhere]">{title}</span>
          {note && <span className="muted block text-[12px] leading-4 [overflow-wrap:anywhere]">{note}</span>}
        </span>
        {badge}
      </button>
      {open && <div className="space-y-3 border-t border-line p-3.5">{children}</div>}
    </section>
  );
}

const STEP_ICON = {
  done: [CheckCircle2, 'text-emerald-600'],
  working: [Loader2, 'animate-spin text-brand-600'],
  waiting: [Circle, 'text-slate-400'],
  paused: [CirclePause, 'text-amber-600'],
  error: [CircleAlert, 'text-red-600'],
  skipped: [CircleMinus, 'text-slate-400'],
};

/**
 * The plan of a long run, step by step, with the step running now and how
 * far it has got. steps: [{ id, label, state, detail, onOpen }], state one of
 * done, working, waiting, paused, error, skipped. Stop and Carry on act on the
 * whole run; while it is stopped the researcher can change its settings.
 */
export function RunPlan({ title, steps, L, onStop, onCarryOn, live, liveId, limit = 8 }) {
  const [all, setAll] = useState(false);
  const working = steps.some((s) => s.state === 'working');
  const stopped = !working && steps.some((s) => s.state === 'paused' || s.state === 'error');
  const at = Math.max(0, steps.findIndex((s) => s.state === 'working' || s.state === 'paused' || s.state === 'error' || s.state === 'waiting'));
  const from = all || steps.length <= limit ? 0 : Math.max(0, Math.min(at - 2, steps.length - limit));
  const shown = all ? steps : steps.slice(from, from + limit);
  const done = steps.filter((s) => s.state === 'done' || s.state === 'skipped').length;
  return (
    <section className="space-y-2 rounded-[16px] border border-line bg-surface-wash/60 p-3" aria-label={title}>
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[13px] font-extrabold">{title}</p>
        <span className="muted shrink-0 text-[12px]">{L(`${done} of ${steps.length} steps`, `${done} من ${steps.length} خطوة`)}</span>
      </div>
      {from > 0 && <p className="muted text-[12px]">{L(`${from} steps before these`, `${from} خطوة قبل هذه`)}</p>}
      <ol className="space-y-1" aria-live="polite">
        {shown.map((s) => {
          const [Icon, cls] = STEP_ICON[s.state] || STEP_ICON.waiting;
          return (
            <li key={s.id} className="flex items-start gap-2 text-[13px] leading-5">
              <Icon size={16} className={`mt-0.5 shrink-0 ${cls}`} aria-hidden="true" />
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                {s.onOpen
                  ? <button type="button" onClick={s.onOpen} className={`text-start ${s.state === 'working' ? 'font-bold' : 'font-semibold'} underline-offset-2 hover:underline`} dir="auto">{s.label}</button>
                  : <span className={s.state === 'working' ? 'font-bold' : 'font-semibold'} dir="auto">{s.label}</span>}
                <span className="sr-only"> ({s.state})</span>
                {s.detail && <span className="muted block text-[12px] leading-4" dir="auto">{s.detail}</span>}
                {s.state === 'working' && live?.wait && <WaitNote id={liveId} live={live} L={L} />}
              </span>
            </li>
          );
        })}
      </ol>
      {steps.length > limit && (
        <button type="button" className="text-[12px] font-semibold text-brand-800 underline" onClick={() => setAll(!all)}>
          {all ? L('Show fewer steps', 'اعرض خطوات أقل') : L(`Show all ${steps.length} steps`, `اعرض كل الخطوات الـ${steps.length}`)}
        </button>
      )}
      {(working && onStop) || (stopped && onCarryOn) ? (
        <div className="flex flex-wrap items-center gap-2">
          {working && onStop && <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px]" onClick={onStop}><Pause size={14} aria-hidden="true" /> {L('Stop here', 'توقف هنا')}</button>}
          {stopped && onCarryOn && <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px]" onClick={onCarryOn}><Play size={14} aria-hidden="true" /> {L('Carry on', 'تابع')}</button>}
          {working && <span className="muted text-[12px]">{L('What is done so far is kept.', 'ما أُنجز حتى الآن محفوظ.')}</span>}
          {stopped && <span className="muted text-[12px]">{L('You can change the settings below before you carry on.', 'يمكنك تغيير الإعدادات أدناه قبل أن تتابع.')}</span>}
        </div>
      ) : null}
    </section>
  );
}
