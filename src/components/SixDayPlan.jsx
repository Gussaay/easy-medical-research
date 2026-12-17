import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays } from 'lucide-react';
import { useArabic } from '../lib/lang.js';
import { useStore } from '../lib/store.js';
import { saveToDevice } from '../lib/saveFile.js';
import { SIX_DAY, sixDayCalendar, sixDayProgress } from '../lib/writingPlans.js';

// A six-day plan for a proposal's first draft, with progress and a calendar
// file of daily reminders that the researcher adds to their own calendar.
export default function SixDayPlan({ title = '' }) {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const [ticks, setTicks] = useStore('sixDayPlan', {});
  const t = ticks && typeof ticks === 'object' ? ticks : {};
  const p = sixDayProgress(t);
  const [note, setNote] = useState('');
  return (
    <details className="card">
      <summary className="flex cursor-pointer items-center gap-1.5 font-extrabold"><CalendarDays size={18} aria-hidden="true" /> {L('Six-day plan for a first draft', 'خطة ستة أيام لمسودة أولى')}</summary>
      <div className="mt-2 space-y-2">
        <p className="text-sm">{L(`${p.done} of ${p.total} steps done${p.today ? `. Day ${p.today} is next.` : '. All six days done.'}`, `أُنجز ${p.done} من ${p.total} خطوة${p.today ? `. اليوم ${p.today} هو التالي.` : '. اكتملت الأيام الستة.'}`)}</p>
        <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-brand-700" style={{ width: `${p.percent}%` }} /></div>
        {SIX_DAY.map((d) => (
          <div key={d.day} className={`rounded-xl border p-2 ${p.today === d.day ? 'border-brand-300 bg-brand-50/40' : 'border-slate-200'}`}>
            <p className="flex items-center justify-between font-bold">{L(`Day ${d.day}: ${d.en}`, `اليوم ${d.day}: ${d.ar}`)} <Link to={d.to} className="text-[13px] text-brand-800 underline">{L('Open', 'افتح')}</Link></p>
            {d.tasks.map(([en, ar], i) => (
              <label key={en} className="mt-1 flex items-start gap-1.5 text-[13px]">
                <input type="checkbox" className="mt-0.5" checked={Boolean(t[`${d.day}.${i}`])} onChange={(e) => setTicks({ ...t, [`${d.day}.${i}`]: e.target.checked })} /> {L(en, ar)}
              </label>
            ))}
          </div>
        ))}
        <button className="btn-soft" onClick={async () => {
          try { setNote(await saveToDevice(new Blob([sixDayCalendar(new Date(), { arabic, title })], { type: 'text/calendar' }), 'six-day-plan.ics')); } catch (e) { setNote(e.message); }
        }}><CalendarDays size={16} /> {L('Add daily reminders to my calendar', 'أضف تذكيرات يومية إلى تقويمي')}</button>
        {note && <p className="text-sm font-semibold text-brand-900">{note}</p>}
        <p className="muted text-[12px]">{L('Six days gives a first draft for your supervisor, not a finished proposal. The reminders file opens in your own calendar app; the app sends nothing.', 'ستة أيام تعطي مسودة أولى لمشرفك، لا مقترحًا نهائيًا. ملف التذكيرات يُفتح في تطبيق التقويم لديك؛ التطبيق لا يرسل شيئًا.')}</p>
      </div>
    </details>
  );
}
