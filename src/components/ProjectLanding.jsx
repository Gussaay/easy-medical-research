import { ArrowRight, Check, ChevronRight } from 'lucide-react';
import { useStore } from '../lib/store.js';
import { positionIn } from '../lib/pathways.js';
import { countWords } from '../lib/checkcount.js';
import { useOneCheck } from '../lib/useOneCheck.js';

/**
 * The project's page: the six stages, each with how far it is. The one to work on now
 * holds the page's only main button; any other opens with a tap.
 */
export default function ProjectLanding({ project, stages, overall, finished, L, onPick, hasPaper, analysis }) {
  const design = project?.manuscript?.analysis?.design;
  // The same count as the check on the document's own page.
  const check = useOneCheck(hasPaper ? project : null);
  const [progress] = useStore('projectProgress', {});
  const [notes] = useStore('workNotes', {});
  const drop = !finished && project ? (progress || {})[project.id]?.drop : null;
  // The steps the paper's own page works through together, while any is left.
  const improving = (st) => hasPaper && st.steps.some((x) => x.improve && !(project.guide?.log || []).some((l) => l.step === x.id));
  const line = (st) => {
    if (st.state === 'done') return L(st.steps.length === 1 ? 'Done' : `All ${st.steps.length} steps done`, `أُنجزت كل الخطوات (${st.steps.length})`);
    // A stage outside the route never says "not needed" while its own work says something is left there.
    const left = !st.steps.length && (notes || {})[project?.id]?.aside?.[st.id];
    if (left) return L(`Not a step for you, but worth a look: ${left.en}`, `ليست خطوة لك، لكنها تستحق نظرة: ${left.ar}`);
    if (st.state === 'before') return L('Not part of your current route', 'غير لازمة لما بدأت به');
    if (st.state === 'now') {
      if (improving(st) && analysis?.review?.asking) return L('Waiting for your answer: may the free AI read this paper?', 'بانتظار جوابك: هل يقرأ الذكاء المجاني هذه الورقة؟');
      if (improving(st)) {
        // "Analysed" means every part read (reviewcoverage.js), not a counter that reached its total.
        const done = analysis?.coverage ? analysis.coverage.complete : analysis?.finished;
        return analysis && !done
          ? L(`Reading your document, ${analysis.pct}%${check ? ` · ${countWords(check).en}` : ''}`, `أقرأ مستندك، ${analysis.pct}%${check ? ` · ${countWords(check).ar}` : ''}`)
          : check ? L(countWords(check).en, countWords(check).ar) : L('Check my document', 'افحص مستندي');
      }
      const next = st.steps[positionIn(st.steps, project.guide?.log, project.guide?.ahead)];
      const note = next && (notes || {})[project.id]?.steps?.[next.id];
      return next ? L(`${next.en}${note ? `: ${note.en}` : ''}`, `${next.ar}${note ? `: ${note.ar}` : ''}`) : '';
    }
    return L(st.say, st.sayAr);
  };
  return (
    <>
      <section className="mod-soft rounded-[20px] p-4">
        <div className="flex items-end justify-between gap-3">
          <span className="min-w-0 text-[14px] leading-5 opacity-80">
            {[design && L(design.en, design.ar), finished ? L('Every step is done', 'اكتملت كل الخطوات') : L('Done so far', 'المنجز حتى الآن')].filter(Boolean).join(' · ')}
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

      <ol className="space-y-2" aria-label={L('The stages of your project', 'مراحل مشروعك')}>
        {stages.map((st) => {
          const now = st.state === 'now';
          const off = st.state === 'before';
          return (
            <li key={st.id}>
              <button type="button" onClick={() => onPick(st.id)}
                data-stage={st.id} aria-current={now ? 'step' : undefined}
                className={`flex min-h-[72px] w-full flex-wrap items-center gap-3 rounded-[18px] border bg-card px-4 py-3 text-start shadow-card ${now ? 'border-2 border-[rgb(var(--mod-solid)/0.45)]' : 'border-line'} ${off ? 'opacity-70' : ''}`}>
                <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-[15px] font-bold ${st.state === 'done' || now ? 'mod-solid' : 'mod-soft'}`}>
                  {st.state === 'done' ? <Check size={18} aria-hidden="true" /> : st.n}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold leading-6">{L(st.en, st.ar)}</span>
                  <span className={`block text-[13px] leading-5 ${now ? '' : 'muted'}`}>{line(st)}</span>
                  {st.pct != null && (
                    <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" aria-hidden="true">
                      <span className="mod-rule block h-full rounded-full" style={{ width: `${st.pct}%` }} />
                    </span>
                  )}
                </span>
                {st.pct != null && <span className="muted shrink-0 text-[14px] font-semibold leading-6" dir="ltr">{st.pct}%</span>}
                {now ? (
                  <span className="mod-solid flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full text-[15px] font-semibold">
                    {improving(st) ? L('Open my document', 'افتح مستندي') : L('Carry on', 'تابع')} <ArrowRight size={17} className="flip-rtl" aria-hidden="true" />
                  </span>
                ) : <ChevronRight size={18} className="flip-rtl shrink-0 text-slate-400" aria-hidden="true" />}
              </button>
            </li>
          );
        })}
      </ol>
    </>
  );
}
