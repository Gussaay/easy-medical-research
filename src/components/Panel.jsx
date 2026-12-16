import { useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { usePanelOpen } from '../lib/panels.js';
import { pastel } from '../lib/pastel.js';

/**
 * One tool panel on the project page: an icon, a title, one line that says
 * where things stand, and a count of what waits. Tapping it opens every
 * suggestion and tool for that part of the paper in one place.
 */
export default function Panel({ id, n, icon: Icon, title, status, count, tone = 'warn', done = false, defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen);
  const ref = useRef(null);
  usePanelOpen(id, () => {
    setOpen(true);
    setTimeout(() => ref.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }), 60);
  });
  return (
    // A band as on the lecture pages of Easy Science of MCH: pastel header, icon in its circle, folds away.
    <section ref={ref} id={`panel-${id}`} className="st-blk scroll-mt-24 shadow-card">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="st-bh" style={{ background: pastel(n != null ? n - 1 : id) }}>
        <span className={Icon ? "st-n st-n-icon" : "st-n"} aria-hidden="true">{Icon ? <Icon size={16} /> : n}</span>
        <span className="min-w-0 flex-1">
          <span className="st-bh-title">{title}</span>
          {status && <span className="st-bh-sub">{status}</span>}
        </span>
        {count > 0 && <span className="st-count" data-tone={tone}>{count}</span>}
        {!count && done && <span className="st-done" aria-hidden="true" />}
        <ChevronDown size={18} className={`st-chev ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && <div className="st-bb space-y-4">{children}</div>}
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
