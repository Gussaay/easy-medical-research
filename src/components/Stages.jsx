import { Check } from 'lucide-react';
import { STAGES, pathwayStages, stagesOf } from '../lib/pathways.js';

// "Stages 3 to 5: writing the research, the paper, publishing" under a pathway's name.
export function StageRange({ pathway, L }) {
  const list = pathwayStages(pathway);
  if (!list.length) return null;
  const first = list[0].n;
  const last = list[list.length - 1].n;
  const span = first === last ? L(`Stage ${first}`, `المرحلة ${first}`)
    : last - first === 1 ? L(`Stages ${first} and ${last}`, `المرحلتان ${first} و${last}`)
      : L(`Stages ${first} to ${last}`, `المراحل من ${first} إلى ${last}`);
  return (
    <span className="mod-ink block text-[12px] font-medium leading-5">
      {span}: {list.map((x) => L(x.en, x.ar)).join(L(', ', '، '))}
    </span>
  );
}

// The five stages as a row of pills on a project: the ones this route covers, with the
// ones done ticked and the current one filled. Stages the route skips are shown faded.
// With onPick, each stage on the route is a button that opens its page, and the page
// being shown is outlined.
export function StageStrip({ route, at, L, shown, onPick }) {
  const covered = stagesOf(route).map((x) => x.id);
  const current = route[at]?.stage;
  const doneAll = at >= route.length;
  const reached = new Set(route.slice(0, at).map((s) => s.stage));
  return (
    <ol className="flex flex-wrap gap-1.5" aria-label={L('Stages of research', 'مراحل البحث')}>
      {STAGES.map((x) => {
        const inRoute = covered.includes(x.id);
        const isNow = !doneAll && x.id === current;
        const isDone = inRoute && (doneAll || (reached.has(x.id) && x.id !== current));
        const isShown = inRoute && shown === x.id;
        const look = `inline-flex min-h-[32px] items-center gap-1 rounded-full px-2.5 text-[12px] leading-4 ${
          !inRoute ? 'border border-dashed border-line text-slate-400'
            : isNow ? 'mod-solid font-semibold'
              : 'mod-soft font-medium'} ${isShown ? 'ring-2 ring-offset-1 ring-[rgb(var(--mod-solid))]' : ''}`;
        const inside = (
          <>
            {isDone ? <Check size={13} aria-hidden="true" /> : <span className="tabular" aria-hidden="true">{x.n}</span>}
            <span>{L(x.en, x.ar)}</span>
            {!inRoute && <span className="sr-only">{L('(not on this route)', '(ليست في هذا المسار)')}</span>}
          </>
        );
        return (
          <li key={x.id} aria-current={isNow ? 'step' : undefined}>
            {onPick && inRoute ? (
              <button type="button" onClick={() => onPick(x.id)} className={look} aria-pressed={isShown}
                aria-label={L(`Open stage ${x.n}: ${x.en}`, `افتح المرحلة ${x.n}: ${x.ar}`)}>
                {inside}
              </button>
            ) : <span className={look}>{inside}</span>}
          </li>
        );
      })}
    </ol>
  );
}
