import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Search, X } from 'lucide-react';
import { Page } from '../components/ui.jsx';
import { MODULES } from '../lib/modules.js';
import { useArabic } from '../lib/lang.js';

// Every tool in one place: the seven modules as short rows, and a filter
// that finds any tool by name when you already know what you want.
export default function Tools() {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const [query, setQuery] = useState('');

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const seen = new Set();
    const found = [];
    for (const m of MODULES) {
      for (const c of m.components) {
        const text = `${c.title} ${c.tag} ${c.ar} ${c.tagAr}`.toLowerCase();
        if (!text.includes(q) || seen.has(c.to)) continue;
        seen.add(c.to);
        found.push({ ...c, mod: m });
      }
    }
    return found;
  }, [query]);

  return (
    <Page title={L('All tools', 'كل الأدوات')} back={false}>
      <label className="relative block">
        <span className="sr-only">{L('Find a tool', 'ابحث عن أداة')}</span>
        <Search size={18} className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        <input
          className="input !ps-10"
          type="search"
          value={query}
          dir="auto"
          onChange={(e) => setQuery(e.target.value)}
          placeholder={L('Find a tool, e.g. sample size', 'ابحث عن أداة، مثل حجم العينة')}
        />
        {query && (
          <button type="button" onClick={() => setQuery('')} aria-label={L('Clear', 'مسح')}
            className="absolute end-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full text-slate-500 hover:bg-surface-wash">
            <X size={16} />
          </button>
        )}
      </label>

      {query.trim() ? (
        matches.length ? (
          <ul className="overflow-hidden rounded-[18px] border border-line bg-card">
            {matches.map(({ to, icon: Icon, title, ar, mod }, i) => (
              <li key={to} className={`mod-${mod.id} ${i ? 'border-t border-line' : ''}`}>
                <Link to={to} className="flex min-h-[56px] items-center gap-3 px-3.5 py-2 hover:bg-surface-wash">
                  <span className="mod-soft grid h-9 w-9 shrink-0 place-items-center rounded-[11px]"><Icon size={18} aria-hidden="true" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold leading-6">{L(title, ar)}</span>
                    <span className="muted block truncate text-[12px] leading-4">{L(mod.title, mod.ar)}</span>
                  </span>
                  <ChevronRight size={18} className="flip-rtl shrink-0 text-slate-400" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted px-1 text-[14px]">{L('No tool matches that. Try another word.', 'لا توجد أداة بهذا الاسم. جرّب كلمة أخرى.')}</p>
        )
      ) : (
        <ul className="overflow-hidden rounded-[18px] border border-line bg-card">
          {MODULES.map((m, i) => {
            const Icon = m.icon;
            return (
              <li key={m.id} className={`mod-${m.id} ${i ? 'border-t border-line' : ''}`}>
                <Link to={`/module/${m.id}`} className="flex min-h-[60px] items-center gap-3 px-3.5 py-2 hover:bg-surface-wash">
                  <span className="mod-solid grid h-9 w-9 shrink-0 place-items-center rounded-[11px]"><Icon size={18} aria-hidden="true" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold leading-6">{L(m.title, m.ar)}</span>
                    <span className="muted block truncate text-[12px] leading-4">{L(m.tag, m.tagAr)}</span>
                  </span>
                  <span className="muted shrink-0 text-[12px] tabular">{m.components.length}</span>
                  <ChevronRight size={18} className="flip-rtl shrink-0 text-slate-400" aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Page>
  );
}
