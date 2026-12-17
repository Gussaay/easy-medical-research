import { useEffect, useMemo, useState } from 'react';
import { Bug, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import { ErrorNote } from './ui.jsx';
import { groupReports } from '../lib/bugs.js';

// Admin > Errors (super user only; the Firestore rules check again).
// Each report: when, which tool, which version, the cleaned error, its kind and
// the account id. Reports hold no document text, keys or email (see bugs.js).
// Same errors are grouped so one bug that hit many people reads as one row.

const when = (t) => (t ? new Date(t).toLocaleString() : '—');
const toolName = (t) => (t || '/').replace(/^\/+/, '') || 'home';

export function ErrorsTab({ L }) {
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notices, setNotices] = useState(false);
  const [open, setOpen] = useState('');
  const cloud = () => import('../lib/cloud.js');

  const load = async () => {
    setBusy('load'); setError('');
    try { setList(await (await cloud()).listBugReports(300)); } catch (e) { setError(e.message); }
    setBusy('');
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const groups = useMemo(() => groupReports(list || [], { notices }), [list, notices]);

  const remove = async (reports) => {
    const many = reports.length > 1;
    if (!window.confirm(many ? L(`Delete these ${reports.length} reports for good?`, `حذف هذه البلاغات (${reports.length}) نهائيًا؟`) : L('Delete this report for good?', 'حذف هذا البلاغ نهائيًا؟'))) return;
    setBusy('del'); setError('');
    try {
      const { deleteBugReport } = await cloud();
      for (const r of reports) await deleteBugReport(r.id);
      const gone = new Set(reports.map((r) => r.id));
      setList((l) => (l || []).filter((r) => !gone.has(r.id)));
    } catch (e) { setError(e.message); }
    setBusy('');
  };

  return (
    <section className="space-y-3">
      <div className="card flex flex-wrap items-center gap-2 text-sm">
        <Bug size={18} aria-hidden="true" className="text-[var(--brand,#1d4ed8)]" />
        <p className="me-auto">
          {L('Errors people hit in the app, sent automatically. No document text, keys or email are sent.', 'الأخطاء التي واجهها المستخدمون، تصل تلقائيًا. لا يُرسل نص المستندات ولا المفاتيح ولا البريد.')}
        </p>
        <label className="flex items-center gap-1.5 text-xs">
          <input type="checkbox" checked={notices} onChange={(e) => setNotices(e.target.checked)} />
          {L('Show notices too', 'إظهار التنبيهات أيضًا')}
        </label>
        <button type="button" className="chip" onClick={load} disabled={busy === 'load'} aria-label={L('Refresh', 'تحديث')}>
          <RefreshCw size={15} className={busy === 'load' ? 'animate-spin' : ''} aria-hidden="true" />
        </button>
      </div>
      <ErrorNote error={error} />
      {!list && busy === 'load' && <p className="card flex items-center gap-2 text-sm"><Loader2 size={16} className="animate-spin" /> {L('Loading reports…', 'جارٍ تحميل البلاغات…')}</p>}
      {list && groups.length === 0 && <p className="card text-sm">{L('No errors reported.', 'لا توجد أخطاء مُبلّغ عنها.')}</p>}
      {groups.map((g) => (
        <article key={g.key} className="card space-y-1.5 text-sm">
          <div className="flex flex-wrap items-start gap-2">
            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${g.kind === 'crash' ? 'bg-red-100 text-red-800' : g.kind === 'notice' ? 'bg-slate-100 text-slate-700' : 'bg-amber-100 text-amber-900'}`}>
              {g.kind === 'crash' ? L('Crash', 'تعطّل') : g.kind === 'notice' ? L('Notice', 'تنبيه') : L('Error', 'خطأ')}
            </span>
            <span className="font-semibold">{toolName(g.tool)}</span>
            <span className="ms-auto text-xs text-slate-500">{when(g.last)}</span>
          </div>
          <p className="break-words font-mono text-[13px]">{g.message}</p>
          <p className="text-xs text-slate-600">
            {L(`${g.reports.length} time(s) · ${g.accounts.size} account(s) · version ${[...g.versions].join(', ')}`,
              `${g.reports.length} مرة · ${g.accounts.size} حساب · الإصدار ${[...g.versions].join('، ')}`)}
          </p>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className="chip" onClick={() => setOpen(open === g.key ? '' : g.key)} aria-expanded={open === g.key}>
              {open === g.key ? L('Hide reports', 'إخفاء البلاغات') : L('Each report', 'كل بلاغ')}
            </button>
            <button type="button" className="chip" onClick={() => remove(g.reports)} disabled={busy === 'del'}>
              <Trash2 size={14} aria-hidden="true" /> {L('Delete', 'حذف')}
            </button>
          </div>
          {open === g.key && (
            <ul className="divide-y divide-slate-200 text-xs">
              {g.reports.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-2 py-1.5">
                  <span>{when(r.at)}</span>
                  <span>v{r.version}</span>
                  <span className="font-mono">{L('Account', 'الحساب')} {String(r.uid || '—').slice(0, 10)}</span>
                  <button type="button" className="chip ms-auto" onClick={() => remove([r])} disabled={busy === 'del'} aria-label={L('Delete this report', 'حذف هذا البلاغ')}>
                    <Trash2 size={13} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </article>
      ))}
    </section>
  );
}
