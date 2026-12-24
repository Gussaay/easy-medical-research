import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Pause, Play, Undo2, X } from 'lucide-react';
import { CopyButton, ErrorNote } from '../ui.jsx';
import { DualScreening } from '../DualScreening.jsx';
import { hasKey } from '../../lib/ai.js';
import { sourceName } from '../../lib/pipeline.js';
import { acceptSuggestions, decide, patchPipeline, pausePipeline, runScreen } from '../../lib/pipelinerunner.js';
import { rankQueue, stopPoint, whyRanked } from '../../lib/screening.js';
import { EXCLUDE_REASONS, labelledOf } from '../../lib/studies.js';
import { RecordRow, cite } from './ReviewRows.jsx';

const words = (text) => String(text || '').split(',').map((w) => w.trim()).filter(Boolean);

/** The abstract with the words you look for marked, green to include and red to exclude. */
function Marked({ text, include, exclude }) {
  const inc = words(include); const exc = words(exclude);
  if (!inc.length && !exc.length) return text;
  const pattern = new RegExp(`(${[...inc, ...exc].map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return text.split(pattern).map((part, i) => {
    const same = (w) => w.toLowerCase() === part.toLowerCase();
    if (inc.some(same)) return <mark key={i} className="rounded bg-green-200 px-0.5">{part}</mark>;
    if (exc.some(same)) return <mark key={i} className="rounded bg-red-200 px-0.5">{part}</mark>;
    return part;
  });
}

/**
 * Screening, one record at a time. The order learns from your decisions, the stop rule counts the
 * excludes in a row, and every decision is kept with the review, so leaving the page loses nothing.
 */
export default function ScreenPart({ p, abstracts, live, L, arabic }) {
  const [view, setView] = useState('next');
  const [shown, setShown] = useState(30);
  const [reason, setReason] = useState(EXCLUDE_REASONS[0]);
  const card = useRef(null);
  const screen = p.screen || {};
  const pool = useMemo(() => p.records.map((r) => ({ ...r, abstract: abstracts[r.id] || '' })), [p.records, abstracts]);
  const labelled = useMemo(() => {
    const byId = new Map(pool.map((r) => [r.id, r]));
    return labelledOf(p, abstracts).map((x) => ({ ...x, paper: byId.get(x.paper.id) }));
  }, [p, pool, abstracts]);
  const learned = labelled.some((x) => x.label === 'include');
  const queue = useMemo(() => {
    const q = rankQueue(pool, labelled);
    if (learned) return q;
    // Before the first include there is nothing to learn from, so what the AI suggests including comes first.
    const order = { include: 0, unsure: 1, exclude: 2 };
    return [...q].sort((a, b) => (order[screen[a.paper.id]?.ai] ?? 3) - (order[screen[b.paper.id]?.ai] ?? 3));
  }, [pool, labelled, learned, screen]);
  const stop = stopPoint(labelled, queue, pool.length);
  const current = queue[0]?.paper || null;
  const s = current ? screen[current.id] || {} : {};
  const why = current ? whyRanked(current, labelled, 4, pool) : [];
  const lists = {
    list: queue.map((q) => q.paper),
    unsure: queue.map((q) => q.paper).filter((r) => screen[r.id]?.ai === 'unsure'),
    include: pool.filter((r) => screen[r.id]?.decision === 'include'),
    exclude: pool.filter((r) => screen[r.id]?.decision === 'exclude'),
  };
  const suggested = pool.filter((r) => screen[r.id]?.ai).length;
  const chip = (on) => `chip ${on ? 'chip-on' : ''}`;
  const last = labelled[labelled.length - 1];
  const choose = (decision) => {
    if (!current) return;
    decide(p.id, current.id, decision, decision === 'exclude' ? reason : s.ai === 'include' ? s.aiReason || '' : '');
  };
  // The next record starts at its own top, not where the last abstract was scrolled to.
  useEffect(() => {
    const el = card.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'start' });
  }, [current?.id]);
  const patch = (change) => patchPipeline(p.id, (x) => ({ ...x, ...change }));
  const log = [...labelled.map((x) => `${x.label.toUpperCase()}${x.reason ? ` (${x.reason})` : ''}\t${x.paper.title}`), ...(stop.reached ? ['', stop.methods] : [])].join('\n');

  return (
    <>
      <details className="rounded-[14px] border border-line p-3" >
        <summary className="cursor-pointer text-[13px] font-semibold">{L('Your criteria', 'معاييرك')}{!p.include && !p.exclude && <span className="muted font-normal"> {L('(not written yet)', '(لم تُكتب بعد)')}</span>}</summary>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <label className="block text-[13px] font-semibold">{L('Include if', 'تُشمل إذا')}
            <textarea className="input mt-1 w-full" rows={2} dir="auto" value={p.include} onChange={(e) => patch({ include: e.target.value })} placeholder={L('Children under 5; zinc given; RCT or cohort; 2000 onwards', 'أطفال دون الخامسة؛ أُعطي الزنك؛ تجربة عشوائية أو أترابية؛ من 2000')} />
          </label>
          <label className="block text-[13px] font-semibold">{L('Exclude if', 'تُستبعد إذا')}
            <textarea className="input mt-1 w-full" rows={2} dir="auto" value={p.exclude} onChange={(e) => patch({ exclude: e.target.value })} placeholder={L('Adults only; animal studies; reviews; letters', 'بالغون فقط؛ دراسات حيوانية؛ مراجعات؛ رسائل')} />
          </label>
          <label className="block text-[13px] font-semibold">{L('Mark these words green', 'ميّز هذه الكلمات بالأخضر')}
            <input className="input mt-1 w-full" value={p.markIn || ''} onChange={(e) => patch({ markIn: e.target.value })} placeholder={L('zinc, children', 'zinc, children')} />
          </label>
          <label className="block text-[13px] font-semibold">{L('Mark these words red', 'ميّز هذه الكلمات بالأحمر')}
            <input className="input mt-1 w-full" value={p.markOut || ''} onChange={(e) => patch({ markOut: e.target.value })} placeholder={L('rats, adults', 'rats, adults')} />
          </label>
        </div>
      </details>

      <div className="flex flex-wrap gap-2">
        {p.screening === 'working' && live
          ? <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px]" onClick={() => pausePipeline(p.id)}><Pause size={14} aria-hidden="true" /> {L('Pause', 'إيقاف مؤقت')}</button>
          : hasKey() && suggested < pool.length && queue.length > 0 && (
            <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px]" disabled={!p.include.trim() && !p.exclude.trim()} onClick={() => runScreen(p.id)}>
              <Play size={14} aria-hidden="true" /> {suggested ? L(`Carry on suggesting (${suggested} of ${pool.length})`, `تابع الاقتراح (${suggested} من ${pool.length})`) : L('Let the AI suggest', 'دع الذكاء الاصطناعي يقترح')}
            </button>
          )}
        {lists.list.some((r) => ['include', 'exclude'].includes(screen[r.id]?.ai)) && (
          <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1 px-3 text-[13px]" onClick={() => acceptSuggestions(p.id)}><Check size={14} aria-hidden="true" /> {L('Accept the include and exclude suggestions', 'اقبل اقتراحات الشمول والاستبعاد')}</button>
        )}
      </div>
      {p.screenError && <ErrorNote error={p.screenError} />}
      {suggested > 0 && <p className="muted text-[12px] leading-4">{L('The AI only suggests, from the title and abstract. Nothing is included or excluded until you decide.', 'الذكاء الاصطناعي يقترح فقط من العنوان والملخص. لا تُشمل دراسة ولا تُستبعد حتى تقرر أنت.')}</p>}

      <div className="flex flex-wrap gap-2">
        {[['next', L('One at a time', 'واحدة تلو الأخرى'), null], ['list', L('To screen', 'بانتظار الفرز'), lists.list.length], ['unsure', L('Unsure', 'غير متأكد'), lists.unsure.length], ['include', L('Included', 'مشمولة'), lists.include.length], ['exclude', L('Excluded', 'مستبعدة'), lists.exclude.length]]
          .filter(([k, , n]) => k !== 'unsure' || n)
          .map(([k, label, n]) => <button key={k} type="button" aria-pressed={view === k} className={chip(view === k)} onClick={() => { setView(k); setShown(30); }}>{label}{n == null ? '' : ` (${n})`}</button>)}
      </div>

      {view === 'next' && stop.reached && current && (
        <div className="space-y-2 rounded-[14px] bg-green-50 p-3 text-[13px] leading-5 text-green-900">
          <p className="font-semibold">{L('You can stop screening here.', 'يمكنك إيقاف الفرز هنا.')} {L(`${stop.streak} excluded in a row; the rule for ${stop.total} records is ${stop.needed}. ${stop.left} stay unscreened.`, `${stop.streak} مستبعدة على التوالي، والقاعدة لـ${stop.total} سجل هي ${stop.needed}. يبقى ${stop.left} دون فرز.`)}</p>
          {stop.nextScore != null && stop.nextScore > 0.5 && <p>{L('The next record still looks relevant, so screening a few more is safer.', 'السجل التالي ما زال يبدو ذا صلة، ففرز المزيد أسلم.')}</p>}
          <CopyButton text={stop.methods} label={L('Copy the sentence for your methods', 'انسخ جملة المنهجية')} />
        </div>
      )}

      {view === 'next' && current && (
        <article ref={card} className="scroll-mt-20 space-y-2 rounded-[16px] border-2 border-[rgb(var(--mod-solid)/0.35)] p-3.5">
          <p className="muted text-[12px]">
            {L(`${queue.length} to go`, `بقي ${queue.length}`)}{learned && why.length > 0 ? ` · ${L(`up here for: ${why.join(', ')}`, `قُدّمت بسبب: ${why.join('، ')}`)}` : ''}
          </p>
          <h3 className="text-[17px] font-semibold leading-6 [overflow-wrap:anywhere]" dir="auto">{current.title}</h3>
          <p className="muted text-[12px] leading-4">{cite(current)} · {current.sources.map((x) => sourceName(x, arabic)).join(', ')}</p>
          {s.ai && <p className="text-[13px] leading-5"><span className="font-semibold">{L('The AI suggests', 'يقترح الذكاء الاصطناعي')}: {{ include: L('include', 'شمول'), exclude: L('exclude', 'استبعاد'), unsure: L('unsure', 'غير متأكد') }[s.ai]}</span>{s.aiReason ? `. ${s.aiReason}` : ''}</p>}
          {current.abstract
            ? <p className="max-h-72 overflow-y-auto text-[14px] leading-6" dir="auto"><Marked text={current.abstract} include={p.markIn} exclude={p.markOut} /></p>
            : <p className="muted text-[13px]">{L('No abstract. Judge by the title, or open the paper before you decide.', 'لا يوجد ملخص. احكم من العنوان أو افتح الورقة قبل القرار.')}</p>}
          <label className="flex items-center gap-2 text-[13px] font-semibold">
            <span className="shrink-0">{L('If excluded, because', 'سبب الاستبعاد')}</span>
            <select className="input min-h-[40px] min-w-0 flex-1 py-1 text-[13px]" value={reason} onChange={(e) => setReason(e.target.value)}>
              {EXCLUDE_REASONS.map((x) => <option key={x}>{x}</option>)}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn-soft min-h-[52px] text-[16px]" onClick={() => choose('exclude')}><X size={19} aria-hidden="true" /> {L('Exclude', 'استبعد')}</button>
            <button type="button" className="mod-solid inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full text-[16px] font-semibold" onClick={() => choose('include')}><Check size={19} aria-hidden="true" /> {L('Include', 'اشمل')}</button>
          </div>
        </article>
      )}
      {view === 'next' && !current && <p className="rounded-[14px] bg-surface-wash p-3 text-[14px] font-semibold">{L('Every record is decided.', 'حُسمت كل السجلات.')}</p>}
      {view === 'next' && last && (
        <button type="button" className="btn-ghost min-h-[40px] w-full text-[13px]" onClick={() => decide(p.id, last.paper.id, null)}><Undo2 size={14} aria-hidden="true" /> {L('Undo the last decision', 'تراجع عن آخر قرار')}</button>
      )}

      {view !== 'next' && (
        <>
          <ul className="space-y-2">
            {lists[view].slice(0, shown).map((r) => <RecordRow key={r.id} r={r} s={screen[r.id] || {}} abstract={abstracts[r.id]} L={L} arabic={arabic} onDecide={(d) => decide(p.id, r.id, d, d === 'exclude' ? screen[r.id]?.aiReason || reason : undefined)} />)}
          </ul>
          {lists[view].length > shown && <button type="button" className="btn-ghost min-h-[40px] w-full text-[13px]" onClick={() => setShown(shown + 30)}>{L(`Show more (${lists[view].length - shown} left)`, `اعرض المزيد (بقي ${lists[view].length - shown})`)}</button>}
          {!lists[view].length && <p className="muted text-[13px]">{L('Nothing here yet.', 'لا شيء هنا بعد.')}</p>}
        </>
      )}

      <details className="rounded-[14px] border border-line p-3 text-[13px] leading-5">
        <summary className="cursor-pointer font-semibold">{L('When to stop, and the screening log', 'متى تتوقف، وسجل الفرز')}</summary>
        <div className="mt-2 space-y-2">
          <p>{stop.included === 0
            ? L(`The stop rule starts after your first include: stop once ${stop.needed} records in a row are excluded. For ${stop.total} records that is a tenth of the set, at least 5 and at most 50.`, `تبدأ قاعدة التوقف بعد أول شمول: توقف عندما تُستبعد ${stop.needed} سجلات متتالية.`)
            : L(`${stop.streak} excluded in a row since your last include. The rule for ${stop.total} records is ${stop.needed} in a row.`, `${stop.streak} مستبعدة على التوالي منذ آخر شمول. القاعدة لـ${stop.total} سجل هي ${stop.needed}.`)}</p>
          {labelled.length > 0 && <CopyButton text={log} label={L('Copy the screening log', 'انسخ سجل الفرز')} />}
        </div>
      </details>
      <DualScreening labelled={labelled} topic={p.topic} />
    </>
  );
}
