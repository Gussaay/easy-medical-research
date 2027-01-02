import { useMemo, useState } from 'react';
import { FlaskConical, History, ListChecks, Trash2 } from 'lucide-react';
import { nice, outcomePlan, pText, runAll } from '../lib/analysisplus.js';
import { CopyButton } from './ui.jsx';
import { clusterColumns } from '../lib/studyroles.js';
import { useRoles } from '../lib/useRoles.js';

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
/** The p value of a row, with what it stands for: the main test on its own, the others after Holm. */
export function RowP({ r }) {
  const good = r.holmP < 0.05;
  return (
    <>
      {r.test || r.error} · {pText(r.p)} ·{' '}
      {r.primary
        ? <span className={good ? 'font-bold text-green-800' : 'font-bold'}>main test, planned, so not corrected</span>
        : <span className={good ? 'font-bold text-green-800' : ''}>Holm {pText(r.holmP)}</span>}
    </>
  );
}
const SimpleP = ({ r }) => (Number.isFinite(r.simpleP) && Number.isFinite(r.p)
  ? <p className="muted mt-1 text-[12px] leading-5">{`${r.simpleTest} gives ${pText(r.simpleP)}, but it counts every record as separate.${(r.simpleP < 0.05) !== (r.p < 0.05) ? ' Report the result above, not this one.' : ''}`}</p> : null);
const Warned = ({ r }) => (r.warning && r.spec?.cluster ? <p className="mt-1 text-[13px] font-semibold leading-relaxed text-amber-800">{r.warning}</p> : null);
const rowText = (r) => `${r.field.label}: ${r.test || r.error}, ${pText(r.p)}, ${r.primary ? 'main test' : `Holm ${pText(r.holmP)}`}${r.direction ? `. ${r.direction}` : ''}${r.adjusted ? ` ${r.adjusted}` : ''}`;

