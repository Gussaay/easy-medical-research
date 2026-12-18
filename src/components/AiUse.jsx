// Admin > AI use: what the app spent its AI calls on, and what to change.
//
// Not a spend report. The owner's words: track the key use in detail "to capture
// any need for improvement" (18 Dec 2026). So the panel answers four questions
// in the order he would ask them - where calls are wasted, where the app fails,
// which model does what, how long it takes - and says in one line whether the
// app is behaving worse than it was.
//
// Every number here is measured from the log; anything the log cannot supply is
// named under "Not measured" rather than shown as a zero. The shape is the one
// he approved for the keys table: rows you can scan, evidence behind an arrow.

import { useState } from 'react';
import { ChevronDown, ChevronUp, TriangleAlert } from 'lucide-react';
import { read } from '../lib/decisionlog.js';
import { analyse } from '../lib/aiusage.js';

const fmt = (n) => Number(n || 0).toLocaleString('en-US');
const ms = (v) => (v === null || v === undefined ? '—' : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`);
const clock = (t) => (t ? new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');

function Rows({ head, rows, L }) {
  return (
    <div className="overflow-x-auto rounded-[18px] border border-line bg-card">
      <table className="min-w-full table-fixed text-[13px]">
        <thead className="bg-surface-wash">
          <tr className="text-[12px] text-brand-900">
            {head.map((h, i) => (
              <th key={h.label} className={`whitespace-nowrap px-3 py-2 font-semibold ${i === 0 ? 'text-start' : 'text-end'} ${h.width || ''}`}>{h.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-t border-line transition-colors hover:bg-surface-wash/50">
              {r.cells.map((c, i) => (
                <td key={i} className={`px-3 py-2 ${i === 0 ? 'truncate text-start font-medium' : 'tabular text-end'}`} title={typeof c === 'string' ? c : undefined}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Detail({ rows, L, label }) {
  const [open, setOpen] = useState(false);
  if (!rows.length) return null;
  return (
    <div className="rounded-2xl border border-line bg-card">
      <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-[12px] font-semibold" aria-expanded={open} onClick={() => setOpen(!open)}>
        {label}
        {open ? <ChevronUp size={14} className="ms-auto" /> : <ChevronDown size={14} className="ms-auto" />}
      </button>
      {open && (
        <ul className="space-y-1 px-3 pb-3 text-[12px]">
          {rows.map((r, i) => <li key={i} className="muted">{r}</li>)}
        </ul>
      )}
    </div>
  );
}

export function AiUseTab({ L = (en) => en }) {
  const rows = read();
  const a = analyse(rows);
  const nothingWrong = a.alertList.length === 0;

  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-[13px] font-bold uppercase tracking-wide text-brand-900">{L('Is the app getting worse?', 'هل يسوء التطبيق؟')}</h2>
        <p className="muted text-[12px] leading-5">{a.alertBasis}</p>
      </div>
      {nothingWrong ? (
        <p className="rounded-2xl bg-emerald-50 px-3 py-2 text-[13px] font-semibold text-emerald-900">
          {L('Nothing looks worse than before.', 'لا شيء يبدو أسوأ من قبل.')}
        </p>
      ) : (
        <ul className="space-y-1.5">
          {a.alertList.map((al, i) => (
            <li key={i} className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
              <TriangleAlert size={16} className="mt-0.5 shrink-0" />
              <span>{al.text}</span>
            </li>
          ))}
        </ul>
      )}

      <div>
        <h2 className="text-[13px] font-bold uppercase tracking-wide text-brand-900">{L('Where the calls go', 'إلى أين تذهب الطلبات')}</h2>
        <p className="muted text-[12px] leading-5">{L('Rules answering by themselves is the goal; "fell back" is the work still to do.', 'أن تجيب القواعد وحدها هو الهدف؛ «تراجع» هو العمل المتبقي.')}</p>
      </div>
      <Rows
        L={L}
        head={[{ label: L('Task', 'المهمة'), width: '' }, { label: L('Rules', 'قواعد'), width: 'w-[54px] md:w-[76px]' }, { label: L('Fell back', 'تراجع'), width: 'w-[64px] md:w-[92px]' }, { label: L('Model', 'نموذج'), width: 'w-[58px] md:w-[80px]' }, { label: L('Median', 'الوسيط'), width: 'w-[68px] md:w-[86px]' }]}
        rows={a.tasks.map((t) => ({
          key: t.task,
          cells: [t.task, fmt(t.rules), t.fellBack ? fmt(t.fellBack) : '—', fmt(t.model), ms(t.medianMs)],
        }))}
      />
      {!a.tasks.length && <p className="muted text-[13px]">{L('Nothing has been logged on this device yet.', 'لم يُسجَّل شيء على هذا الجهاز بعد.')}</p>}

      <div>
        <h2 className="text-[13px] font-bold uppercase tracking-wide text-brand-900">{L('Where it fails', 'أين يفشل')}</h2>
      </div>
      {a.failures.length ? (
        <Rows
          L={L}
          head={[{ label: L('Reason', 'السبب'), width: '' }, { label: L('Count', 'العدد'), width: 'w-[70px]' }, { label: L('Last', 'آخر مرة'), width: 'w-[130px]' }]}
          rows={a.failures.map((f) => ({ key: f.reason, cells: [f.reason, fmt(f.count), clock(f.lastAt)] }))}
        />
      ) : <p className="muted text-[13px]">{L('No failures recorded.', 'لا إخفاقات مسجلة.')}</p>}

      <div>
        <h2 className="text-[13px] font-bold uppercase tracking-wide text-brand-900">{L('Which model does what', 'أي نموذج يفعل ماذا')}</h2>
      </div>
      {a.models.length ? (
        <Rows
          L={L}
          head={[{ label: L('Model', 'النموذج'), width: '' }, { label: L('Calls', 'طلبات'), width: 'w-[64px]' }, { label: L('Share', 'الحصة'), width: 'w-[64px]' }, { label: L('Median', 'الوسيط'), width: 'w-[74px]' }]}
          rows={a.models.map((m) => ({ key: m.key, cells: [m.key, fmt(m.calls), m.share === null ? '—' : `${m.share}%`, ms(m.medianMs)] }))}
        />
      ) : <p className="muted text-[13px]">{L('No model calls recorded.', 'لا طلبات نموذج مسجلة.')}</p>}

      <Detail
        L={L}
        label={L('What this log cannot measure', 'ما لا يقيسه هذا السجل')}
        rows={a.missing}
      />
      <p className="muted px-1 text-[12px] leading-5">
        {L(`Measured from ${fmt(a.total)} logged ${a.total === 1 ? 'call' : 'calls'} on this device. Rules answered ${fmt(a.rules)}, a model answered ${fmt(a.model)}.`,
          `مقيسة من ${fmt(a.total)} طلبًا مسجلًا على هذا الجهاز. أجابت القواعد ${fmt(a.rules)}، وأجاب نموذج ${fmt(a.model)}.`)}
      </p>
    </section>
  );
}
