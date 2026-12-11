import { useEffect, useState } from 'react';
import { ExternalLink, Quote, Search } from 'lucide-react';
import { useStore } from '../lib/store.js';
import { hasKey } from '../lib/ai.js';
import { STANCES, stanceById, stanceCounts, stanceOf } from '../lib/stance.js';
import { liveIdOf, normDoi, runStance, setStance, stopStance, useStanceLive } from '../lib/stancerunner.js';
import { RunPlan } from './ReadingParts.jsx';

const TONE = {
  supporting: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
  contrasting: 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200',
  mentioning: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
};

/**
 * How later papers cite one paper: each citing sentence, shown in full, with
 * a supporting, contrasting or mentioning label. The AI suggests the label
 * from the sentence; the researcher can change it. No label without its sentence.
 */
export function CitationStance({ doi, title = '', year = null, L, startOpen = false }) {
  const k = normDoi(doi);
  const [all] = useStore('citeStances', {});
  const entry = (all || {})[k] || null;
  const live = useStanceLive(liveIdOf(k));
  const [filter, setFilter] = useState('all');
  const [shown, setShown] = useState(20);
  const [show, setShow] = useState(startOpen);
  useEffect(() => {
    // Opened on purpose for this DOI: look it up at once unless it was checked before.
    if (startOpen && k && !(all || {})[k]) runStance(k, { title, year });
  }, [startOpen, k]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!k) return <p className="muted text-[12px]">{L('This paper has no DOI, so its citing sentences cannot be looked up.', 'لا يوجد DOI لهذه الورقة، فلا يمكن البحث عن الجمل التي تستشهد بها.')}</p>;
  const rows = entry?.rows || [];
  const counts = stanceCounts(rows);
  const working = Boolean(live);
  const [kind, a, b] = String(live?.step || '').split(':');
  const fetchState = working && kind === 'fetch' ? 'working' : entry?.fetchedAt ? 'done' : entry?.state === 'error' ? 'error' : 'waiting';
  const labelState = working && kind === 'label' ? 'working' : !entry?.fetchedAt ? 'waiting'
    : entry.state === 'paused' ? 'paused' : entry.state === 'error' ? 'error' : counts.unlabelled && !hasKey() ? 'skipped' : entry.state === 'done' ? 'done' : 'waiting';
  const plan = [
    {
      id: 'fetch', label: L('Find the sentences that cite it (Semantic Scholar)', 'ابحث عن الجمل التي تستشهد بها (Semantic Scholar)'), state: fetchState,
      detail: fetchState === 'working' ? L(`${a || 0} citing papers read, ${b || 0} sentences so far`, `قُرئت ${a || 0} ورقة مستشهِدة، و${b || 0} جملة حتى الآن`)
        : entry?.fetchedAt ? L(`${entry.citing || 0} citing papers, ${rows.length} sentences`, `${entry.citing || 0} ورقة مستشهِدة، و${rows.length} جملة`) : '',
    },
    {
      id: 'label', label: L('Label each sentence: supporting, contrasting or mentioning (you can change any)', 'صنّف كل جملة: داعمة أو معارضة أو ذاكرة فقط (يمكنك تعديل أي تصنيف)'), state: labelState,
      detail: labelState === 'working' ? L(`From sentence ${a} of ${b}`, `من الجملة ${a} من ${b}`) : labelState === 'skipped' ? L('Add your AI key to label them.', 'أضف مفتاح الذكاء الاصطناعي لتصنيفها.') : entry?.error || '',
    },
  ];
  const start = () => runStance(k, { title, year });
  const list = rows.filter((r) => (filter === 'all' ? true : filter === 'none' ? !stanceOf(r) : stanceOf(r) === filter));

  if (!entry && !show) {
    return (
      <button type="button" className="btn-soft inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[13px]" onClick={() => { setShow(true); start(); }}>
        <Quote size={14} aria-hidden="true" /> {L('How do later papers cite it?', 'كيف تستشهد بها الأوراق اللاحقة؟')}
      </button>
    );
  }
  return (
    <div className="space-y-2">
      <RunPlan title={L('Checking how it is cited', 'فحص كيف استُشهد بها')} steps={plan} L={L} live={live} liveId={liveIdOf(k)}
        onStop={working ? () => stopStance(k) : null} onCarryOn={hasKey() ? start : null} />
      {entry?.fetchError && entry.fetchError !== 'not-found' && <p className="text-[12px] text-amber-800">{L('Semantic Scholar stopped early; what it gave is kept.', 'توقف Semantic Scholar مبكرًا، وما أعطاه محفوظ.')}</p>}
      {entry?.fetchedAt && !rows.length && <p className="muted text-[13px]">{L('Semantic Scholar has no citing sentences for this paper yet, so nothing is labelled.', 'لا توجد في Semantic Scholar جمل تستشهد بهذه الورقة بعد، فلم يُصنَّف شيء.')}</p>}
      {rows.length > 0 && (
        <>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={L('Show', 'اعرض')}>
            <button type="button" className={`chip ${filter === 'all' ? 'chip-on' : ''}`} onClick={() => setFilter('all')}>{L(`All ${rows.length}`, `الكل ${rows.length}`)}</button>
            <button type="button" className={`chip ${filter === 'contrasting' ? 'chip-on' : ''}`} onClick={() => setFilter('contrasting')}>{L(`Contrasting only ${counts.contrasting}`, `المعارضة فقط ${counts.contrasting}`)}</button>
            <button type="button" className={`chip ${filter === 'supporting' ? 'chip-on' : ''}`} onClick={() => setFilter('supporting')}>{L(`Supporting ${counts.supporting}`, `الداعمة ${counts.supporting}`)}</button>
            <button type="button" className={`chip ${filter === 'mentioning' ? 'chip-on' : ''}`} onClick={() => setFilter('mentioning')}>{L(`Mentioning ${counts.mentioning}`, `الذاكرة فقط ${counts.mentioning}`)}</button>
            {counts.unlabelled > 0 && <button type="button" className={`chip ${filter === 'none' ? 'chip-on' : ''}`} onClick={() => setFilter('none')}>{L(`Not labelled ${counts.unlabelled}`, `غير مصنفة ${counts.unlabelled}`)}</button>}
          </div>
          <ul className="space-y-2">
            {list.slice(0, shown).map((r) => {
              const s = stanceOf(r);
              const st = stanceById(s);
              return (
                <li key={r.id} className="space-y-1 rounded-[12px] border border-line p-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {st && <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${TONE[s]}`}>{L(st.en, st.ar)} · {r.user ? L('you', 'أنت') : L('AI', 'الذكاء الاصطناعي')}</span>}
                    <select className="input min-h-[32px] w-auto py-0 text-[12px]" value={r.user || ''} aria-label={L('Change the label', 'غيّر التصنيف')} onChange={(e) => setStance(k, r.id, e.target.value)}>
                      <option value="">{r.ai ? L(`AI: ${stanceById(r.ai).en}`, `الذكاء الاصطناعي: ${stanceById(r.ai).ar}`) : L('Not labelled', 'غير مصنفة')}</option>
                      {STANCES.map((x) => <option key={x.id} value={x.id}>{L(x.en, x.ar)}</option>)}
                    </select>
                  </div>
                  <blockquote className="border-s-2 border-brand-300 ps-2 text-[13px] leading-5 [overflow-wrap:anywhere]" dir="auto">“{r.text}”</blockquote>
                  <p className="muted text-[12px] leading-4 [overflow-wrap:anywhere]" dir="auto">
                    {r.citingTitle}{r.citingYear ? ` (${r.citingYear})` : ''}
                    {r.citingDoi && <> · <a className="inline-flex items-center gap-0.5 font-semibold text-brand-800 underline" href={`https://doi.org/${r.citingDoi}`} target="_blank" rel="noreferrer"><ExternalLink size={11} aria-hidden="true" /> {L('open', 'افتح')}</a></>}
                  </p>
                  {r.reason && !r.user && <p className="muted text-[12px] leading-4" dir="auto">{L('Why the AI chose it: ', 'لماذا اختارها الذكاء الاصطناعي: ')}{r.reason}</p>}
                </li>
              );
            })}
          </ul>
          {list.length > shown && <button type="button" className="btn-ghost min-h-[36px] px-3 text-[13px]" onClick={() => setShown(shown + 20)}>{L(`Show 20 more of ${list.length}`, `اعرض 20 أخرى من ${list.length}`)}</button>}
          <p className="muted text-[11px] leading-4">{L('Citing sentences from Semantic Scholar. OpenAlex lists who cites a paper but not their sentences, so those are not labelled. A label is the AI’s reading of the sentence until you change it.', 'الجمل المستشهِدة من Semantic Scholar. يذكر OpenAlex من استشهد بالورقة دون جملهم، فلا تُصنَّف. التصنيف قراءة الذكاء الاصطناعي للجملة حتى تعدّله.')}</p>
        </>
      )}
      {!working && entry && <button type="button" className="btn-ghost inline-flex min-h-[36px] items-center gap-1 px-3 text-[12px]" onClick={start}><Search size={13} aria-hidden="true" /> {L('Look again for new citing papers', 'ابحث مجددًا عن أوراق مستشهِدة جديدة')}</button>}
    </div>
  );
}
