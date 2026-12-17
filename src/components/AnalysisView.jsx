import { ErrorReport } from './ui.jsx';
import { useMemo, useState } from 'react';
import { CheckCircle2, FlaskConical, History, ListChecks, Plus, Trash2 } from 'lucide-react';
import { nice, outcomePlan, pText, runAll } from '../lib/analysisplus.js';
import { CopyButton } from './ui.jsx';
import { useStore } from '../lib/store.js';
import { normalizeDataset } from '../lib/datacollection.js';
import { guessOutcome, suggestFromText } from '../lib/analysissuggest.js';

const pct = (part, whole) => (whole ? `${nice((part / whole) * 100, 1)}%` : '–');

// Group sizes, means and medians beside every comparison, as a journal table.
function GroupTable({ groups }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-[13px]">
        <thead>
          <tr className="border-b border-line text-[12px] uppercase tracking-wide text-slate-500">
            <th className="py-1.5 pr-2">Group</th><th className="px-2">n</th><th className="px-2">Mean ± SD</th><th className="px-2">Median (IQR)</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <tr key={g.label} className="border-b border-line/60">
              <td className="py-1.5 pr-2 font-semibold">{g.label}</td>
              <td className="whitespace-nowrap px-2">{g.n}</td>
              <td className="whitespace-nowrap px-2">{nice(g.mean)} ± {nice(g.sd)}</td>
              <td className="px-2">{nice(g.median)} ({nice(g.q1)}–{nice(g.q3)})</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// A cross-table with counts and row percentages, in the order the file gives the codes.
function CrossTable({ table }) {
  const { rows, cols, rowLabel, colLabel, rowTotals, colTotals, total } = table;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-[13px]">
        <thead>
          <tr className="border-b border-line text-[12px] text-slate-500">
            <th className="py-1.5 pr-2 font-bold">{rowLabel} \ {colLabel}</th>
            {cols.map((c) => <th key={c} className="px-2 font-bold">{c}</th>)}
            <th className="whitespace-nowrap px-2 font-bold">Total</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r} className="border-b border-line/60">
              <td className="py-1.5 pr-2 font-semibold">{r}</td>
              {cols.map((c, j) => (
                <td key={c} className="px-2">{table.table[i][j]} <span className="text-slate-500">({pct(table.table[i][j], rowTotals[i])})</span></td>
              ))}
              <td className="px-2">{rowTotals[i]}</td>
            </tr>
          ))}
          <tr>
            <td className="py-1.5 pr-2 font-semibold">Total</td>
            {colTotals.map((t, j) => <td key={cols[j]} className="px-2">{t} <span className="text-slate-500">({pct(t, total)})</span></td>)}
            <td className="px-2">{total}</td>
          </tr>
        </tbody>
      </table>
      <p className="muted mt-1 text-[12px]">Percentages are of each row.</p>
    </div>
  );
}

/** What the result means: the direction in words, the tables, and the checks run on it. */
export function ResultDetails({ view }) {
  if (!view) return null;
  return (
    <div className="mt-3 space-y-2.5">
      {view.direction && <p className="rounded-xl bg-white p-3 text-[14px] font-bold leading-relaxed">{view.direction}</p>}
      {view.groups && <GroupTable groups={view.groups} />}
      {view.table && <CrossTable table={view.table} />}
      {view.normality && <p className="muted text-[13px] leading-relaxed">{view.normality}</p>}
      {view.notes?.map((n) => <p key={n} className="muted text-[13px] leading-relaxed">{n}</p>)}
      {view.adjusted && (
        <p className="rounded-xl bg-amber-50 p-3 text-[13px] font-semibold leading-relaxed text-amber-900">⚖ {view.adjusted.message}</p>
      )}
      {view.sensitivity && (
        <p className="rounded-xl bg-slate-50 p-3 text-[13px] leading-relaxed">
          <span className="font-bold">Without the flagged values</span> (record{view.sensitivity.removed.length > 1 ? 's' : ''} {view.sensitivity.removed.join(', ')}): {pText(view.sensitivity.p)}. {view.sensitivity.same ? 'The conclusion is the same.' : 'The conclusion changes, so check these values against the source.'} The data themselves are not changed.
        </p>
      )}
    </div>
  );
}

