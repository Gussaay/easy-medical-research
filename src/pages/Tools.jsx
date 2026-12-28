import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronDown, ChevronRight, Search, X } from 'lucide-react';
import { Page } from '../components/ui.jsx';
import { QUICK_JOBS, findTools, directoryGroup, toolGroups, placeForPath } from '../lib/modules.js';
import { clearPick } from '../lib/pick.js';
import { workflowToolUrl } from '../lib/workflowNavigation.js';
import { useArabic } from '../lib/lang.js';

/** One function as a row: its one name, and what it does. */
export function ToolRow({ tool, tone, sub, L, onOpen, standalone = false }) {
  const Icon = tool.icon;
  const inside = (
    <>
      <span className="ux-row-icon !h-10 !w-10 !rounded-[13px]"><Icon size={18} aria-hidden="true" /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold leading-6">{L(tool.title, tool.ar)}</span>
        <span className="muted block text-[12px] leading-[18px]">{sub}</span>
      </span>
      <ChevronRight size={18} className="flip-rtl shrink-0 text-slate-400" aria-hidden="true" />
    </>
  );
  const look = `mod-${tone} ux-tool-row flex min-h-[64px] w-full items-center gap-3 px-3.5 py-2 text-start hover:bg-surface-wash`;
  return onOpen
    ? <button type="button" onClick={() => onOpen(tool.to)} className={look}>{inside}</button>
    : <Link to={standalone ? standaloneToolUrl(tool.to) : tool.to} className={look}>{inside}</Link>;
}

const Rows = ({ children }) => <ul className="divide-y divide-line overflow-hidden rounded-[18px] border border-line bg-card">{children}</ul>;

// Quick jobs that need no project, and a search over every function. The rest of the work is
// reached from the project's stages, so nothing here competes with them.
export default function Tools() {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const [params] = useSearchParams();
  const show = directoryGroup(params.get('show'))?.id || '';
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(show);
  const [scope,setScope]=useState('stages');
  const matches = useMemo(() => findTools(query, arabic), [query, arabic]);
  const target = useRef(null);

  // A function opened from here comes back here, not to the project visited before.
  useEffect(() => { try { sessionStorage.removeItem('era:from'); } catch { /* storage blocked */ } clearPick(); }, []);
  useEffect(() => { setOpen(show); if (show) setScope('stages'); if (show) target.current?.scrollIntoView?.({ block: 'start' }); }, [show]);

  const groups = toolGroups();
  return (
    <Page title={L('Tools', 'الأدوات')} back={false}>
      <section className="rounded-[16px] border border-line bg-card p-3 space-y-2" aria-label={L('How to use tools','طريقة استخدام الأدوات')}>
        <p className="text-[14px] font-semibold">{L('A separate task, or a connected project?', 'مهمة مستقلة أم مشروع مترابط؟')}</p>
        <p className="muted text-[13px] leading-5">{L('Open a tool here for a separate task. For a study with a proposal, data and manuscript that belong together, use the research workspace.', 'افتح أداة هنا لمهمة مستقلة. للدراسة التي تجمع مقترحًا وبيانات ومخطوطة استخدم مساحة البحث.')}</p>
        <Link to="/assistant" className="text-[13px] font-semibold text-brand-800 underline">{L('Go to research workspace', 'اذهب إلى مساحة البحث')} →</Link>
      </section>
      <label className="relative block">
        <span className="sr-only">{L('Find a tool', 'ابحث عن أداة')}</span>
        <Search size={18} className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        <input
          className="input !ps-10"
          type="search"
          value={query}
          dir="auto"
          onChange={(e) => setQuery(e.target.value)}
          placeholder={L('Find any tool, e.g. sample size', 'ابحث عن أي أداة، مثل حجم العينة')}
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
          <Rows>{matches.map((t) => <li key={t.to}><ToolRow tool={t} tone={t.place.tone} standalone sub={`${L(t.place.title, t.place.ar)} · ${L(t.tag, t.tagAr)}`} L={L} /></li>)}</Rows>
        ) : (
          <p className="muted px-1 text-[14px]">{L('No tool matches that. Try another word.', 'لا توجد أداة بهذا الاسم. جرّب كلمة أخرى.')}</p>
        )
      ) : (
        <>
          <div className="ux-segments" role="group" aria-label={L('Filter tools','تصفية الأدوات')}>
            {[['stages',L('By stage','حسب المرحلة')],['quick',L('Quick jobs','مهام سريعة')]].map(([id,label])=><button key={id} type="button" aria-pressed={scope===id} onClick={()=>setScope(id)}>{label}</button>)}
          </div>
          {scope!=='stages'&&<section className="space-y-2" aria-labelledby="quick-jobs">
            <div className="px-1">
              <h2 id="quick-jobs" className="font-display text-[18px] font-semibold leading-6">{L('Quick jobs', 'مهام سريعة')}</h2>
              <p className="muted text-[14px] leading-6">{L('Work on a separate input; choose a project if needed', 'لا تحتاج إلى مشروع')}</p>
            </div>
            <Rows>{QUICK_JOBS.map((t) => <li key={t.to}><ToolRow tool={t} tone={placeForPath(...split(t.to)).tone} standalone sub={L(t.job, t.jobAr)} L={L} /></li>)}</Rows>
          </section>}

          {scope!=='quick'&&<section className="space-y-2 pt-2" aria-labelledby="every-tool">
            <div className="px-1">
              <h2 id="every-tool" className="font-display text-[18px] font-semibold leading-6">{L('Every tool, by where it belongs', 'كل الأدوات، حسب مكانها')}</h2>
              <p className="muted text-[14px] leading-6">{L('Use your project for connected work, or open a standalone tool here', 'الأدوات نفسها داخل كل مرحلة من مشروعك')}</p>
            </div>
            <div className="divide-y divide-line overflow-hidden rounded-[18px] border border-line bg-card">
              {groups.map((p) => {
                const Icon = p.icon;
                const on = open === p.id;
                return (
                  <div key={p.id} data-tool-group={p.id} ref={show === p.id ? target : undefined} className={`mod-${p.tone} scroll-mt-20`}>
                    <button type="button" aria-expanded={on} onClick={() => setOpen(on ? '' : p.id)} className="flex min-h-[52px] w-full items-center gap-3 px-3.5 py-2 text-start hover:bg-surface-wash">
                      <Icon size={20} className="mod-ink shrink-0" aria-hidden="true" />
                      <span className="min-w-0 flex-1 text-[15px] font-semibold">{L(p.title, p.ar)}</span>
                      <span className="muted text-[13px] tabular">{p.tools.length}</span>
                      <ChevronDown size={18} className={`shrink-0 text-slate-400 transition-transform ${on ? 'rotate-180' : ''}`} aria-hidden="true" />
                    </button>
                    {on && <ul className="divide-y divide-line border-t border-line bg-surface-wash/40">{p.tools.map((t) => <li key={t.to}><ToolRow tool={t} tone={p.tone} standalone sub={L(t.tag, t.tagAr)} L={L} /></li>)}</ul>}
                  </div>
                );
              })}
            </div>
          </section>}
        </>
      )}
    </Page>
  );
}

const split = (to) => { const [path, search] = to.split('?'); return [path, search ? `?${search}` : '']; };

// A directory/quick job is not the previous project's workspace. Tools which
// support a project picker can opt back into one; learning/settings stay global.
export function standaloneToolUrl(to) {
  return workflowToolUrl(to);
}