export function OutcomePlanSection({ dataset, roles, setRole, chosen = false, onOpen, initialAll = null }) {
  const outcome = roles.outcome;
  const [all, setAll] = useState(initialAll);
  const candidates = dataset.fields.filter((f) => ['choice', 'yesno', 'number', 'scale'].includes(f.type));
  const planned = useMemo(() => {
    if (!outcome) return null;
    try { return outcomePlan(dataset, outcome, roles); } catch { return null; }
  }, [dataset, outcome, roles]);
  const places = useMemo(() => clusterColumns(dataset), [dataset]);
  const pick = (part, name) => { setRole(part, name); setAll(null); };
  const copyText = all ? [
    `Main outcome: ${all.outcome.label} (n = ${all.n})`,
    ...all.rows.flatMap((r) => [rowText(r), ...(r.primary && all.model?.direction ? [all.model.direction] : [])]),
  ].join('\n') : '';
  return (
    <section className="card space-y-3">
      <h2 className="flex items-center gap-2 text-lg font-extrabold"><ListChecks size={20} className="text-brand-700" /> Plan around your main outcome</h2>
      {roles.fromProposal && !chosen && <p className="text-[13px] font-semibold text-brand-800" data-testid="roles-from">Taken from your proposal. Change them if they are not right.</p>}
      {roles.named && !roles.outcome && <p className="text-[13px] font-semibold text-amber-800">Your proposal's outcome is “{roles.named}”. Choose the column that holds it.</p>}
      <label className="block text-[13px] font-semibold">Main outcome
        <select className="input mt-1" value={outcome} onChange={(e) => pick('outcome', e.target.value)}>
          <option value="">Choose the main outcome of the study</option>
          {candidates.map((f) => <option key={f.name} value={f.name}>{f.label}</option>)}
        </select>
      </label>
      <label className="block text-[13px] font-semibold">What you study: the main exposure or the groups you compare
        <select className="input mt-1" value={roles.exposure} onChange={(e) => pick('exposure', e.target.value)}>
          <option value="">None: all the tests explore</option>
          {candidates.filter((f) => f.name !== outcome).map((f) => <option key={f.name} value={f.name}>{f.label}</option>)}
        </select>
      </label>
      {places.length > 0 && (
        <label className="block text-[13px] font-semibold">Records that belong together
          <select className="input mt-1" value={roles.cluster} onChange={(e) => pick('cluster', e.target.value)}>
            <option value="">Every record is separate</option>
            {places.map(({ field, groups }) => <option key={field.name} value={field.name}>{`${field.label} (${groups} groups)`}</option>)}
          </select>
        </label>
      )}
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
          <button className="btn-primary w-full" onClick={() => setAll(runAll(dataset, outcome, roles))}>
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
              <p className="mt-1 text-[13px]"><RowP r={r} /></p>
              {r.direction && <p className="muted mt-1 text-[13px] leading-relaxed">{r.direction}</p>}
              <SimpleP r={r} />
              <Warned r={r} />
              {r.primary && all.model?.direction && (
                <div className="mt-2 rounded-xl bg-white p-2.5" data-testid="main-model">
                  <p className="text-[13px] font-semibold leading-relaxed">{all.model.direction}</p>
                  {all.model.tied?.length > 0 && <p className="muted mt-1 text-[12px] leading-5">Not in the model: {all.model.tied.join(', ')}. The other variables already determine {all.model.tied.length === 1 ? 'it' : 'them'} in these data, so {all.model.tied.length === 1 ? 'its effect' : 'their effects'} cannot be told apart.</p>}
                  {all.model.left?.length > 0 && <p className="muted mt-1 text-[12px] leading-5">Left out of the model because the data are too few for them: {all.model.left.join(', ')}.</p>}
                  <button className="btn-soft mt-2 !min-h-[36px] px-3 text-xs" onClick={() => onOpen(all.model.spec)}>Open the model</button>
                </div>
              )}
              {r.adjusted && <p className="mt-1 text-[13px] font-semibold leading-relaxed text-amber-800">⚖ {r.adjusted}</p>}
              {r.sensitivity && !r.sensitivity.same && <p className="mt-1 text-[13px] font-semibold text-amber-800">The conclusion changes without the flagged values.</p>}
            </div>
          ))}
          {all.missing.some((m) => m.missing) ? (
            <p className="muted text-[13px]">Missing values: {all.missing.filter((m) => m.missing).map((m) => `${m.label} ${m.missing}`).join(', ')}.</p>
          ) : <p className="muted text-[13px]">No missing values in any variable (n = {all.n}).</p>}
          <p className="muted text-[12px]">Holm p corrects for running {all.rows.filter((r) => !r.primary).length} exploratory tests on one outcome.{all.rows.some((r) => r.primary) ? ' The main test was planned before the data were seen, so it is not one of them.' : ''}</p>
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
            <span className="muted block text-xs">{h.summary}</span>{h.stale&&<span className="block text-xs font-semibold text-amber-800">Older dataset version or unversioned result — re-run</span>}{h.fp&&<span className="muted block text-xs">Fingerprint {h.fp.input}-{h.fp.result}</span>}
          </p>
          <button className="btn-soft shrink-0 !min-h-[36px] px-3 text-xs" onClick={() => onOpen(h.spec)}>Re-run</button>
          <button className="btn-ghost shrink-0 !min-h-[36px] px-2" aria-label="Remove" onClick={() => onRemove(h.id)}><Trash2 size={15} /></button>
        </div>
      ))}
    </section>
  );
}

/** The main outcome the results are read against, with the way to all the analyses. */
export function MainOutcome({ dataset, text, L, onOpen }) {
  const [roles, setRole, chosen] = useRoles(dataset, text || '');
  const fields = dataset.fields.filter((f) => ['choice', 'yesno', 'number', 'scale'].includes(f.type));
  return (
    <section className="space-y-1.5 rounded-[18px] border border-line bg-card p-3.5" data-main-outcome={roles.outcome}>
      <label className="block text-[14px] font-semibold">{L('Main outcome of the study', 'النتيجة الرئيسية للدراسة')}
        <select className="input mt-1 min-h-[46px] text-[15px]" value={roles.outcome} onChange={(e) => setRole('outcome', e.target.value)}>
          <option value="">{L('Choose the main outcome', 'اختر النتيجة الرئيسية')}</option>
          {fields.map((f) => <option key={f.name} value={f.name}>{f.label}</option>)}
        </select>
      </label>
      {!chosen && roles.outcome && <p className="muted text-[13px] leading-5">{L(roles.fromProposal ? 'Taken from your proposal. Change it if it is not the main outcome.' : 'Chosen from your title and objectives. Change it if it is not the main outcome.', 'اخترتها من العنوان والأهداف. غيّرها إن لم تكن النتيجة الرئيسية.')}</p>}
      <button type="button" onClick={() => onOpen(`/analysis?data=${dataset.id}`)} className="btn-ghost min-h-[40px] px-1 text-[13px] underline">{L('See every analysis of your data', 'اعرض كل تحليلات بياناتك')}</button>
    </section>
  );
}
