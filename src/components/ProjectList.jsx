import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Trash2 } from 'lucide-react';
import { useStore } from '../lib/store.js';
import DeleteProjectDialog from './DeleteProject.jsx';
import { PATHWAYS, doneIn, pathwayById, positionIn, routeFor, stageById } from '../lib/pathways.js';
import { StageRange } from './Stages.jsx';
import { STALL_DAYS, daysOn } from '../lib/nudge.js';

// Short pathway names for the chip on each project row.
const SHORT = { develop: ['New study', 'دراسة جديدة'], enhance: ['Improve', 'تحسين'], publish: ['Publish', 'نشر'] };

/** Where a project stands on its pathway. */
export function projectWhere(x) {
  const p = pathwayById(x.pathway);
  const route = p && x.guide?.start ? routeFor(p, x.guide.start) : [];
  const at = positionIn(route, x.guide?.log);
  return { p, route, at, done: doneIn(route, x.guide?.log), step: route[at] };
}

/** The projects, the most recent first; with none, the pathways to start one. */
export default function ProjectList({ L }) {
  const [projects] = useStore('projects', []);
  const [stepSeen] = useStore('stepSeen', {});
  const [progress] = useStore('projectProgress', {});
  // The project whose deletion is being confirmed, if any: the row's bin opens it.
  const [toDelete, setToDelete] = useState(null);
  const now = Date.now();
  const sorted = [...projects].sort((a, b) => (b.updated || 0) - (a.updated || 0));
  const where = projectWhere;
  return (
    <>
      {projects.length > 0 ? (
        <ul className="overflow-hidden rounded-[16px] border border-line bg-card">
          {sorted.map((x, i) => {
            const { p, route, at, done, step } = where(x);
            const waited = step ? daysOn((stepSeen || {})[x.id], step.id, now) : 0;
            const status = !p
              ? L('Choose a pathway', 'اختر مسارًا')
              : !route.length
                ? L('Not started yet', 'لم يبدأ بعد')
                : !step
                  ? L('All steps done', 'اكتملت كل الخطوات')
                  : L(`Stage ${stageById(step.stage)?.n} · Step ${at + 1} of ${route.length} · ${step.en}`, `المرحلة ${stageById(step.stage)?.n} · الخطوة ${at + 1} من ${route.length} · ${step.ar}`);
            // The same number the project page shows; before the page is opened, the share of steps done.
            const kept = (progress || {})[x.id];
            const pct = kept && kept.total === route.length ? kept.pct : (route.length ? Math.round((done / route.length) * 100) : 0);
            const untitled = !x.name || PATHWAYS.some((q) => q.title === x.name);
            const short = p ? SHORT[p.id] : null;
            return (
              <li key={x.id} className={`${p ? `mod-${p.tone}` : ''} ${i ? 'border-t border-line' : ''}`}>
                <div className="flex items-center">
                <Link to={`/project/${x.id}`} className="flex min-h-[64px] min-w-0 flex-1 items-center gap-3 px-3.5 py-2.5 hover:bg-surface-wash">
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className={`line-clamp-2 min-w-0 break-words text-[15px] font-semibold leading-6 ${untitled ? 'text-slate-500' : ''}`} dir="auto">
                        {untitled ? L('Untitled project', 'مشروع بلا اسم') : x.name}
                      </span>
                      {short && (
                        <span className="mod-soft shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold leading-4">{L(short[0], short[1])}</span>
                      )}
                      {waited >= STALL_DAYS && (
                        <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold leading-4 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100">{L(`${waited} days`, `${waited} أيام`)}</span>
                      )}
                    </span>
                    <span className="muted block truncate text-[12px] leading-5">{status}</span>
                    {route.length > 0 && (
                      <span className="mt-1 flex items-center gap-2">
                        <span className="block h-1 flex-1 overflow-hidden rounded-full bg-[rgb(var(--mod-solid)/0.15)]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={L('Share of the route done', 'نسبة المنجز من المسار')}>
                          <span className="mod-rule block h-full rounded-full" style={{ width: `${pct}%` }} />
                        </span>
                        <span className="muted shrink-0 text-[11px] leading-4 tabular">{pct !== Math.round((done / route.length) * 100)
                          ? L(`${pct}% with chapter work · ${done} of ${route.length} steps finished`, `${pct}% مع عمل الفصول · ${done} من ${route.length} خطوات مكتملة`)
                          : L(`${pct}% · ${done} of ${route.length} steps`, `${pct}% · ${done} من ${route.length} خطوات`)}</span>
                      </span>
                    )}
                  </span>
                  <ChevronRight size={18} className="flip-rtl shrink-0 text-slate-400" aria-hidden="true" />
                </Link>
                <button type="button" onClick={() => setToDelete(x)} data-delete-project={x.id}
                  aria-label={L(`Delete ${x.name || 'this project'}`, `احذف ${x.name || 'هذا المشروع'}`)}
                  title={L('Delete this project', 'احذف هذا المشروع')}
                  className="me-1 grid h-12 w-12 shrink-0 place-items-center rounded-full text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-900/30">
                  <Trash2 size={18} aria-hidden="true" />
                </button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <>
          <p className="muted text-[14px] leading-[22px]">
            {L('Pick the pathway that fits where you are. You can add more projects later.', 'اختر المسار الذي يناسب ما وصلت إليه. يمكنك إضافة مشاريع أخرى لاحقًا.')}
          </p>
          <ul className="overflow-hidden rounded-[16px] border border-line bg-card">
            {PATHWAYS.map((p, i) => {
              const Icon = p.icon;
              return (
                <li key={p.id} className={`mod-${p.tone} ${i ? 'border-t border-line' : ''}`}>
                  <Link to={`/project/new?path=${p.id}`} className="flex min-h-[60px] items-center gap-3 px-3.5 py-2 hover:bg-surface-wash">
                    <span className="mod-solid grid h-9 w-9 shrink-0 place-items-center rounded-[11px]"><Icon size={18} aria-hidden="true" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold leading-6">{L(p.title, p.ar)}</span>
                      <span className="muted block truncate text-[12px] leading-4">{L(p.tag, p.tagAr)}</span>
                      <StageRange pathway={p} L={L} />
                    </span>
                    <ChevronRight size={18} className="flip-rtl shrink-0 text-slate-400" aria-hidden="true" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <DeleteProjectDialog project={toDelete} L={L} open={Boolean(toDelete)} onClose={() => setToDelete(null)} onDeleted={() => setToDelete(null)} />
    </>
  );
}
