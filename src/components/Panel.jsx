import { useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { usePanelOpen } from '../lib/panels.js';

/**
 * One tool panel on the project page: an icon, a title, one line that says
 * where things stand, and a count of what waits. Tapping it opens every
 * suggestion and tool for that part of the paper in one place.
 */
export default function Panel({ id, icon: Icon, title, status, count, tone = 'warn', done = false, defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen);
  const ref = useRef(null);
  usePanelOpen(id, () => {
    setOpen(true);
    setTimeout(() => ref.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }), 60);
  });
  const badge = tone === 'bad'
    ? 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200'
    : 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200';
  return (
    <section ref={ref} id={`panel-${id}`} className="scroll-mt-24 overflow-hidden rounded-[18px] border border-line bg-card shadow-card">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
        className="flex min-h-[64px] w-full items-center gap-3 px-4 py-3 text-start">
        <span className="mod-soft grid h-10 w-10 shrink-0 place-items-center rounded-[12px]"><Icon size={20} aria-hidden="true" /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold leading-6">{title}</span>
          {status && <span className="muted block text-[13px] leading-5 [overflow-wrap:anywhere]">{status}</span>}
        </span>
        {count > 0 && <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[12px] font-bold ${badge}`}>{count}</span>}
        {!count && done && <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-600" aria-hidden="true" />}
        <ChevronDown size={18} className={`shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && <div className="space-y-4 border-t border-line p-4">{children}</div>}
    </section>
  );
}

/** A row of links to the app's full tools for a panel, under a small heading. */
export function PanelTools({ title, children }) {
  return (
    <div className="space-y-2">
      {title && <p className="muted text-[12px] font-semibold uppercase tracking-wide">{title}</p>}
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

/** A sub-part of a panel, with its own heading. */
export function PanelPart({ title, note, children }) {
  return (
    <div className="space-y-2">
      {title && <p className="text-[14px] font-semibold">{title}</p>}
      {note && <p className="muted text-[13px] leading-5">{note}</p>}
      {children}
    </div>
  );
}
