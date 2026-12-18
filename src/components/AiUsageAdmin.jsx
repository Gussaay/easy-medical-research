import { useEffect, useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { ErrorNote } from './ui.jsx';
import { DETERMINISTIC_TASKS } from '../lib/deterministicTasks.js';

// Admin > AI keys usage: what to fix, not what was spent.
//
// Four measures, in the order the owner put them (19 Dec 2026):
//   1. where calls are wasted - the tasks that had to reach a model, beside the
//      ones the rules settled. The model share is the headline, and it must fall.
//   2. where we fail - refusals, timeouts, unreadable answers and retries, added
//      up by cause, never line by line.
//   3. who does what - calls per model per task, so a router parked on the most
//      expensive model is visible.
//   4. time per task - a task taking forty seconds next to one taking two.
// Beside them: the rules-could-not split (a rule that got it wrong versus no rule
// for that input), the versioned baseline (this release against the one before),
// the latest alerts, and the count of tasks answered by code.
//
// Everything is read from the aggregate documents the scheduled rollup writes,
// so the page costs the same on a quiet day and a busy one.
const n = (v) => Number(v) || 0;
const pct = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}%` : '—');
const avg = (doc) => (n(doc.calls) ? Math.round(n(doc.ms) / n(doc.calls)) : 0);
const num = (v) => n(v).toLocaleString('en-US');
const share = (doc) => (n(doc.calls) ? n(doc.model) / n(doc.calls) : 0);

const CAUSES = ['refusal', 'timeout', 'unintelligible', 'retry', 'other'];

function Table({ L, title, note, head, rows, empty }) {
  return (
    <section className="card space-y-2 overflow-x-auto">
      <div>
        <p className="font-extrabold">{title}</p>
        {note && <p className="muted text-[12px] leading-5">{note}</p>}
      </div>
      {rows.length ? (
        <table className="w-full text-[13px]">
          <thead>
            <tr>{head.map((h) => <th key={h} className="muted whitespace-nowrap px-1.5 py-1 text-start font-semibold">{h}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-brand-900/10 dark:border-white/10">
                {r.cells.map((c, i) => <td key={i} className={`whitespace-nowrap px-1.5 py-1 ${i ? 'tabular' : 'font-semibold'}`}>{c}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="muted text-[13px]">{empty || L('Nothing rolled up yet.', 'لم يُجمَّع شيء بعد.')}</p>}
    </section>
  );
}

export default function AiUsageAdmin({ L }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    import('../lib/cloud.js')
      .then((m) => m.readAiUsage({ days: 14 }))
      .then((d) => { if (live) setData(d); })
      .catch((e) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, []);

  if (error) return <ErrorNote error={error} />;
  if (!data) return <p className="card flex items-center gap-2 text-sm"><Loader2 size={16} className="animate-spin" aria-hidden="true" /> {L('Reading the rolled-up usage…', 'أقرأ الاستخدام المجمَّع…')}</p>;

  const totals = data.tasks.reduce((acc, t) => {
    acc.calls += n(t.calls); acc.model += n(t.model); acc.rules += n(t.rules); acc.failed += n(t.failures); acc.ms += n(t.ms);
    for (const c of CAUSES) acc[c] = (acc[c] || 0) + n(t[`cause_${c}`]);
    return acc;
  }, { calls: 0, model: 0, rules: 0, failed: 0, ms: 0 });
  const modelShare = totals.calls ? totals.model / totals.calls : 0;
  const latestRelease = data.releases[data.releases.length - 1];
  const previousRelease = data.releases[data.releases.length - 2];
  const releaseDelta = latestRelease && previousRelease
    ? { shareNow: share(latestRelease), shareBefore: share(previousRelease), rose: share(latestRelease) > share(previousRelease) }
    : null;

  const taskRows = [...data.tasks]
    .sort((a, b) => share(b) - share(a) || n(b.calls) - n(a.calls))
    .map((t) => ({
      key: t.id,
      cells: [
        t.id, num(t.rules), num(t.model),
        // the split the owner asked for: a rule that got it wrong, versus no rule at all
        num(t.fellBack), num(Math.max(0, n(t.model) - n(t.fellBack))),
        pct(n(t.model), n(t.calls)),
      ],
    }));

  const causeRows = CAUSES.filter((c) => n(totals[c]) > 0).map((c) => ({
    key: c,
    cells: [c, num(totals[c]), pct(n(totals[c]), totals.failed || totals.calls)],
  }));

  const modelTaskRows = [...data.taskModels]
    .sort((a, b) => n(b.calls) - n(a.calls))
    .slice(0, 30)
    .map((r) => {
      const [model, task] = String(r.id).split('__');
      return { key: r.id, cells: [model, task, num(r.calls), pct(n(r.ok), n(r.calls)), `${num(avg(r))} ms`] };
    });

  const timeRows = [...data.tasks]
    .sort((a, b) => avg(b) - avg(a))
    .map((t) => ({ key: t.id, cells: [t.id, `${num(avg(t))} ms`, num(t.calls), `${num(Math.round(n(t.ms) / 1000))} s`] }));

  const dayRows = data.days.map((d) => ({ key: d.id, cells: [d.id, num(d.calls), num(d.failed), num(d.shared), num(d.personal), `${num(avg(d))} ms`] }));

  return (
    <div className="space-y-3">
      {data.alerts.length > 0 && (
        <section className="card border-amber-400">
          <p className="flex items-center gap-2 font-extrabold"><AlertTriangle size={16} aria-hidden="true" /> {L('Alerts', 'تنبيهات')}</p>
          <ul className="mt-1 space-y-1 text-[13px]">
            {data.alerts.map((a) => (
              <li key={a.id}>
                {String(a.id).slice(0, 16).replace('T', ' ')} — {L('day', 'يوم')} {a.day}: {(a.reasons || []).map((r) => `${r.kind} ${r.value} > ${r.threshold}`).join(', ')} ({num(a.calls)} {L('calls', 'نداء')})
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card space-y-2">
        <p className="font-extrabold">{L('AI keys usage', 'استخدام مفاتيح الذكاء')}</p>
        <p className="text-[13px] leading-5">
          <b className="tabular text-[22px]">{pct(totals.model, totals.calls)}</b>{' '}
          {L('of calls had to reach a model. That is the number that must fall.', 'من النداءات وصلت إلى موديل. هذا هو الرقم الذي يجب أن ينخفض.')}
        </p>
        {releaseDelta && (
          <p className="muted text-[12px] leading-5">
            {L(`This release ${pct(totals.model, totals.calls)} against ${Math.round(releaseDelta.shareBefore * 100)}% last release`,
              `هذه النسخة ${pct(totals.model, totals.calls)} مقابل ${Math.round(releaseDelta.shareBefore * 100)}% في النسخة السابقة`)}
            {releaseDelta.rose ? ` · ${L('it rose', 'ارتفع')}` : ` · ${L('it fell', 'انخفض')}`}
          </p>
        )}
        <p className="muted text-[12px] leading-5">
          {L('Read from the rollup documents, written every half hour from each person’s capped call log. Daily rows are kept 30 days; the per-person log keeps the last 100 calls.',
            'تُقرأ من وثائق التجميع التي تُكتب كل نصف ساعة من سجل كل شخص المحدود. صفوف الأيام تُحفظ 30 يومًا، وسجل كل شخص يحفظ آخر 100 نداء.')}
        </p>
        <p className="mt-1 rounded-[14px] bg-emerald-500/10 px-3 py-2 text-[13px] font-semibold leading-5">
          {L(`${DETERMINISTIC_TASKS.length} tasks are answered by code, never by a provider: ${DETERMINISTIC_TASKS.map((t) => t.en.split(' (')[0].toLowerCase()).join(', ')}.`,
            `${DETERMINISTIC_TASKS.length} مهام يجيب عنها الكود لا المزوّد: ${DETERMINISTIC_TASKS.map((t) => t.ar).join('، ')}.`)}
        </p>
      </section>

      <Table L={L} title={L('1. Where calls are wasted', '١. أين تُهدر النداءات')}
        note={L('Per task: calls the rules settled, calls that reached a model, of those how many followed a rule that could not settle it and how many had no rule at all, and the model share.',
          'لكل مهمة: نداءات حسمتها القواعد، ونداءات وصلت إلى موديل، ومنها كم جاء بعد قاعدة لم تحسم وكم بلا قاعدة أصلًا، ونسبة الموديل.')}
        head={[L('Task', 'المهمة'), L('Rules', 'القواعد'), L('Model', 'موديل'), L('Rule could not', 'قاعدة لم تحسم'), L('No rule', 'بلا قاعدة'), L('Model share', 'نسبة الموديل')]} rows={taskRows} />

      <Table L={L} title={L('2. Where we fail', '٢. أين نفشل')} note={L('By cause, added up across tasks.', 'بأسبابها، مجمّعة على المهام.')}
        head={[L('Cause', 'السبب'), L('Calls', 'نداءات'), L('Share', 'النسبة')]} rows={causeRows} empty={L('No failures in the window.', 'لا فشل في هذه الفترة.')} />

      <Table L={L} title={L('3. Who does what', '٣. من يفعل ماذا')} note={L('Calls per model per task: a router parked on the most expensive model shows up here.', 'نداءات كل موديل في كل مهمة: الموجّه المتوقف على أغلى موديل يظهر هنا.')}
        head={[L('Model', 'الموديل'), L('Task', 'المهمة'), L('Calls', 'نداءات'), L('Success', 'النجاح'), L('Average', 'المتوسط')]} rows={modelTaskRows} />

      <Table L={L} title={L('4. Time per task', '٤. الزمن لكل مهمة')} note={L('Slowest first.', 'الأبطأ أولًا.')}
        head={[L('Task', 'المهمة'), L('Average', 'المتوسط'), L('Calls', 'نداءات'), L('Total', 'الإجمالي')]} rows={timeRows} />

      <Table L={L} title={L('Per day', 'لكل يوم')} note={L('Totals and the shared/personal split.', 'الإجمالي وتوزيعه بين المشترك والشخصي.')}
        head={[L('Day', 'اليوم'), L('Calls', 'نداءات'), L('Failed', 'فشل'), L('Shared', 'مشترك'), L('Personal', 'شخصي'), L('Average', 'المتوسط')]} rows={dayRows} />

      <Table L={L} title={L('Releases', 'النسخ')} note={L('One row per release, so the next one has something to be compared with.', 'صف لكل نسخة، حتى يكون للنسخة القادمة ما تُقارن به.')}
        head={[L('Release', 'النسخة'), L('Calls', 'نداءات'), L('Model', 'موديل'), L('Model share', 'نسبة الموديل'), L('Failed', 'فشل')]}
        rows={data.releases.map((r) => ({ key: r.id, cells: [r.id, num(r.calls), num(r.model), pct(n(r.model), n(r.calls)), num(r.failed)] }))} />
    </div>
  );
}
