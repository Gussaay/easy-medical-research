import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Circle, ExternalLink, Map as MapIcon } from 'lucide-react';
import { Fold } from './ReadingParts.jsx';
import { useArabic } from '../lib/lang.js';
import { useStore } from '../lib/store.js';
import { PROSPERO_ITEMS, PROSPERO_URL, journeyProgress, templateSteps } from '../lib/journeys.js';

// One numbered journey: pick a starting template, see the steps in order,
// open the tool for each step, and tick a step when you have done it.
// Ticks are the user's own; the app never ticks a step for them.
export default function Journey({ id, title, titleAr, steps, templates, onTemplate, startOpen = false }) {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const [journeys, setJourneys] = useStore('journeys', {});
  const mine = journeys[id] || {};
  const template = mine.template || templates[0].id;
  const [open, setOpen] = useState(startOpen);
  const [lesson, setLesson] = useState(null);
  const t = templates.find((x) => x.id === template) || templates[0];
  // A template without its own step list (the thesis structures) keeps every step.
  const shown = t.steps ? templateSteps(t.id, steps, templates) : steps;
  const progress = journeyProgress(shown, mine.done || {});
  const save = (change) => setJourneys({ ...journeys, [id]: { ...mine, ...change } });
  const tick = (stepId) => save({ done: { ...(mine.done || {}), [stepId]: !mine.done?.[stepId] } });
  const prospero = mine.prospero || {};

  return (
    <Fold icon={MapIcon} open={open} onToggle={() => setOpen(!open)}
      title={L(title, titleAr)}
      note={progress.finished ? L('Every step ticked', 'كل الخطوات مُنجزة')
        : L(`${progress.done} of ${progress.total} steps ticked`, `${progress.done} من ${progress.total} خطوات مُنجزة`)}>
      <div className="flex flex-wrap gap-2" role="group" aria-label={L('Starting template', 'القالب')}>
        {templates.map((x) => (
          <button key={x.id} className={x.id === template ? 'btn-primary min-h-[38px] px-3 text-sm' : 'btn-soft min-h-[38px] px-3 text-sm'}
            onClick={() => { save({ template: x.id }); onTemplate?.(x.id); }}>{L(x.en, x.ar)}</button>
        ))}
      </div>
      {t.note && <p className="muted text-[13px]">{L(t.note, t.noteAr)}</p>}
      <ol className="space-y-2">
        {shown.map((s, i) => {
          const done = !!mine.done?.[s.id];
          const next = progress.next === s.id;
          const block = t.blocks?.[s.id];
          return (
            <li key={s.id} className={`rounded-2xl p-3 ${next ? 'bg-brand-50' : 'bg-slate-50'}`}>
              <div className="flex items-start gap-2">
                <button type="button" aria-pressed={done} aria-label={L(done ? 'Mark as not done' : 'Mark as done', done ? 'ألغِ الإنجاز' : 'علّم كمُنجز')}
                  onClick={() => tick(s.id)} className="mt-0.5 shrink-0">
                  {done ? <CheckCircle2 size={22} className="text-emerald-600" /> : <Circle size={22} className="text-slate-400" />}
                </button>
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-bold">{i + 1}. {L(s.en, s.ar)}{block ? <span className="muted text-[12px] font-semibold"> · {L(block[0], block[1])}</span> : null}
                    {next && <span className="ms-2 rounded-full bg-brand-700 px-2 py-0.5 text-[11px] font-bold text-white">{L('Next', 'التالي')}</span>}</p>
                  <div className="flex flex-wrap gap-x-3 gap-y-1">
                    {s.tools.map((tool) => (
                      <Link key={tool.to + tool.en} to={tool.to} className="text-sm font-bold text-brand-800 underline">{L(tool.en, tool.ar)}</Link>
                    ))}
                    <button type="button" className="text-sm font-semibold text-slate-600 underline" onClick={() => setLesson(lesson === s.id ? null : s.id)}>
                      {lesson === s.id ? L('Hide the how-to', 'أخفِ الشرح') : L('How to do this step', 'كيف تنجز هذه الخطوة')}
                    </button>
                  </div>
                  {lesson === s.id && <p className="text-[13px] leading-relaxed">{L(s.say, s.sayAr)}</p>}
                  {s.prospero && (
                    <div className="space-y-1.5 rounded-xl bg-white p-2.5">
                      <p className="text-[13px] font-bold">{L('What the PROSPERO form asks for', 'ما يطلبه نموذج PROSPERO')}</p>
                      {PROSPERO_ITEMS.map(([en, ar], k) => (
                        <label key={en} className="flex items-center gap-2 text-[13px]">
                          <input type="checkbox" checked={!!prospero[k]} onChange={() => save({ prospero: { ...prospero, [k]: !prospero[k] } })} /> {L(en, ar)}
                        </label>
                      ))}
                      <a href={PROSPERO_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-bold text-brand-800 underline">
                        {L('Open PROSPERO', 'افتح PROSPERO')} <ExternalLink size={14} />
                      </a>
                      <p className="muted text-[12px]">{L('The form on the PROSPERO site is the one to follow; this list helps you gather the answers first.', 'النموذج على موقع PROSPERO هو المرجع؛ هذه القائمة تساعدك على تجهيز الإجابات أولًا.')}</p>
                    </div>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      <p className="muted text-[12px]">{L('You tick each step yourself. The app never marks a step as done for you.', 'أنت من يعلّم كل خطوة. التطبيق لا يعلّم أي خطوة نيابةً عنك.')}</p>
    </Fold>
  );
}
