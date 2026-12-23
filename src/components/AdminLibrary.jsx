import { useEffect, useState } from 'react';
import { AlertTriangle, BookOpen, Loader2, RefreshCw } from 'lucide-react';
import { ErrorNote } from './ui.jsx';
import { EVIDENCE_LABELS, KIND_LABELS, SOURCE_LABELS, TOPIC_LABELS, labelOf, mismatches, yearBands } from '../lib/libraryStats.js';

// Admin > Library (managers; the Firestore rules check again).
// Everything here comes from one document, libraryStats/{library}, that the
// library build writes after counting its own bundle: opening this tab costs one
// Firestore read, never a walk of the 84,827 passages.

const fmt = (n, arabic) => (Number.isFinite(n) ? n.toLocaleString('en-US') : '—');
const when = (t, arabic) => (t ? new Date(t).toLocaleString(arabic ? 'ar-EG' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—');

export function LibraryTab({ L, arabic, library = 'child-core-v1' }) {
  const [stats, setStats] = useState(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = async () => {
    setBusy(true); setError('');
    try { setStats(await (await import('../lib/cloud.js')).readLibraryStats(library)); } catch (e) { setError(e.message); }
    setBusy(false);
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (stats === undefined) {
    return (
      <section className="space-y-3">
        <ErrorNote error={error} />
        {busy && <p className="card flex items-center gap-2 text-sm"><Loader2 size={16} className="animate-spin" /> {L('Loading the library…', 'جارٍ تحميل حالة المكتبة…')}</p>}
      </section>
    );
  }
  if (!stats) {
    return (
      <p className="card text-sm">
        {L('No status has been built for this library yet. It appears after the next library stats run.', 'لم تُحسب حالة هذه المكتبة بعد. تظهر بعد أول تشغيل لحساب إحصاءات المكتبة.')}
      </p>
    );
  }

  return <LibraryView L={L} arabic={arabic} stats={stats} busy={busy} onRefresh={load} error={error} />;
}

// The view alone, so the preview and tests can render it from a plain object.
export function LibraryView({ L, arabic, stats, busy = false, onRefresh, error = '' }) {
  const t = stats.totals || {};
  const live = stats.live;
  const warn = mismatches(stats);
  const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');
  const label = (map) => (r) => ({ key: r.k, label: labelOf(map, r.k, arabic), value: r.n });

  return (
    <section className="space-y-3">
      <div className="card flex flex-wrap items-center gap-2 text-sm">
        <BookOpen size={18} aria-hidden="true" className="text-[var(--brand,#1d4ed8)]" />
        <div className="me-auto min-w-0">
          <p className="font-semibold">{stats.library}</p>
          <p className="muted text-[12px]">
            {L('Counted', 'حُسبت')} {when(stats.builtAt, arabic)}
            {stats.source?.corpusVersion && stats.source.corpusVersion !== stats.library ? ` · ${stats.source.corpusVersion}` : ''}
          </p>
        </div>
        {onRefresh && (
          <button type="button" className="chip" onClick={onRefresh} disabled={busy} aria-label={L('Refresh', 'تحديث')}>
            <RefreshCw size={15} className={busy ? 'animate-spin' : ''} aria-hidden="true" />
          </button>
        )}
      </div>
      <ErrorNote error={error} />

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Tile label={L('Papers', 'الأوراق')} value={fmt(t.papers, arabic)} sub={L(`${fmt(t.journals, arabic)} journals`, `${fmt(t.journals, arabic)} مجلة`)} />
        <Tile label={L('Passages', 'المقاطع')} value={fmt(t.passages, arabic)} sub={L(`${fmt(Math.round((t.words || 0) / 1e6 * 10) / 10, arabic)}M words`, `${fmt(Math.round((t.words || 0) / 1e6 * 10) / 10, arabic)} مليون كلمة`)} />
        <Tile label={L('Vectors', 'المتجهات')} value={fmt(t.vectors, arabic)}
          sub={t.vectors === null || t.vectors === undefined ? L('No index manifest', 'لا يوجد بيان للفهرس') : `${t.vectorModel || ''}${t.vectorDims ? ` · ${t.vectorDims}d` : ''}`} />
        <Tile label={L('Vector coverage', 'تغطية المتجهات')} value={Number.isFinite(t.vectors) ? pct(t.vectors, t.passages) : '—'}
          sub={L('of passages', 'من المقاطع')} tone={Number.isFinite(t.vectors) && t.vectors === t.passages ? 'text-emerald-700' : 'text-amber-700'} />
        <Tile label={L('Can be quoted', 'قابلة للاقتباس')} value={fmt(t.servablePapers, arabic)} sub={L(`${pct(t.servablePapers, t.papers)} of papers`, `${pct(t.servablePapers, t.papers)} من الأوراق`)} />
        <Tile label={L('Full text', 'نص كامل')} value={fmt(t.fullText, arabic)} sub={L(`${fmt(t.abstractOnly, arabic)} abstract only`, `${fmt(t.abstractOnly, arabic)} ملخّص فقط`)} />
        <Tile label={L('Years', 'السنوات')} value={t.yearFrom ? `${t.yearFrom}–${t.yearTo}` : '—'} />
        <Tile label={L('Retracted', 'مسحوبة')} value={fmt(t.retracted, arabic)} tone={t.retracted ? 'text-red-700' : 'text-brand-800'} />
      </div>

      {warn.length > 0 && (
        <div className="card flex gap-2 !border-amber-300 !bg-amber-50 text-[13px]">
          <AlertTriangle size={18} className="shrink-0 text-amber-700" aria-hidden="true" />
          <ul className="space-y-0.5">
            {warn.map((w) => (
              <li key={w.field}>
                {w.field === 'vectors'
                  ? L(`${fmt(w.live, arabic)} vectors for ${fmt(w.bundle, arabic)} passages.`, `${fmt(w.live, arabic)} متجه مقابل ${fmt(w.bundle, arabic)} مقطع.`)
                  : L(`The live library record says ${fmt(w.live, arabic)} ${w.field}; the bundle holds ${fmt(w.bundle, arabic)}.`, `سجل المكتبة الحي يقول ${fmt(w.live, arabic)}، والحزمة فيها ${fmt(w.bundle, arabic)} (${w.field === 'papers' ? 'أوراق' : 'مقاطع'}).`)}
              </li>
            ))}
          </ul>
        </div>
      )}

      <Bars title={L('Topics (papers · passages)', 'المواضيع (أوراق · مقاطع)')} wide
        rows={(stats.topics || []).map((r) => ({ key: r.k, label: labelOf(TOPIC_LABELS, r.k, arabic), value: r.n, extra: fmt(r.passages, arabic) }))} />
      <div className="grid gap-3 md:grid-cols-2">
        <Bars title={L('Kind of source', 'نوع المصدر')} rows={(stats.kind || []).map(label(KIND_LABELS))} />
        <Bars title={L('Source class (used for answers)', 'تصنيف المصدر (يُستخدم في الإجابات)')} rows={(stats.sourceClass || []).map(label(SOURCE_LABELS))} />
        <Bars title={L('Study design', 'تصميم الدراسة')} rows={(stats.evidence || []).map(label(EVIDENCE_LABELS))} />
        <Bars title={L('Publication year', 'سنة النشر')} rows={((stats.years || []).length > 20 ? yearBands(stats.years) : stats.years || []).map((r) => ({ key: r.k, label: r.k === 'unknown' ? L('Unknown', 'غير معروف') : r.k, value: r.n }))} />
        <Bars title={L('Licence', 'الترخيص')} rows={(stats.licence || []).map((r) => ({ key: r.k, label: r.k, value: r.n }))} />
        <Bars title={L('Passages by section', 'المقاطع حسب القسم')} rows={(stats.sections || []).map((r) => ({ key: r.k, label: r.k, value: r.n }))} />
      </div>
      <Bars title={L('Top journals', 'أكثر المجلات')} wide rows={(stats.journals || []).map((r) => ({ key: r.k, label: r.k, value: r.n }))} />

      {live && (
        <div className="card !p-3 text-[13px]">
          <h3 className="mb-1 text-[14px] font-semibold">{L('Live library record', 'سجل المكتبة الحي')}</h3>
          <p className="muted">
            {L('Papers', 'الأوراق')} {fmt(live.papers, arabic)} · {L('Passages', 'المقاطع')} {fmt(live.passages, arabic)} · {L('With vectors', 'بمتجهات')} {fmt(live.embedded, arabic)}
            {' · '}{live.complete ? L('complete', 'مكتمل') : L('not complete', 'غير مكتمل')}{live.at ? ` · ${when(live.at, arabic)}` : ''}
          </p>
        </div>
      )}
      <p className="muted text-[12px]">
        {L('Counted from the library bundle that was loaded, with no Firestore reads; this page costs one read to open.', 'محسوبة من حزمة المكتبة المحمّلة دون قراءات من Firestore؛ فتح هذه الصفحة يكلّف قراءة واحدة.')}
      </p>
    </section>
  );
}

function Tile({ label, value, sub, tone = 'text-brand-800' }) {
  return (
    <div className="card !p-3">
      <p className={`text-[12px] font-semibold leading-4 ${tone}`}>{label}</p>
      <p className="tabular mt-1 text-[22px] font-bold leading-7">{value}</p>
      {sub && <p className="muted truncate text-[12px] leading-4">{sub}</p>}
    </div>
  );
}

function Bars({ title, rows, wide = false }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="card !p-3">
      <h3 className="mb-2 text-[14px] font-semibold">{title}</h3>
      {!rows.length ? <p className="muted text-[13px]">—</p> : (
        <ul className="space-y-1.5">
          {rows.map((r) => (
            <li key={r.key} className={`grid items-center gap-2 text-[13px] ${wide ? 'grid-cols-[minmax(6rem,9rem)_1fr_auto] sm:grid-cols-[minmax(8rem,16rem)_1fr_auto]' : 'grid-cols-[minmax(6rem,10rem)_1fr_auto]'}`}>
              <span className="truncate" title={r.label}>{r.label}</span>
              <span className="h-2.5 rounded-full bg-surface-wash"><span className="block h-2.5 rounded-full bg-brand-600" style={{ width: `${(r.value / max) * 100}%` }} /></span>
              <span className="tabular whitespace-nowrap text-end font-semibold">{r.value.toLocaleString('en-US')}{r.extra ? <span className="muted font-normal"> · {r.extra}</span> : null}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