/** Plan around one main outcome: what will be tested against it, then all of it at once with Holm-adjusted p values. */
export function OutcomePlanSection({ dataset, outcome, setOutcome, onOpen, initialAll = null }) {
  const [all, setAll] = useState(initialAll);
  const candidates = dataset.fields.filter((f) => ['choice', 'yesno', 'number', 'scale'].includes(f.type));
  const planned = useMemo(() => {
    if (!outcome) return null;
    try { return outcomePlan(dataset, outcome); } catch { return null; }
  }, [dataset, outcome]);
  const copyText = all ? [
    `Main outcome: ${all.outcome.label} (n = ${all.n})`,
    ...all.rows.map((r) => `${r.field.label}: ${r.test || r.error}, ${pText(r.p)}, Holm ${pText(r.holmP)}${r.direction ? `. ${r.direction}` : ''}${r.adjusted ? ` ${r.adjusted}` : ''}`),
  ].join('\n') : '';
  return (
    <section className="card space-y-3">
      <h2 className="flex items-center gap-2 text-lg font-extrabold"><ListChecks size={20} className="text-brand-700" /> Plan around your main outcome</h2>
      <select className="input" value={outcome} onChange={(e) => { setOutcome(e.target.value); setAll(null); }}>
        <option value="">Choose the main outcome of the study</option>
        {candidates.map((f) => <option key={f.name} value={f.name}>{f.label}</option>)}
      </select>
      {planned && (
        <>
          <p className="muted text-[13px] leading-relaxed">
            {planned.plan.length} variables will be tested against {planned.outcome.label}.
            {planned.skipped.length > 0 && ` ${planned.skipped.length} are left out because they are part of how the outcome is defined or repeat another column.`}
          </p>
          {planned.skipped.length > 0 && (
            <details className="rounded-xl bg-slate-50 p-3 text-[13px]">
              <summary className="cursor-pointer font-bold">Left out and why</summary>
              {planned.skipped.map((s) => <p key={s.field.name} className="mt-1">• {s.field.label}: {s.why}</p>)}
            </details>
          )}
          <button className="btn-primary w-full" onClick={() => setAll(runAll(dataset, outcome))}>
            <FlaskConical size={18} /> Run all {planned.plan.length} analyses
          </button>
        </>
      )}
      {all && (
        <div className="space-y-2">
          {all.rows.map((r) => (
            <div key={r.field.name} className="rounded-2xl bg-slate-50 p-3">
              <div className="flex items-start gap-2">
                <p className="min-w-0 flex-1 text-sm font-bold leading-snug">{r.field.label}</p>
                <button className="btn-soft !min-h-[32px] shrink-0 px-3 text-xs" onClick={() => onOpen(r.spec)}>Open</button>
              </div>
              <p className="mt-1 text-[13px]">
                {r.test || r.error} · {pText(r.p)} ·{' '}
                <span className={r.holmP < 0.05 ? 'font-bold text-green-800' : ''}>Holm {pText(r.holmP)}</span>
              </p>
              {r.direction && <p className="muted mt-1 text-[13px] leading-relaxed">{r.direction}</p>}
              {r.adjusted && <p className="mt-1 text-[13px] font-semibold leading-relaxed text-amber-800">⚖ {r.adjusted}</p>}
              {r.sensitivity && !r.sensitivity.same && <p className="mt-1 text-[13px] font-semibold text-amber-800">The conclusion changes without the flagged values.</p>}
            </div>
          ))}
          {all.missing.some((m) => m.missing) ? (
            <p className="muted text-[13px]">Missing values: {all.missing.filter((m) => m.missing).map((m) => `${m.label} ${m.missing}`).join(', ')}.</p>
          ) : <p className="muted text-[13px]">No missing values in any variable (n = {all.n}).</p>}
          <p className="muted text-[12px]">Holm p corrects for running {all.rows.length} tests on one outcome.</p>
          <CopyButton text={copyText} label="Copy all results" />
        </div>
      )}
    </section>
  );
}

/** Results kept by name for this dataset, so they survive a reload. */
export function ResultsHistory({ items, onOpen, onRemove }) {
  if (!items.length) return null;
  return (
    <section className="card space-y-2">
      <h2 className="flex items-center gap-2 text-lg font-extrabold"><History size={20} className="text-brand-700" /> Saved results</h2>
      {items.map((h) => (
        <div key={h.id} className="flex items-center gap-2 rounded-2xl bg-slate-50 p-2.5">
          <p className="min-w-0 flex-1 text-sm leading-snug">
            <span className="font-semibold">{h.name}</span>
            <span className="muted block text-xs">{h.summary}</span>
          </p>
          <button className="btn-soft shrink-0 !min-h-[36px] px-3 text-xs" onClick={() => onOpen(h.spec)}>Open</button>
          <button className="btn-ghost shrink-0 !min-h-[36px] px-2" aria-label="Remove" onClick={() => onRemove(h.id)}><Trash2 size={15} /></button>
        </div>
      ))}
    </section>
  );
}

/**
 * The analyses the results chapter needs, shown in the chapter itself without
 * being asked: run on the data around the main outcome when a data file is
 * attached, and drawn from the objectives and methods either way. Each
 * finding can go into the chapter as a tracked change.
 */
