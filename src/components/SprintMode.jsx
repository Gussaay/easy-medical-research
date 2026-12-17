import { Link } from 'react-router-dom';
import { CircleCheck, Lock, Timer } from 'lucide-react';
import { useArabic } from '../lib/lang.js';
import { useStore } from '../lib/store.js';
import { SPRINT, sprintClock, sprintGates } from '../lib/writingPlans.js';

// One-day research sprint: a timed path through the app's own tools. The
// checks near the end are gates read from the app, not boxes to tick, and
// the day ends with a draft, not a submittable paper.
export default function SprintMode() {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const [sprint, setSprint] = useStore('researchSprint', null);
  const [library] = useStore('library', []);
  const [checkRuns] = useStore('checkRuns', []);
  const [projects] = useStore('projects', []);
  const startedAt = sprint?.startedAt || 0;
  const originalityAt = Math.max(0, ...(projects || []).map((p) => Date.parse(p.manuscript?.originality?.when || '') || 0));
  const gates = sprintGates({ startedAt, library, checkRuns, originalityAt });
  const clock = startedAt ? sprintClock(startedAt) : null;
  const done = new Set(sprint?.done || []);
  const stageNow = clock ? SPRINT.find((s) => s.id === clock.stage) : null;
  const total = SPRINT.reduce((n, s) => n + s.minutes, 0);
  return (
    <section className="card space-y-2">
      <h2 className="flex items-center gap-1.5 text-[17px] font-extrabold"><Timer size={18} aria-hidden="true" /> {L('One-day research sprint', 'سباق بحثي في يوم واحد')}</h2>
      <p className="muted text-[13px]">{L(`A guided day of about ${Math.round(total / 60)} hours that ends with a complete first draft. It is a draft to revise, not a paper ready to submit, and the checks cannot be skipped.`, `يوم موجّه نحو ${Math.round(total / 60)} ساعات ينتهي بمسودة أولى كاملة. هي مسودة للمراجعة، لا ورقة جاهزة للإرسال، ولا يمكن تخطي الفحوص.`)}</p>
      {!startedAt ? (
        <button className="btn-primary" onClick={() => setSprint({ startedAt: Date.now(), done: [] })}>{L('Start the sprint now', 'ابدأ السباق الآن')}</button>
      ) : (
        <>
          <p className="text-sm font-semibold">{L(`${clock.elapsed} minutes in. By the clock you should be at: ${stageNow?.en}.`, `مضت ${clock.elapsed} دقيقة. حسب الوقت يُفترض أن تكون عند: ${stageNow?.ar}.`)}</p>
          <ol className="space-y-1.5">
            {SPRINT.map((s, i) => {
              const gate = s.gate ? gates[s.gate] : null;
              const blocked = SPRINT.slice(0, i).some((x) => x.gate && !gates[x.gate]);
              const finished = s.gate ? gate : done.has(s.id);
              return (
                <li key={s.id} className={`rounded-xl border p-2 text-[13px] ${clock.stage === s.id ? 'border-brand-300 bg-brand-50/40' : 'border-slate-200'}`}>
                  <p className="flex items-center gap-1.5 font-bold">
                    {finished ? <CircleCheck size={16} className="text-green-700" /> : blocked ? <Lock size={16} className="text-slate-500" /> : <span className="tabular w-4 text-center">{i + 1}</span>}
                    {L(s.en, s.ar)} <span className="muted font-normal">· {s.minutes} {L('min', 'د')}</span>
                    <Link to={s.to} className="ms-auto text-brand-800 underline">{L('Open', 'افتح')}</Link>
                  </p>
                  {s.gate ? (
                    <p className={gate ? 'text-green-700' : 'text-amber-800'}>{gate ? L('Gate passed: the app shows this check was run.', 'اجتُيزت البوابة: التطبيق يُظهر أن الفحص أُجري.')
                      : s.gate === 'library' ? L('Gate: save at least 5 papers to your library.', 'بوابة: احفظ 5 أوراق على الأقل في مكتبتك.')
                        : s.gate === 'references' ? L('Gate: run the reference check after starting the sprint.', 'بوابة: شغّل فحص المراجع بعد بدء السباق.')
                          : L('Gate: run the originality check in your project after starting the sprint.', 'بوابة: شغّل فحص الأصالة في مشروعك بعد بدء السباق.')}</p>
                  ) : (
                    <label className="flex items-center gap-1.5"><input type="checkbox" disabled={blocked} checked={done.has(s.id)} onChange={(e) => setSprint({ ...sprint, done: e.target.checked ? [...done, s.id] : [...done].filter((x) => x !== s.id) })} /> {L('Done', 'تم')}</label>
                  )}
                  {blocked && !finished && <p className="muted">{L('Waits for the gate above.', 'ينتظر البوابة السابقة.')}</p>}
                </li>
              );
            })}
          </ol>
          <button className="btn-soft" onClick={() => setSprint(null)}>{L('End the sprint', 'أنهِ السباق')}</button>
        </>
      )}
    </section>
  );
}
