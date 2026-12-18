import { Fragment, useEffect, useState } from 'react';
import { Check, ChevronDown, ChevronUp, FlaskConical, KeyRound, Loader2, Plus, Power, RefreshCw, Trash2, TriangleAlert } from 'lucide-react';
import { ErrorNote, Info, Sheet } from './ui.jsx';
import { APP_VERSION } from '../lib/appVersion.js';

// The build this page came from. A tab left open keeps its old bundle, and in a
// key manager that is how a person adds the same key twice (18 Dec 2026).
const BUILD = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';

// Admin > AI keys: the shared Gemini and Groq keys every researcher's free app
// AI runs on (functions/keyPool.js). Managers see it; only the super user
// adds, tests, switches or removes keys, as with Limits. Keys go to the
// server and never come back: the list only shows them masked.
//
// Two things this screen must never do again (owner's review, 18 Dec 2026):
//   - decide on our side that a key's shape is wrong. The provider is the judge,
//     and its own words are shown in a pop-up, both from "Test and add" and
//     from Test on a saved key.
//   - hide why a key is not being used. Every key carries its health, the time
//     it was last used, what came back, and the reason it is skipped.

const PROVIDER = { gemini: 'Gemini', groq: 'Groq' };
const api = async (action, data) => (await import('../lib/cloud.js')).aiKeys(action, data);
const fmt = (n) => Number(n || 0).toLocaleString('en-US');
const clock = (t) => new Date(t).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });
const at = (t) => (t ? new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');

/** The health of a key in one chip, with the reason as its title. */
function healthChip(k, L) {
  const map = {
    working: ['bg-emerald-50 text-emerald-800', L('Working', 'يعمل')],
    cooling: ['bg-amber-50 text-amber-900', L(`Cooling down until ${clock(k.retryAt)}`, `راحة حتى ${clock(k.retryAt)}`)],
    exhausted: ['bg-amber-50 text-amber-900', L(`Day used up, back ${clock(k.retryAt)}`, `انتهى اليوم، يعود ${clock(k.retryAt)}`)],
    refused: ['bg-red-50 text-red-800', L(`Refused, asked again ${clock(k.retryAt)}`, `مرفوض، يُسأل مجددًا ${clock(k.retryAt)}`)],
    capped: ['bg-slate-100 text-slate-700', L(`Stopped at your limit of ${fmt(k.dailyLimit)}`, `متوقف عند حدّك ${fmt(k.dailyLimit)}`)],
    untested: ['bg-slate-100 text-slate-700', L('Not tested yet', 'لم يُختبر بعد')],
    off: ['bg-surface-wash text-ink-soft', L('Switched off', 'متوقف')],
    missing: ['bg-surface-wash text-ink-soft', L('Not in the secret store', 'غير موجود في مخزن الأسرار')],
  };
  const [cls, text] = map[k.health] || map.off;
  return <span title={k.why || ''} className={`inline-flex rounded-full px-2 py-0.5 text-[12px] font-semibold ${cls}`}>{text}</span>;
}

/** Paid or free, from what the key has actually done, with the evidence under it. */
function tierChip(k, L) {
  const t = k.tier?.verdict;
  if (t === 'paid') return <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[12px] font-bold text-white" title={k.tier.why}>{L('Paid', 'مدفوع')}</span>;
  if (t === 'free') return <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[12px] font-bold text-slate-700" title={k.tier.why}>{L('Free', 'مجاني')}</span>;
  return <span className="rounded-full border border-line px-2 py-0.5 text-[12px] font-semibold text-ink-soft" title={L('Nothing yet shows whether this key is paid or free.', 'لا شيء يوضّح بعد إن كان المفتاح مدفوعًا أم مجانيًا.')}>{L('Not known yet', 'غير معروف بعد')}</span>;
}

function Section({ title, hint, children }) {
  return (
    <section className="space-y-2">
      <div>
        <h2 className="text-[13px] font-bold uppercase tracking-wide text-brand-900">{title}</h2>
        {hint && <p className="muted text-[12px] leading-5">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function LeftBar({ r }) {
  const pct = r.limit ? Math.min(100, Math.round((r.used / r.limit) * 100)) : 0;
  const tone = pct >= 90 ? 'bg-red-500' : pct >= 70 ? 'bg-amber-500' : 'bg-brand-600';
  return <span className="block h-2 rounded-full bg-surface-wash" aria-hidden="true"><span className={`block h-2 rounded-full ${tone}`} style={{ width: `${pct}%` }} /></span>;
}

function Week({ week }) {
  const max = Math.max(1, ...week.map((d) => d.requests));
  return (
    <span className="flex h-6 items-end gap-0.5" aria-hidden="true">
      {week.map((d) => <span key={d.day} title={`${d.day}: ${d.requests}`} className="w-1.5 rounded-sm bg-brand-300" style={{ height: `${Math.max(2, (d.requests / max) * 24)}px` }} />)}
    </span>
  );
}

/** What the last call on this key did, in one line. */
function lastLine(k, L) {
  if (!k.lastUsedAt && !k.lastErrorAt) return L('Never used yet.', 'لم يُستخدم بعد.');
  if (k.lastErrorAt && k.lastErrorAt >= (k.lastOkAt || 0)) {
    return L(`Last result: refused (${at(k.lastErrorAt)})${k.lastError ? ` — ${k.lastError}` : ''}.`, `آخر نتيجة: رفض (${at(k.lastErrorAt)})${k.lastError ? ` — ${k.lastError}` : ''}.`);
  }
  return L(`Last used ${at(k.lastUsedAt || k.lastOkAt)}${k.lastModel ? `, answered with ${k.lastModel}` : ''}.`, `آخر استخدام ${at(k.lastUsedAt || k.lastOkAt)}${k.lastModel ? `، أجاب بـ ${k.lastModel}` : ''}.`);
}

/** The list on screen is not the list on the server, and it says so with the time. */
export function StaleBanner({ loadedAt, L, onRetry, busy }) {
  return (
    <div className="rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] leading-5 text-amber-900">
      <p className="font-semibold">{L('This list is not current.', 'هذه القائمة غير محدّثة.')}</p>
      <p>{loadedAt
        ? L(`It is the list from ${clock(loadedAt)}. The refresh after that did not go through, so anything added or changed since then is not shown.`, `إنها قائمة ${clock(loadedAt)}. لم ينجح التحديث بعدها، فما أُضيف أو تغيّر منذ ذلك الحين غير معروض.`)
        : L('It could not be loaded at all.', 'تعذّر تحميلها.')}</p>
      <button type="button" className="mt-1 inline-flex items-center gap-1 rounded border border-amber-300 bg-white px-2 py-1 text-[12px] font-medium text-amber-900" onClick={onRetry} disabled={busy === 'load'}>
        {busy === 'load' ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} {L('Try again', 'أعد المحاولة')}
      </button>
    </div>
  );
}

/** The tab is running an older bundle than the one the server is serving. */
export function NewerBuildBanner({ L }) {
  return (
    <div className="rounded-2xl border border-brand-200 bg-brand-50 px-3 py-2 text-[12px] leading-5 text-brand-900">
      <p className="font-semibold">{L('A newer version of the app is live.', 'هناك إصدار أحدث من التطبيق.')}</p>
      <p>{L('This page is still the one it loaded. Reload to work on the current version.', 'هذه الصفحة لا تزال النسخة التي حُمّلت. أعد التحميل للعمل على الإصدار الحالي.')}</p>
      <button type="button" className="mt-1 inline-flex items-center gap-1 rounded border border-brand-300 bg-white px-2 py-1 text-[12px] font-medium text-brand-900" onClick={() => window.location.reload()}>
        <RefreshCw size={13} /> {L('Reload', 'أعد التحميل')}
      </button>
    </div>
  );
}

/** The row's own state, in one word he can act on, never a silent blank. */
function stateWord(k, L) {
  return {
    working: L('Working', 'يعمل'),
    cooling: L('Cooling down', 'يرتاح'),
    exhausted: L('Day used up', 'انتهى اليوم'),
    refused: L('Refused', 'مرفوض'),
    capped: L('At your limit', 'عند حدّك'),
    off: L('Off', 'موقوف'),
    missing: L('No key', 'لا مفتاح'),
  }[k.health] || L('Working', 'يعمل');
}

/** One key's row: only what he opens the page to answer. The rest is behind the arrow. */
function KeyTable({ keys, L, canEdit, busy, onAct, open, setOpen }) {
  return (
    <div className="overflow-x-auto rounded-[18px] border border-line bg-card">
      <table className="min-w-full table-fixed text-[13px]">
        <thead className="bg-surface-wash">
          <tr className="text-[12px] text-brand-900">
            <th className="px-3 py-2 text-start font-semibold">{L('Key', 'المفتاح')}</th>
            <th className="w-[92px] px-1 py-2 text-start font-semibold md:w-[116px]">{L('Plan', 'الخطة')}</th>
            <th className="hidden w-[96px] px-2 py-2 text-end font-semibold md:table-cell">{L('Today', 'اليوم')}</th>
            <th className="hidden w-[104px] px-2 py-2 text-start font-semibold md:table-cell">{L('State', 'الحال')}</th>
            <th className="w-[62px] md:w-[152px]" />
          </tr>
        </thead>
        <tbody>
          {keys.map((k) => {
            const r = k.today || {};
            const isOpen = !!open[k.id];
            return (
              <Fragment key={k.id}>
                <tr className="border-t border-line transition-colors hover:bg-surface-wash/50">
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-1.5">
                      <span className="shrink-0 rounded-full bg-brand-50 px-1.5 py-0.5 text-[11px] font-bold text-brand-800">{PROVIDER[k.provider]}</span>
                      <span className="min-w-0 flex-1 truncate font-semibold">{k.label || L('Unnamed key', 'مفتاح بلا اسم')}</span>
                    </div>
                    <span className="muted block truncate font-mono text-[11px]" dir="ltr">{k.masked || '—'}</span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] md:hidden">
                      <span className="font-semibold">{k.pending ? L('Just added', 'أُضيف الآن') : stateWord(k, L)}</span>
                      <span className="muted">· {fmt(r.used)}{r.paid ? L(' · no app cap', ' · بلا حد من التطبيق') : ` / ${fmt(r.limit)}`}</span>
                    </span>
                  </td>
                  <td className="min-w-0 px-1 py-2">
                    <span className="text-[12px] font-semibold md:hidden">
                      {k.plan === 'paid' ? L('Paid', 'مدفوع') : k.plan === 'free' ? L('Free', 'مجاني') : (k.tier?.verdict ? L(`Not set · ${k.tier.verdict}?`, `غير محددة · ${k.tier.verdict === 'paid' ? 'مدفوع؟' : 'مجاني؟'}`) : L('Not set', 'غير محددة'))}
                    </span>
                    {canEdit && !k.builtin ? (
                      <select className="hidden w-full min-w-0 rounded-lg border border-line bg-white px-1 py-1 text-[11px] md:block" value={k.plan || ''} disabled={!!busy}
                        title={L('Free keys serve first. The provider does not say which plan a key is on, so this is your answer.', 'المفاتيح المجانية تخدم أولًا. المزوّد لا يصرّح بخطة المفتاح، فهذا جوابك أنت.')}
                        onChange={(e) => onAct('plan', k, e.target.value)}>
                        <option value="">{!k.plan && k.tier?.verdict
                          ? L(`Not set · ${k.tier.verdict}?`, `غير محددة · ${k.tier.verdict === 'paid' ? 'مدفوع؟' : 'مجاني؟'}`)
                          : L('Not set', 'غير محددة')}</option>
                        <option value="free">{L('Free', 'مجاني')}</option>
                        <option value="paid">{L('Paid', 'مدفوع')}</option>
                      </select>
                    ) : <span className="muted hidden px-1 text-[12px] md:block">{k.plan === 'paid' ? L('Paid', 'مدفوع') : k.plan === 'free' ? L('Free', 'مجاني') : '—'}</span>}
                  </td>
                  <td className="tabular hidden px-2 py-2 text-end md:table-cell">
                    {r.paid ? (
                      <>
                        <span className="block font-semibold">{fmt(r.used)}</span>
                        <span className="muted block text-[11px]">{L('no app cap', 'بلا حد من التطبيق')}</span>
                      </>
                    ) : (
                      <span className="font-semibold">{fmt(r.used)} / {fmt(r.limit)}</span>
                    )}
                  </td>
                  <td className="hidden px-2 py-2 md:table-cell">
                    <span className="block truncate text-[12px] font-semibold">{k.pending ? L('Just added', 'أُضيف الآن') : stateWord(k, L)}</span>
                    {k.pending && <span className="muted block truncate text-[11px]">{L('not confirmed by a refresh yet', 'لم يؤكده تحديث بعد')}</span>}
                    {k.health !== 'working' && k.why && <span className="muted block truncate text-[11px]">{k.why}</span>}
                  </td>
                  <td className="px-1 py-2">
                    <div className="flex items-center justify-end gap-1">
                      {canEdit && !k.builtin && (
                        <button type="button" disabled={!!busy} onClick={() => onAct('remove', k)}
                          title={L('Remove this key', 'احذف هذا المفتاح')}
                          className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 px-1.5 py-1 text-[11px] font-medium text-red-600 transition-colors hover:bg-red-100 disabled:opacity-50">
                          <Trash2 size={13} /> <span className="hidden md:inline">{L('Delete', 'حذف')}</span>
                        </button>
                      )}
                      <button type="button" aria-expanded={isOpen}
                        className="inline-flex items-center gap-1 rounded border border-line bg-white px-1.5 py-1 text-[11px] font-medium text-brand-800 transition-colors hover:bg-surface-wash"
                        title={isOpen ? L('Hide the details', 'إخفاء التفاصيل') : L('More information', 'مزيد من المعلومات')}
                        onClick={() => setOpen((o) => ({ ...o, [k.id]: !o[k.id] }))}>
                        <span className="hidden md:inline">{L('Info', 'تفاصيل')}</span>
                        {isOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                      </button>
                    </div>
                  </td>
                </tr>
                {isOpen && (
                  <tr className="border-t border-line bg-surface-wash/40">
                    <td colSpan={5} className="px-3 py-2">
                      <KeyDetail k={k} r={r} L={L} canEdit={canEdit} busy={busy} onAct={onAct} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Everything the row leaves out, with the qualifiers that belong with it. */
function KeyDetail({ k, r, L, canEdit, busy, onAct }) {
  const facts = [
    [L('Project', 'المشروع'), k.project || L('none: stands alone', 'لا شيء: مستقل')],
    [L('Fingerprint', 'البصمة'), k.fingerprint || '—'],
    [L('Last used', 'آخر استخدام'), k.lastUsedAt ? at(k.lastUsedAt) : L('never', 'أبدًا')],
    [L('Last model', 'آخر نموذج'), k.lastModel || '—'],
    [L('Today', 'اليوم'), r.paid
      ? L(`${fmt(r.used)} requests, no free cap to count down`, `${fmt(r.used)} طلبًا، بلا سعة مجانية تُعدّ`)
      : L(`${fmt(r.used)} of ${fmt(r.limit)}${r.estimated ? ' (estimated)' : ''}`, `${fmt(r.used)} من ${fmt(r.limit)}${r.estimated ? ' (تقديري)' : ''}`)],
    [L('Tokens today', 'الرموز اليوم'), fmt(r.tokens)],
    [L('People today', 'الأشخاص اليوم'), fmt(r.users)],
    [L('Refusals today', 'الرفض اليوم'), fmt(r.errors)],
    [L('Top user', 'الأكثر استخدامًا'), k.topUser ? (k.topUser.name || k.topUser.email || '—') : '—'],
  ];
  return (
    <div className="space-y-2">
      {canEdit && !k.builtin && (
        <label className="flex items-center gap-2 text-[12px] font-semibold">
          {L('Plan', 'الخطة')}
          <select className="rounded-lg border border-line bg-white px-2 py-1 text-[12px]" value={k.plan || ''} disabled={!!busy}
            onChange={(e) => onAct('plan', k, e.target.value)}>
            <option value="">{!k.plan && k.tier?.verdict ? L(`Not set · evidence says ${k.tier.verdict}`, `غير محددة · الدليل يقول ${k.tier.verdict === 'paid' ? 'مدفوع' : 'مجاني'}`) : L('Not set', 'غير محددة')}</option>
            <option value="free">{L('Free', 'مجاني')}</option>
            <option value="paid">{L('Paid', 'مدفوع')}</option>
          </select>
          <span className="muted font-normal">{L('Free keys serve first.', 'المفاتيح المجانية تخدم أولًا.')}</span>
        </label>
      )}
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[12px]">
        {facts.map(([t, v]) => (
          <div key={t} className="min-w-0">
            <dt className="muted">{t}</dt>
            <dd className="truncate font-medium" dir="auto">{v}</dd>
          </div>
        ))}
      </dl>
      {r.estimated && <p className="muted text-[12px]">{L('The daily figure is an estimate for this screen and never stops a key.', 'الرقم اليومي تقدير لهذه الشاشة ولا يوقف مفتاحًا.')}</p>}
      {r.paid && <p className="muted text-[12px]">{r.inferred
        ? L('The provider’s own record says this key is past the free tier, so no free cap is shown. Its limit still applies.', 'سجل المزوّد نفسه يقول إن هذا المفتاح تجاوز الطبقة المجانية، فلا يُعرض حد مجاني. يبقى حده.')
        : L('Paid key: no daily cap from the app. The provider’s own limit still applies.', 'مفتاح مدفوع: لا حد يومي من التطبيق. يبقى حد المزوّد نفسه.')}</p>}
      {k.lastErrorAt && k.lastErrorAt >= (k.lastOkAt || 0) && <p className="text-[12px]">{lastLine(k, L)}</p>}
      {['cooling', 'exhausted', 'refused', 'capped', 'off', 'missing'].includes(k.health) && (
        <p className="text-[12px] font-semibold text-amber-900">{L('Skipped: ', 'مُستبعد: ')}{k.why}</p>
      )}
      {k.tier?.why && <p className="muted text-[12px]">{L('Paid or free: ', 'مدفوع أم مجاني: ')}{k.tier.why}</p>}
      {k.builtin && <p className="muted text-[12px]">{L('Built-in key, used after the pool.', 'المفتاح المدمج، يُستخدم بعد المجموعة.')}</p>}
      {k.replacedAt > 0 && <p className="muted text-[12px]">{L(`replaced ${at(k.replacedAt)}`, `استُبدل ${at(k.replacedAt)}`)}</p>}
      <div className="flex items-center gap-2">
        <span className="muted text-[11px]">{L('Last 7 days', 'آخر 7 أيام')}</span>
        <Week week={k.week || []} />
      </div>
      {canEdit && (
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className="btn-soft !min-h-[34px] !px-3 !text-[13px]" disabled={!!busy || k.health === 'missing'} onClick={() => onAct('test', k)}>
            {busy === `test-${k.id}` ? <Loader2 size={15} className="animate-spin" /> : <FlaskConical size={15} />} {L('Test', 'اختبار')}
          </button>
          <button type="button" className="btn-soft !min-h-[34px] !px-3 !text-[13px]" disabled={!!busy} onClick={() => onAct('toggle', k)}>
            <Power size={15} /> {k.on ? L('Switch off', 'إيقاف') : L('Switch on', 'تشغيل')}
          </button>
          {!k.builtin && (
            <button type="button" className="btn-ghost !min-h-[34px] !px-3 !text-[13px]" disabled={!!busy} onClick={() => onAct('replace', k)}>
              <KeyRound size={15} /> {L('Replace key', 'استبدل المفتاح')}
            </button>
          )}
          {k.plan !== 'paid' && (
            <button type="button" className="btn-ghost !min-h-[34px] !px-3 !text-[13px]" disabled={!!busy} onClick={() => onAct('limit', k)}>
              {L('Daily limit', 'الحد اليومي')}
            </button>
          )}
          {!k.builtin && (
            <button type="button" className="btn-ghost !min-h-[34px] !px-3 !text-[13px] text-red-700" disabled={!!busy} onClick={() => onAct('remove', k)}>
              <Trash2 size={15} /> {L('Remove', 'حذف')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** The pop-up after a Test, in the sheet or on a saved key: works, refused, out of requests, unreachable. */
export function ResultSheet({ result, L, onClose }) {
  if (!result) return null;
  const kind = result.kind || (result.ok ? 'ok' : 'other');
  const head = {
    ok: [L('The key works', 'المفتاح يعمل'), 'text-emerald-800', 'bg-emerald-50'],
    quota: [L('The key works, but it has no requests left now', 'المفتاح يعمل لكن لا طلبات متبقية الآن'), 'text-amber-900', 'bg-amber-50'],
    rejected: [L('The provider refused this key', 'المزوّد رفض هذا المفتاح'), 'text-red-800', 'bg-red-50'],
    network: [L('The provider could not be reached', 'تعذّر الوصول إلى المزوّد'), 'text-amber-900', 'bg-amber-50'],
    model: [L('The provider did not accept the request', 'المزوّد لم يقبل الطلب'), 'text-amber-900', 'bg-amber-50'],
    duplicate: [L('That key is already in the pool', 'هذا المفتاح موجود في المجموعة'), 'text-amber-900', 'bg-amber-50'],
    full: [L('The pool is full', 'المجموعة ممتلئة'), 'text-amber-900', 'bg-amber-50'],
    empty: [L('Nothing to test', 'لا شيء لاختباره'), 'text-amber-900', 'bg-amber-50'],
    other: [L('The test did not finish', 'لم يكتمل الاختبار'), 'text-amber-900', 'bg-amber-50'],
  }[kind] || [L('The test did not finish', 'لم يكتمل الاختبار'), 'text-amber-900', 'bg-amber-50'];
  const [title, tone, bg] = head;
  return (
    <Sheet open onClose={onClose} title={title}>
      <div className="space-y-3">
        <div className={`flex items-start gap-2 rounded-2xl ${bg} p-3 text-[14px] leading-6 ${tone}`}>
          {kind === 'ok' ? <Check size={18} className="mt-0.5 shrink-0" /> : <TriangleAlert size={18} className="mt-0.5 shrink-0" />}
          <span className="min-w-0 flex-1">{result.message}</span>
        </div>
        {result.providerSaid && (
          <div className="rounded-2xl border border-line p-3">
            <p className="muted text-[12px] font-semibold">{L('The provider’s own words', 'كلمات المزوّد نفسه')}</p>
            <p className="mt-1 break-words font-mono text-[12px] leading-5" dir="ltr">{result.providerSaid}</p>
          </div>
        )}
        <button type="button" className="btn-primary w-full justify-center" onClick={onClose}>{L('Done', 'تم')}</button>
      </div>
    </Sheet>
  );
}

export function AddKey({ L, typical, onClose, onAdded }) {
  const [draft, setDraft] = useState({ provider: 'gemini', label: '', key: '', dailyLimit: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const add = async () => {
    setBusy(true); setError('');
    try {
      const res = await api('add', { ...draft, dailyLimit: draft.dailyLimit ? Number(draft.dailyLimit) : null });
      if (!res.ok) { setResult(res); setBusy(false); return; }
      setDraft({ ...draft, key: '' });
      // The sheet closes and the result moves up to the list, so it stays on screen.
      onAdded({
        ...res.test,
        kind: res.test?.kind || 'ok',
        message: res.test?.message || res.message,
        id: res.id,
        provider: res.provider || draft.provider,
        label: draft.label,
        project: draft.project,
        // The key itself stays in this browser: only its ends go to the list.
        masked: draft.key.length > 10 ? `${draft.key.slice(0, 4)}…${draft.key.slice(-4)}` : '',
        fingerprint: res.fingerprint || '',
      });
    } catch (e) { setError(e.message); }
    setBusy(false);
  };
  return (
    <>
      <Sheet open onClose={onClose} title={L('Add a key to the pool', 'أضف مفتاحًا إلى المجموعة')}>
        <div className="space-y-3 pb-2">
          <div className="flex gap-1.5" role="radiogroup" aria-label={L('Provider', 'المزوّد')}>
            {Object.entries(PROVIDER).map(([id, name]) => (
              <button key={id} type="button" role="radio" aria-checked={draft.provider === id} className={`chip ${draft.provider === id ? 'chip-on' : ''}`} onClick={() => setDraft({ ...draft, provider: id })}>{name}</button>
            ))}
          </div>
          <label className="block text-[14px] font-semibold">{L('Name', 'الاسم')}
            <input className="input mt-1" maxLength={60} placeholder={L('For example: Gemini 3, project easy-ai-3', 'مثال: Gemini 3، مشروع easy-ai-3')} value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} />
          </label>
          <label className="block text-[14px] font-semibold">{L('Key', 'المفتاح')}
            <input className="input mt-1 font-mono" type="password" autoComplete="off" spellCheck={false} dir="ltr"
              placeholder={L('Paste the whole key', 'الصق المفتاح كاملًا')} value={draft.key} onChange={(e) => setDraft({ ...draft, key: e.target.value })} />
            <span className="muted mt-1 block text-[12px] font-normal leading-5">
              {L('The app does not judge the shape of a key. It sends it to the provider once and shows the provider’s own answer.',
                'التطبيق لا يحكم على شكل المفتاح. يرسله إلى المزوّد مرة واحدة ويعرض رد المزوّد نفسه.')}
            </span>
          </label>
          <label className="block text-[14px] font-semibold">{L('Project (optional)', 'المشروع (اختياري)')}
            <input className="input mt-1" maxLength={60} placeholder={L('For example: easy-ai-3', 'مثال: easy-ai-3')} value={draft.project || ''} onChange={(e) => setDraft({ ...draft, project: e.target.value })} />
            <span className="muted mt-1 block text-[12px] font-normal leading-5">
              {L('Google’s limits are per project, not per key: two keys from one Cloud project share one quota, and a second key there adds no capacity. Give keys from the same project the same name and this screen counts them as one.',
                'حدود Google لكل مشروع لا لكل مفتاح: مفتاحان من مشروع واحد يتشاركان حدًا واحدًا، والمفتاح الثاني فيه لا يضيف سعة. أعطِ مفاتيح المشروع نفسه الاسم نفسه ليعدّها هذا الشاشة واحدة.')}
            </span>
          </label>
          <label className="block text-[14px] font-semibold">{L('Requests a day (estimate only)', 'الطلبات في اليوم (تقدير فقط)')}
            <input className="input mt-1" type="number" min="1" step="1" inputMode="numeric" placeholder={String(typical?.[draft.provider] || '')} value={draft.dailyLimit} onChange={(e) => setDraft({ ...draft, dailyLimit: e.target.value })} />
            <span className="muted mt-1 block text-[12px] font-normal leading-5">
              {draft.provider === 'groq'
                ? L('Only used for the “left today” figure on this screen. A key is never stopped on this number: Groq reports its own limit with each answer.',
                  'يُستخدم فقط لرقم «المتبقي اليوم» في هذه الشاشة. لا يتوقف مفتاح بسبب هذا الرقم: Groq يرسل حده مع كل إجابة.')
                : L('Only used for the “left today” figure on this screen (250 if empty). Google does not report what is left, and a key is never stopped on this number: only Google’s own refusal or a limit you set can stop it.',
                  'يُستخدم فقط لرقم «المتبقي اليوم» في هذه الشاشة (250 إن تُرك فارغًا). Google لا تذكر المتبقي، ولا يتوقف مفتاح بسبب هذا الرقم: فقط رفض Google نفسه أو حد تضعه أنت.')}
            </span>
          </label>
          <ErrorNote error={error} />
          <button type="button" className="btn-primary w-full justify-center" disabled={busy || !draft.key.trim()} onClick={add}>
            {busy ? <Loader2 size={17} className="animate-spin" /> : <Plus size={17} />} {L('Test and add', 'اختبر وأضف')}
          </button>
        </div>
      </Sheet>
      <ResultSheet result={result} L={L} onClose={() => { setResult(null); onClose(); }} />
    </>
  );
}

/** A new value in the same place: write-only, tested by the provider before it is kept. */
function ReplaceSheet({ k, L, onClose, onDone }) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async () => {
    setBusy(true); setError('');
    try {
      const res = await api('replace', { id: k.id, key: value });
      onDone(res);
    } catch (e) { setError(e.message); }
    setBusy(false);
  };
  return (
    <Sheet open onClose={onClose} title={L(`Replace the key for “${k.label || k.masked}”`, `استبدال مفتاح «${k.label || k.masked}»`)}>
      <div className="space-y-3 pb-2">
        <p className="muted text-[12px] leading-5">
          {L('The name, the project and the usage history stay. Only the key itself changes, and it is sent to the provider once before it is kept.',
            'يبقى الاسم والمشروع وسجل الاستخدام. يتغيّر المفتاح وحده، ويُرسل إلى المزوّد مرة واحدة قبل حفظه.')}
        </p>
        <label className="block text-[14px] font-semibold">{L('New key', 'المفتاح الجديد')}
          <input className="input mt-1 font-mono" type="password" autoComplete="off" spellCheck={false} dir="ltr"
            placeholder={L('Paste the whole key', 'الصق المفتاح كاملًا')} value={value} onChange={(e) => setValue(e.target.value)} />
        </label>
        <ErrorNote error={error} />
        <button type="button" className="btn-primary w-full justify-center" disabled={busy || !value.trim()} onClick={go}>
          {busy ? <Loader2 size={17} className="animate-spin" /> : <KeyRound size={17} />} {L('Test and replace', 'اختبر واستبدل')}
        </button>
      </div>
    </Sheet>
  );
}

/** A row of the pool's users: a person, the deploy check folded into one line, or a uid with no profile. */
function topName(u, L) {
  // The count is a fact the server folds in, not something to print blind: a
  // record without one gets the plain name, never "(undefined)".
  const n = Number(u?.count);
  const many = Number.isFinite(n) && n > 0 ? ` (${n})` : '';
  if (u.kind === 'check') return L(`Automated deploy checks${many}`, `فحوص النشر الآلية${many}`);
  if (u.kind === 'unknown') return L(`No profile${many}`, `بلا ملف${many}`);
  return u.name || u.email || L('No profile', 'بلا ملف');
}

export function AiKeysTab({ L, initial = null }) {
  const [data, setData] = useState(initial);
  const [busy, setBusy] = useState(initial ? '' : 'load');
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [replacing, setReplacing] = useState(null);
  const [result, setResult] = useState(null);
  const [period, setPeriod] = useState('today');
  const [filter, setFilter] = useState('all');
  // What the list on screen actually is, so it never looks current when it is not.
  const [loadedAt, setLoadedAt] = useState(0);
  const [stale, setStale] = useState(false);
  const [pendingKeys, setPendingKeys] = useState([]);
  // Which rows are open lives here, above the table, so a refresh (or a banner
  // appearing above it) never closes the row he is reading.
  const [openRows, setOpenRows] = useState({});
  const [newerBuild, setNewerBuild] = useState(false);

  const load = async () => {
    if (initial) return; // a preview of the screen, with data handed in
    setBusy('load'); setError('');
    try {
      const fresh = await api('list');
      setData(fresh); setLoadedAt(Date.now()); setStale(false); setPendingKeys([]);
    } catch (e) { setError(e.message); setStale(true); }
    setBusy('');
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // The server publishes which build is live. If it is not this one, say so.
    let gone = false;
    fetch('/version.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((v) => { if (!gone && v?.build && v.build !== BUILD) setNewerBuild(true); })
      .catch(() => {});
    return () => { gone = true; };
  }, []);

  // A key he just added shows up straight away, marked until a refresh settles it.
  const addProvisional = (r) => {
    setPendingKeys((p) => [...p, {
      id: r.id || `pending-${Date.now()}`, provider: r.provider || 'gemini', label: r.label || '', project: r.project || '',
      masked: r.masked || '', fingerprint: r.fingerprint || '', on: true, state: 'ready',
      health: r.kind === 'quota' ? 'exhausted' : 'working', why: '', plan: '', planSource: 'unknown', pending: true,
      today: { used: 0, limit: 250, left: 250, estimated: true, source: 'typical', tokens: 0, users: 0, errors: 0 },
      week: [], tier: null, topUser: null,
    }]);
  };

  const act = async (what, k, value) => {
    setError('');
    let action = what; let extra = {};
    if (what === 'replace') { setReplacing(k); return; }
    if (what === 'toggle') {
      // Turning off the last key that can answer leaves the app AI with nothing: say so first.
      const usable = (data?.keys || []).filter((x) => x.state === 'ready' && x.id !== k.id).length;
      if (k.on && usable === 0 && !window.confirm(L('This is the last key that can answer. Switching it off leaves the app’s AI with no key until another is added or switched on. Continue?', 'هذا آخر مفتاح يستطيع الرد. إيقافه يترك ذكاء التطبيق بلا مفتاح حتى يُضاف آخر أو يُشغَّل. أتابع؟'))) return;
      action = 'update'; extra = { on: !k.on };
    }
    if (what === 'limit') {
      const v = window.prompt(L(`Requests a day for “${k.label}”${k.project ? ` (counted across the whole project “${k.project}”, because Google’s limit is per project)` : ''}. Leave empty for the ${k.provider === 'groq' ? 'figure Groq reports' : 'typical free limit'}.`, `الطلبات في اليوم لـ «${k.label}»${k.project ? ` (تُعدّ على المشروع كله «${k.project}» لأن حد Google لكل مشروع)` : ''}. اتركه فارغًا للحد المعتاد.`), k.dailyLimit || '');
      if (v === null) return;
      action = 'update'; extra = { dailyLimit: v.trim() ? Number(v) : null };
    }
    if (what === 'plan') { action = 'update'; extra = { plan: value || '' }; }
    if (what === 'remove') {
      // Always a question, always with the key named: four rows on a phone look alike.
      const who = k.label || k.masked || k.id;
      if (!window.confirm(L(`Remove “${who}” from the pool?\n\nIt stops serving straight away. Its usage history stays, and the key itself is deleted from the server.`, `حذف «${who}» من المجموعة؟\n\nيتوقف عن الخدمة فورًا. يبقى سجل استخدامه، ويُحذف المفتاح نفسه من الخادم.`))) return;
    }
    setBusy(`${what}-${k.id}`);
    try {
      const res = await api(action, { id: k.id, ...extra });
      if (what === 'test') setResult({ ...res, kind: res.kind || (res.ok ? 'ok' : 'other'), message: res.message || '' });
      await load();
    } catch (e) { setError(e.message); setBusy(''); return; }
    setBusy('');
  };

  if (!data) {
    return (
      <section className="space-y-2">
        {busy === 'load' && <p className="card flex items-center gap-2 text-sm"><Loader2 size={16} className="animate-spin" /> {L('Loading the AI keys…', 'جارٍ تحميل مفاتيح الذكاء…')}</p>}
        <ErrorNote error={error} />
      </section>
    );
  }

  const keys = [...data.keys, ...pendingKeys].filter((k) => filter === 'all' || k.provider === filter);
  const top = data.top?.[period] || [];
  return (
    <section className="space-y-3">
      <Section title={L('Is anything wrong?', 'هل هناك خلل؟')} hint={L('Each provider at a glance: how many of its keys can answer right now, and how much of today it has used.', 'كل مزوّد في لمحة: كم مفتاحًا يستطيع الرد الآن، وكم استُخدم اليوم.')}>
      <div className="grid grid-cols-2 gap-2">
        {Object.entries(PROVIDER).map(([id, name]) => {
          const s = data.summary[id] || {};
          const mine = data.keys.filter((k) => k.provider === id);
          const usable = mine.filter((k) => k.state === 'ready').length;
          const projects = Number(s.projects) || 0;
          return (
            <div key={id} className="card !p-3">
              <p className="text-[12px] font-semibold leading-4 text-brand-800">{name}</p>
              {!mine.length ? (
                <p className="muted mt-1 text-[12px] leading-4">{L('No keys yet. Add one below.', 'لا مفاتيح بعد. أضف واحدًا أدناه.')}</p>
              ) : (
                <>
                  <p className="tabular mt-1 text-[22px] font-bold leading-7">{fmt(s.left)}</p>
                  <p className="muted text-[12px] leading-4">{L('left today', 'متبقٍ اليوم')}{s.estimated ? L(' (estimated)', ' (تقديري)') : ''}</p>
                  {/* One clear thing: keys that can answer, out of the keys added. Room is per project,
                      because keys from one project share one quota (owner, 18 Dec 2026). */}
                  <p className="muted mt-1 text-[12px] leading-4">{L(`${usable} of ${mine.length} ${mine.length === 1 ? 'key' : 'keys'} can answer now`, `${usable} من ${mine.length} مفاتيح جاهزة الآن`)}</p>
                  <p className="muted text-[12px] leading-4">{L(`${fmt(s.used)} used today · ${fmt(s.limit)} a day across ${projects} ${projects === 1 ? 'project' : 'projects'}`, `استُخدم اليوم ${fmt(s.used)} · ${fmt(s.limit)} يوميًا على ${projects} مشروع`)}</p>
                </>
              )}
            </div>
          );
        })}
      </div>

      {data.servingNow && (
        <p className="rounded-2xl bg-emerald-50 px-3 py-2 text-[13px] font-semibold text-emerald-900">
          {L(`Serving now: ${data.servingNow.label || data.servingNow.id}`, `يخدم الآن: ${data.servingNow.label || data.servingNow.id}`)}
          <span className="muted font-normal"> {L(`answered ${clock(data.servingNow.at)}${data.servingNow.model ? ` with ${data.servingNow.model}` : ''}`, `أجاب ${clock(data.servingNow.at)}${data.servingNow.model ? ` بـ ${data.servingNow.model}` : ''}`)}</span>
        </p>
      )}
      </Section>

      {stale && <StaleBanner loadedAt={loadedAt} L={L} onRetry={load} busy={busy} />}
      {newerBuild && <NewerBuildBanner L={L} />}

      <Section title={L('The keys', 'المفاتيح')} hint={L('Every key in the pool, including the built-in one. The tabs carry a count, so a key is never hidden by the tab you are on.', 'كل مفتاح في المجموعة، ومنها المدمج. الألسنة تحمل عددها فلا يختفي مفتاح بسبب اللسان المفتوح.')}>
      <div className="flex flex-wrap items-center gap-1.5">
        {[['all', L('All keys', 'كل المفاتيح')], ['gemini', 'Gemini'], ['groq', 'Groq']].map(([id, name]) => {
          const n = (data.keys || []).filter((k) => id === 'all' || k.provider === id).length;
          return (
            <button key={id} type="button" className={`chip ${filter === id ? 'chip-on' : ''}`} onClick={() => setFilter(id)}>
              {name} <span className="muted">({n})</span>
            </button>
          );
        })}
        {data.canEdit && <button type="button" className="btn-primary ms-auto !min-h-[40px]" onClick={() => setAdding(true)}><Plus size={17} /> {L('Add key', 'أضف مفتاحًا')}</button>}
        <Info title={L('How the key pool works', 'كيف تعمل مجموعة المفاتيح')}>
          {L('Each request keeps the usual order (Groq first, Gemini first for long texts). Inside a provider, keys that have answered before go first, then keys never asked, then keys that failed before but are ready again; inside each group the one used longest ago goes first, so load spreads. A key is only stopped by the provider’s own refusal or by a daily limit you set here: the “requests a day” figure is an estimate for this screen and never stops a key. A refusal cools the key down and it is tried again by itself, longer each time but never for good; a daily limit comes back when the provider’s day starts. Researchers who add their own key in Settings do not use the pool.',
            'كل طلب يحافظ على الترتيب المعتاد. داخل المزوّد تأتي المفاتيح التي أجابت أولًا، ثم غير المجرَّبة، ثم التي فشلت سابقًا وجاهزة الآن، والأقدم استخدامًا أولًا. لا يوقف المفتاح إلا رفض المزوّد نفسه أو حد يومي تضعه أنت؛ رقم «الطلبات في اليوم» تقدير لهذه الشاشة ولا يوقف مفتاحًا. الرفض يريح المفتاح ثم يعود وحده، والحد اليومي يعود مع يوم المزوّد. ومفاتيح المشروع الواحد تتشارك حدًا واحدًا: الثانية فيه لا تضيف سعة.')}
        </Info>
      </div>
      {!data.canEdit && <p className="muted text-[13px]">{L('Only the super user can add or change keys.', 'لا يضيف المفاتيح أو يغيّرها إلا المشرف العام.')}</p>}
      <ErrorNote error={error} />

      <KeyTable keys={keys} L={L} canEdit={data.canEdit} busy={busy} onAct={act} open={openRows} setOpen={setOpenRows} />
      </Section>

      {(data.projects || []).filter((p) => filter === 'all' || p.provider === filter).length > 0 && (
        <div className="rounded-[18px] border border-line bg-card p-3">
          <h3 className="text-[14px] font-semibold">{L('Capacity by project', 'السعة حسب المشروع')}</h3>
          <p className="muted mt-0.5 text-[12px] leading-5">{L('Google’s limits are per project, not per key. Keys under one project share one quota, so they are counted together here.', 'حدود Google لكل مشروع لا لكل مفتاح. مفاتيح المشروع الواحد تتشارك حدًا واحدًا، لذا تُعدّ هنا معًا.')}</p>
          <ul className="mt-2 space-y-1.5">
            {(data.projects || []).filter((p) => filter === 'all' || p.provider === filter).map((p) => (
              <li key={`${p.provider}:${p.label}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-surface-wash/60 px-2.5 py-2 text-[12px]">
                {/* The provider, because a key you cannot see on this tab is usually on the other one. */}
                <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-bold text-brand-800">{PROVIDER[p.provider] || p.provider}</span>
                <span className="font-semibold">{p.project || L('No project named', 'بلا مشروع')}</span>
                <span className="muted">{p.ids.length} {p.ids.length === 1 ? L('key', 'مفتاح') : L('keys', 'مفاتيح')}</span>
                <span className="muted">{L(`${fmt(p.used)} requests today`, `${fmt(p.used)} طلبًا اليوم`)}</span>
                {p.paid
                  ? <span className="muted">{L('paid keys: no free allowance to count down', 'مفاتيح مدفوعة: لا سعة مجانية تُعدّ')}</span>
                  : p.cap ? <span className="muted">{L(`stopped at your limit of ${fmt(p.cap)}`, `يتوقف عند حدّك ${fmt(p.cap)}`)}</span> : null}
                {p.exhaustedUntil > Date.now() && <span className="font-semibold text-amber-900">{L(`Day used up, back ${clock(p.exhaustedUntil)}`, `انتهى اليوم، يعود ${clock(p.exhaustedUntil)}`)}</span>}
                {p.ids.length === 1 && !p.project && <span className="muted">{L('stands alone', 'مستقل')}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {!!(data.removedKeys || []).length && (
        <details className="rounded-[18px] border border-line bg-card p-3">
          <summary className="cursor-pointer text-[14px] font-semibold">{L(`Removed keys (${data.removedKeys.length}) — history kept`, `مفاتيح محذوفة (${data.removedKeys.length}) — السجل محفوظ`)}</summary>
          <p className="muted mt-1 text-[12px] leading-5">{L('A removed key is never used again. Its record stays so the usage below can still name what it spent.', 'المفتاح المحذوف لا يُستخدم مجددًا. يبقى سجله ليظل الاستخدام أدناه قادرًا على تسمية ما أنفقه.')}</p>
          <ul className="mt-2 space-y-1.5">
            {(data.removedKeys || []).map((k) => (
              <li key={k.id} className="rounded-xl bg-surface-wash/60 px-2.5 py-2 text-[12px]">
                <span className="font-semibold">{PROVIDER[k.provider]} · {k.label || L('Unnamed key', 'مفتاح بلا اسم')}</span>
                <span className="muted"> · <span className="font-mono" dir="ltr">{k.masked || '—'} {k.fingerprint}</span></span>
                <span className="muted"> · {L(`removed ${at(k.deletedAt)}`, `حُذف ${at(k.deletedAt)}`)} · {L(`${fmt(k.today?.used)} requests today`, `${fmt(k.today?.used)} طلبًا اليوم`)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      <Section title={L('Who is using it', 'من يستخدمه')} hint={L('Requests through the pool, by person, from the usage record.', 'الطلبات عبر المجموعة، لكل شخص، من سجل الاستخدام.')}>
      <div className="rounded-[18px] border border-line bg-card">
        <div className="flex items-center gap-2 px-3 pb-1 pt-3">
          <h3 className="flex-1 text-[14px] font-semibold">{L('Top users of the pool', 'الأكثر استخدامًا للمجموعة')}</h3>
          {[['today', L('Today', 'اليوم')], ['week', L('7 days', '7 أيام')]].map(([id, name]) => (
            <button key={id} type="button" className={`chip !min-h-[32px] ${period === id ? 'chip-on' : ''}`} onClick={() => setPeriod(id)}>{name}</button>
          ))}
        </div>
        {!top.length ? <p className="muted px-3 pb-3 text-[13px]">{L('No requests through the pool yet.', 'لا طلبات عبر المجموعة بعد.')}</p> : (
          <table className="w-full table-fixed text-[13px]">
            <thead><tr className="border-b border-line"><th className="px-3 py-2 text-start">{L('Person', 'الشخص')}</th><th className="w-20 px-2 py-2 text-end">{L('Requests', 'طلبات')}</th><th className="w-24 px-2 py-2 text-end">{L('Tokens', 'رموز')}</th><th className="w-16 px-2 py-2 text-end">{L('Share', 'الحصة')}</th></tr></thead>
            <tbody>
              {top.map((u, i) => (
                <tr key={u.uid} className={i ? 'border-t border-line' : ''}>
                  <td className="truncate px-3 py-2">{topName(u, L)}</td>
                  <td className="tabular px-2 py-2 text-end font-semibold">{fmt(u.requests)}</td>
                  <td className="tabular px-2 py-2 text-end">{fmt(u.tokens)}</td>
                  <td className="tabular px-2 py-2 text-end">{u.share}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {top.some((u) => u.kind === 'check' || u.kind === 'unknown') && (
        <p className="muted px-1 text-[12px] leading-5">
          {L('“Automated deploy checks” are the app’s own post-deploy test, one throwaway account per release, folded into one line. “No profile” is a usage record whose account no longer has a profile: the request was real, the person cannot be named.',
            '«فحوص النشر الآلية» هو اختبار التطبيق بعد كل نشر، حساب مؤقت لكل إصدار، مجمّع في سطر واحد. «بلا ملف» سجل استخدام لحساب لم يبق له ملف: الطلب حقيقي لكن لا يمكن تسمية صاحبه.')}
        </p>
      )}
      <p className="muted px-1 text-[11px] leading-5" dir="ltr">{`${L('Page build', 'إصدار الصفحة')} ${BUILD} · ${APP_VERSION}`}</p>
      <p className="muted px-1 text-[12px] leading-5">{L(`Days follow the providers’ day, which starts at midnight in California (10 AM in Cairo). Today is ${data.day}.`, `الأيام تتبع يوم المزوّدين الذي يبدأ منتصف الليل في كاليفورنيا (10 صباحًا بتوقيت القاهرة). اليوم ${data.day}.`)}</p>
      </Section>

      {adding && (
        <AddKey L={L} typical={data.typical} onClose={() => setAdding(false)}
          onAdded={async (r) => { setAdding(false); if (r?.provider) setFilter(r.provider); addProvisional(r || {}); setResult(r || null); await load(); }} />
      )}
      {replacing && (
        <ReplaceSheet k={replacing} L={L} onClose={() => setReplacing(null)}
          onDone={async (res) => { setReplacing(null); setResult({ ...res, kind: res.kind || (res.ok ? 'ok' : 'other'), message: res.message || '' }); await load(); }} />
      )}
      <ResultSheet result={result} L={L} onClose={() => setResult(null)} />
    </section>
  );
}
