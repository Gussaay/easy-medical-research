import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { ErrorNote } from './ui.jsx';
import { DETERMINISTIC_TASKS } from '../lib/deterministicTasks.js';

// Admin > AI keys usage: what the AI cost and where it hurt, read from the
// aggregate documents the scheduled rollup writes (never from a log scan, so the
// page costs the same on a quiet day and a busy one).
//
// Per key: which key answered (the shared pool or a person's own), calls,
// failures, average latency, and where it hit a rate limit or the day's
// allowance. Per model: calls, success rate, latency, accepted versus rejected.
// Per task: the same plus how many calls one review makes. Per day: totals and
// the split between the shared pool and personal keys. And the deterministic
// win, counted from the module that owns it.
const n = (v) => Number(v) || 0;
const pct = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}%` : '—');
const avg = (doc) => (n(doc.calls) ? Math.round(n(doc.ms) / n(doc.calls)) : 0);
const num = (v) => n(v).toLocaleString('en-US');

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
            <tr className="text-start">
              {head.map((h) => <th key={h} className="muted whitespace-nowrap px-1.5 py-1 text-start font-semibold">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-brand-900/10 dark:border-white/10">
                {r.cells.map((c, i) => (
                  <td key={i} className={`whitespace-nowrap px-1.5 py-1 ${i ? 'tabular' : 'font-semibold'}`}>{c}</td>
                ))}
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

  const dayRows = data.days.map((d) => ({
    key: d.id,
    cells: [d.id, num(d.calls), num(d.failed), num(d.shared), num(d.personal), `${num(avg(d))} ms`],
  }));
  const keyRows = data.keys.map((k) => ({
    key: k.id,
    cells: [k.id, num(k.calls), num(k.failures), `${num(avg(k))} ms`, num(k.rateLimited), num(k.quotaWall)],
  }));
  const modelRows = data.models.map((m) => ({
    key: m.id,
    cells: [m.id, num(m.calls), pct(n(m.ok), n(m.calls)), `${num(avg(m))} ms`, num(m.accepted), num(m.rejected)],
  }));
  const taskRows = data.tasks.map((t) => ({
    key: t.id,
    cells: [
      t.id, num(t.calls), num(t.runs),
      n(t.runs) ? (n(t.calls) / n(t.runs)).toFixed(1) : '—',
      num(t.failures), `${num(avg(t))} ms`, num(t.accepted), num(t.rejected),
    ],
  }));

  return (
    <div className="space-y-3">
      <section className="card">
        <p className="font-extrabold">{L('AI keys usage', 'استخدام مفاتيح الذكاء')}</p>
        <p className="muted text-[12px] leading-5">
          {L('Read from the rollup documents, written every half hour from each person’s capped call log. Nothing here scans a log, so the page costs the same on a quiet day and a busy one. Daily rows are kept 30 days; the per-person log keeps the last 100 calls.',
            'تُقرأ من وثائق التجميع التي تُكتب كل نصف ساعة من سجل كل شخص المحدود. لا شيء هنا يمسح سجلًا، فالصفحة تكلّف نفس الشيء في اليوم الهادئ والمزدحم. صفوف الأيام تُحفظ 30 يومًا، وسجل كل شخص يحفظ آخر 100 نداء.')}
        </p>
        <p className="mt-2 rounded-[14px] bg-emerald-500/10 px-3 py-2 text-[13px] font-semibold leading-5">
          {L(`${DETERMINISTIC_TASKS.length} tasks are answered by code, never by a provider: ${DETERMINISTIC_TASKS.map((t) => t.en.split(' (')[0].toLowerCase()).join(', ')}.`,
            `${DETERMINISTIC_TASKS.length} مهام يجيب عنها الكود لا المزوّد: ${DETERMINISTIC_TASKS.map((t) => t.ar).join('، ')}.`)}
        </p>
      </section>

      <Table L={L} title={L('Per day', 'لكل يوم')} note={L('Totals, and the split between the shared pool and personal keys.', 'الإجمالي، وتوزيعه بين المخزون المشترك والمفاتيح الشخصية.')}
        head={[L('Day', 'اليوم'), L('Calls', 'نداءات'), L('Failed', 'فشل'), L('Shared', 'مشترك'), L('Personal', 'شخصي'), L('Average', 'المتوسط')]} rows={dayRows} />

      <Table L={L} title={L('Per key', 'لكل مفتاح')} note={L('shared: is the app’s own pool, personal: is a person’s own key.', 'shared: مخزون التطبيق، personal: مفتاح شخصي.')}
        head={[L('Key', 'المفتاح'), L('Calls', 'نداءات'), L('Failures', 'فشل'), L('Average', 'المتوسط'), L('Rate limit', 'حد المعدل'), L('Quota wall', 'حد الحصة')]} rows={keyRows} />

      <Table L={L} title={L('Per model', 'لكل موديل')} note={L('Accepted means the caller kept the answer; rejected means it did not parse or was replaced.', 'مقبول يعني أن المستدعي أبقى الإجابة، ومرفوض يعني أنها لم تُقرأ أو استُبدلت.')}
        head={[L('Model', 'الموديل'), L('Calls', 'نداءات'), L('Success', 'النجاح'), L('Average', 'المتوسط'), L('Accepted', 'مقبول'), L('Rejected', 'مرفوض')]} rows={modelRows} />

      <Table L={L} title={L('Per task', 'لكل مهمة')} note={L('Calls per review is the review task’s calls divided by the distinct runs that asked for them.', 'نداءات المراجعة تُقسم على عدد المراجعات التي طلبتها.')}
        head={[L('Task', 'المهمة'), L('Calls', 'نداءات'), L('Reviews', 'مراجعات'), L('Calls per review', 'نداءات لكل مراجعة'), L('Failed', 'فشل'), L('Average', 'المتوسط'), L('Accepted', 'مقبول'), L('Rejected', 'مرفوض')]} rows={taskRows} />
    </div>
  );
}
