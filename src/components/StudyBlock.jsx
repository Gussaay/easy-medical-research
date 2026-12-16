import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { pastel } from '../lib/pastel.js';

const KEY = 'era:block:';
const remembered = (id, fallback) => {
  try { const v = localStorage.getItem(KEY + id); return v == null ? fallback : v === '1'; } catch { return fallback; }
};

/**
 * A section as on the lecture pages of Easy Science of MCH: a pastel band with a
 * numbered circle and the heading, the body under it. Tapping the band folds it
 * away; the choice is kept on this device.
 */
export default function StudyBlock({ id, n, icon: Icon, title, sub, side, band, defaultOpen = true, headingLevel = 'h2', children, className = '', bodyClassName = 'st-bb' }) {
  const [open, setOpen] = useState(() => (id ? remembered(id, defaultOpen) : defaultOpen));
  const flip = () => setOpen((v) => {
    try { if (id) localStorage.setItem(KEY + id, v ? '0' : '1'); } catch { /* private mode */ }
    return !v;
  });
  const H = headingLevel;
  return (
    <section className={`st-blk ${className}`} id={id ? `block-${id}` : undefined}>
      <button type="button" className="st-bh" style={{ background: band || pastel(n != null ? n - 1 : id) }} onClick={flip} aria-expanded={open}>
        <span className={Icon ? "st-n st-n-icon" : "st-n"} aria-hidden="true">{Icon ? <Icon size={16} /> : n}</span>
        <span className="min-w-0 flex-1">
          <H className="st-bh-title">{title}</H>
          {sub && <span className="st-bh-sub">{sub}</span>}
        </span>
        {side}
        <ChevronDown size={18} className={`st-chev ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && <div className={bodyClassName}>{children}</div>}
    </section>
  );
}