export function ResultsAnalyses({ text, data, L, onApply, onOpen }) {
  const dataset = useMemo(() => (data ? normalizeDataset(data) : null), [data]);
  const [outcomes, setOutcomes] = useStore('analysisOutcome', {});
  const [added, setAdded] = useState({});
  const [error, setError] = useState('');
  const fromText = useMemo(() => suggestFromText(text || ''), [text]);
  const chosen = (dataset && outcomes && outcomes[dataset.id]) || '';
  const outcome = useMemo(() => (dataset ? chosen || guessOutcome(dataset, text || '') : ''), [dataset, chosen, text]);
  const all = useMemo(() => {
    if (!dataset || !outcome) return null;
    try { return runAll(dataset, outcome); } catch { return null; }
  }, [dataset, outcome]);
  const binary = dataset ? dataset.fields.filter((f) => ['choice', 'yesno', 'number', 'scale'].includes(f.type)) : [];
  const add = (row) => {
    setError('');
    try {
      onApply({ kind: 'append', section: 'results', text: [row.direction, row.adjusted].filter(Boolean).join(' '), why: `Analysis: ${row.field.label}` });
      setAdded((a) => ({ ...a, [row.field.name]: true }));
    } catch (e) { setError(e.message || String(e)); }
  };
  return (
    <div className="space-y-3">
      {dataset ? (
        <>
          <label className="block text-[13px] font-semibold">{L('Main outcome of the study', 'النتيجة الرئيسية للدراسة')}
            <select className="input mt-1 min-h-[40px] text-[14px]" value={outcome} onChange={(e) => setOutcomes({ ...(outcomes || {}), [dataset.id]: e.target.value })}>
              <option value="">{L('Choose the main outcome', 'اختر النتيجة الرئيسية')}</option>
              {binary.map((f) => <option key={f.name} value={f.name}>{f.label}</option>)}
            </select>
          </label>
          {!chosen && outcome && <p className="muted text-[12px]">{L('Chosen from your title and objectives; change it if it is not the main outcome.', 'اخترتها من العنوان والأهداف؛ غيّرها إن لم تكن النتيجة الرئيسية.')}</p>}
          {all && (
            <>
              <p className="text-[13px] leading-5">
                {L(`${all.rows.length} analyses against ${all.outcome.label}, run on your data. ${all.skipped.length} variables are left out because they define the outcome or repeat another column.`,
                  `${all.rows.length} تحليلاً مقابل ${all.outcome.label}، على بياناتك. استُبعد ${all.skipped.length} متغيرات لأنها تعرّف النتيجة أو تكرر عموداً آخر.`)}
              </p>
              {all.rows.map((r) => (
                <div key={r.field.name} className="rounded-2xl bg-slate-50 p-3">
                  <p className="text-sm font-bold leading-snug">{r.field.label}</p>
                  <p className="mt-0.5 text-[12px]">{r.test || r.error} · {pText(r.p)} · <span className={r.holmP < 0.05 ? 'font-bold text-green-800' : ''}>Holm {pText(r.holmP)}</span></p>
                  {r.direction && <p className="mt-1 text-[13px] leading-relaxed" dir="ltr">{r.direction}</p>}
                  {r.adjusted && <p className="mt-1 text-[12px] font-semibold leading-relaxed text-amber-800" dir="ltr">⚖ {r.adjusted}</p>}
                  <div className="mt-2 flex flex-wrap gap-2">
                    {r.direction && (added[r.field.name]
                      ? <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-700"><CheckCircle2 size={15} /> {L('Added as a tracked change', 'أُضيف كتعديل متتبَّع')}</span>
                      : <button type="button" className="btn-soft !min-h-[34px] px-3 text-xs" onClick={() => add(r)}><Plus size={14} /> {L('Add to results', 'أضف إلى النتائج')}</button>)}
                    {onOpen && <button type="button" className="btn-ghost !min-h-[34px] px-3 text-xs" onClick={() => onOpen(`/analysis?data=${dataset.id}`)}>{L('Open in Analysis', 'افتح في التحليل')}</button>}
                  </div>
                </div>
              ))}
            </>
          )}
        </>
      ) : (
        <p className="text-[13px] leading-5">{L('No data file is attached yet, so these come from your objectives and methods. Attach the data file above to run each one.', 'لم يُرفق ملف بيانات بعد، لذا هذه من أهدافك ومنهجيتك. أرفق ملف البيانات أعلاه لتشغيل كل تحليل.')}</p>
      )}
      <details className="rounded-2xl bg-slate-50 p-3 text-[13px]" open={!dataset}>
        <summary className="cursor-pointer font-bold">{L('What the chapter needs, from your objectives and methods', 'ما يحتاجه الفصل، من أهدافك ومنهجيتك')}</summary>
        <ol className="mt-2 space-y-2">
          {fromText.map((s) => (
            <li key={s.id} className="leading-relaxed">
              {s.objective && <span className="block text-[12px] font-semibold text-brand-800" dir="auto">{s.objective}</span>}
              {L(s.en, s.ar)}
            </li>
          ))}
        </ol>
      </details>
      <ErrorReport error={error} />
      {error && <p className="text-[13px] font-semibold text-red-700">{error}</p>}
    </div>
  );
}
