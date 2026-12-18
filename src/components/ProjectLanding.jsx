import { Check, ChevronRight } from 'lucide-react';
import { PATHWAYS } from '../lib/pathways.js';
import { useStore } from '../lib/store.js';

/** Every tool of a stage, across the pathways, once each: for a stage the route starts after. */
export function stageTools(stageId) {
  const all = PATHWAYS.flatMap((p) => p.steps).filter((s) => s.stage === stageId).flatMap((s) => s.tools || []);
  return [...new Map(all.map((t) => [t.to, t])).values()];
}

/**
 * The project's landing page: the five stages of research, each with how far
 * it is, so the researcher sees the whole picture first and goes straight to
 * the stage they want.
 */
export default function ProjectLanding({ project, path, stages, overall, finished, L, onPick, hasPaper, analysis }) {
  const Icon = path.icon;
  const [progress] = useStore('projectProgress', {});
  const drop = !finished && project ? (progress || {})[project.id]?.drop : null;
  const line = (st) => {
    if (st.state === 'done') return L(`All ${st.steps.length} ${st.steps.length === 1 ? 'step' : 'steps'} done`, `أُنجزت كل الخطوات (${st.steps.length})`);
    if (st.state === 'before') return L('Before your starting point · open its tools', 'قبل نقطة بدايتك · افتح أدواتها');
    if (st.state === 'now') {
      if (st.id === 'research' && hasPaper) {
        // "Analysed" means every part read (reviewcoverage.js), not a counter that reached its total.
        const done = analysis?.coverage ? analysis.coverage.complete : analysis?.finished;
        return analysis && !done
          ? L(`Now · analysing your research, ${analysis.pct}%`, `الآن · أحلّل بحثك، ${analysis.pct}%`)
          : L('Now · improve it chapter by chapter', 'الآن · حسّنه فصلًا فصلًا');
      }
      const next = st.steps[st.done];
      return next ? L(`Now · ${next.en}`, `الآن · ${next.ar}`) : L('Now', 'الآن');
    }
    return L(`${st.steps.length} ${st.steps.length === 1 ? 'step' : 'steps'}`, `${st.steps.length} خطوات`);
  };
  return (
    <>
      <section className="mod-soft rounded-[20px] p-4">
        <div className="flex items-center gap-3">
          <span className="mod-solid grid h-10 w-10 shrink-0 place-items-center rounded-[12px]">
            <Icon size={20} aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold leading-6">{L(path.title, path.ar)}</span>
            <span className="block text-[13px] leading-5 opacity-80">
              {finished ? L('Every step on your route is done', 'اكتملت كل خطوات مسارك') : L(`${overall}% of your route done`, `أُنجز ${overall}% من مسارك`)}
            </span>
          </span>
          <span className="shrink-0 text-[22px] font-bold leading-none" dir="ltr">{finished ? 100 : overall}%</span>
        </div>
        {drop && drop.to === overall && (
          <p className="mt-2 text-[13px] leading-5 opacity-80">
            {L(`It was ${drop.from}%. ${drop.added} new ${drop.added === 1 ? 'step was' : 'steps were'} added to your route, so the share done went down; nothing you did was lost.`,
              `كانت ${drop.from}%. أُضيفت ${drop.added} خطوات جديدة إلى مسارك فنقصت النسبة، ولم يضع شيء مما أنجزته.`)}
          </p>
        )}
        <span className="mt-3 block h-1.5 overflow-hidden rounded-full bg-[rgb(var(--mod-solid)/0.18)]" role="progressbar" aria-valuenow={overall} aria-valuemin={0} aria-valuemax={100}>
          <span className="mod-rule block h-full rounded-full transition-all" style={{ width: `${finished ? 100 : overall}%` }} />
        </span>
      </section>

      <ol className="space-y-2" aria-label={L('The five steps of your research', 'الخطوات الخمس لبحثك')}>
        {stages.map((st) => {
          const now = st.state === 'now';
          const off = st.state === 'before';
          return (
            <li key={st.id}>
              <button type="button" onClick={() => onPick(st.id)}
                className={`flex min-h-[72px] w-full items-center gap-3 rounded-[18px] border bg-card px-4 py-3 text-start shadow-card ${now ? 'border-2 border-[rgb(var(--mod-solid)/0.45)]' : 'border-line'} ${off ? 'opacity-70' : ''}`}>
                <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-[15px] font-bold ${st.state === 'done' || now ? 'mod-solid' : 'mod-soft'}`}>
                  {st.state === 'done' ? <Check size={18} aria-hidden="true" /> : st.n}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold leading-6">{L(st.en, st.ar)}</span>
                  <span className={`block text-[13px] leading-5 ${now ? 'mod-ink font-semibold' : 'muted'}`}>{line(st)}</span>
                  {st.pct != null && (
                    <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" aria-hidden="true">
                      <span className="mod-rule block h-full rounded-full" style={{ width: `${st.pct}%` }} />
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-end">
                  <span className="block text-[17px] font-bold leading-6" dir="ltr">{st.pct == null ? '–' : `${st.pct}%`}</span>
                </span>
                <ChevronRight size={18} className="flip-rtl shrink-0 text-slate-400" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ol>
    </>
  );
}
