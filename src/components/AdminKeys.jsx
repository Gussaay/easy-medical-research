import { useEffect, useState } from 'react';
import { Check, FlaskConical, Loader2, Plus, Power, Trash2 } from 'lucide-react';
import { ErrorNote, Info, Sheet } from './ui.jsx';

// Admin > AI keys: the shared Gemini and Groq keys every researcher's free app
// AI runs on (functions/keyPool.js). Managers see it; only the super user
// adds, tests, switches or removes keys, as with Limits. Keys go to the
// server and never come back: the list only shows them masked.

const PROVIDER = { gemini: 'Gemini', groq: 'Groq' };
const api = async (action, data) => (await import('../lib/cloud.js')).aiKeys(action, data);
const fmt = (n) => Number(n || 0).toLocaleString('en-US');
const clock = (t) => new Date(t).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });

function stateChip(k, L) {
  const map = {
    ready: ['bg-emerald-50 text-emerald-800', L('Working', 'يعمل')],
    resting: ['bg-amber-50 text-amber-800', L(`Resting until ${clock(k.restUntil)}`, `في راحة حتى ${clock(k.restUntil)}`)],
    rejected: ['bg-red-50 text-red-800', L('Not accepted by the provider', 'رفضه المزوّد')],
    off: ['bg-surface-wash text-ink-soft', L('Switched off', 'متوقف')],
    missing: ['bg-surface-wash text-ink-soft', L('Not in the secret store', 'غير موجود في مخزن الأسرار')],
  };
  const [cls, text] = map[k.state] || map.off;
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-[12px] font-semibold ${cls}`}>{text}</span>;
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

function KeyCard({ k, L, canEdit, busy, onAct }) {
  const r = k.today;
  const limitWord = r.source === 'provider' ? L('Groq’s own figure', 'رقم Groq نفسه') : r.source === 'owner' ? L('your limit', 'حدّك') : L('typical free limit', 'الحد المجاني المعتاد');
  return (
    <li className="card space-y-2 !p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[12px] font-bold text-brand-800">{PROVIDER[k.provider]}</span>
        <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{k.label || L('Unnamed key', 'مفتاح بلا اسم')}</span>
        {stateChip(k, L)}
      </div>
      <p className="muted flex flex-wrap gap-x-3 text-[12px]">
        <span className="font-mono" dir="ltr">{k.masked || '—'}</span>
        {k.builtin && <span>{L('Built-in key, used after the pool', 'المفتاح المدمج، يُستخدم بعد المجموعة')}</span>}
      </p>
      <div className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 text-[13px]">
        <LeftBar r={r} />
        <span className="tabular font-semibold">{fmt(r.used)} / {fmt(r.limit)}</span>
        <span className="muted text-[12px]">
          {L(`${fmt(r.left)} left today`, `متبقٍ اليوم ${fmt(r.left)}`)}{r.estimated ? L(' (estimated)', ' (تقديري)') : ''} · {limitWord}
        </span>
        <Week week={k.week} />
      </div>
      <p className="muted flex flex-wrap gap-x-3 text-[12px]">
        <span>{L(`${fmt(r.tokens)} tokens`, `${fmt(r.tokens)} رمز`)}</span>
        <span>{L(`${r.users} ${r.users === 1 ? 'person' : 'people'} today`, `${r.users} أشخاص اليوم`)}</span>
        {r.errors > 0 && <span>{L(`${r.errors} ${r.errors === 1 ? 'refusal' : 'refusals'}`, `${r.errors} رفض`)}</span>}
        {k.topUser && <span>{L('Top user: ', 'الأكثر استخدامًا: ')}{k.topUser.name || k.topUser.email || '—'}</span>}
      </p>
      {k.lastError && k.state !== 'ready' && <p className="text-[12px] text-red-800">{L('Last refusal: ', 'آخر رفض: ')}{k.lastError}</p>}
      {canEdit && (
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className="btn-soft !min-h-[36px] !px-3 !text-[13px]" disabled={!!busy || k.state === 'missing'} onClick={() => onAct('test', k)}>
            {busy === `test-${k.id}` ? <Loader2 size={15} className="animate-spin" /> : <FlaskConical size={15} />} {L('Test', 'اختبار')}
          </button>
          <button type="button" className="btn-soft !min-h-[36px] !px-3 !text-[13px]" disabled={!!busy} onClick={() => onAct('toggle', k)}>
            <Power size={15} /> {k.on ? L('Switch off', 'إيقاف') : L('Switch on', 'تشغيل')}
          </button>
          <button type="button" className="btn-ghost !min-h-[36px] !px-3 !text-[13px]" disabled={!!busy} onClick={() => onAct('limit', k)}>
            {L('Daily limit', 'الحد اليومي')}
          </button>
          {!k.builtin && (
            <button type="button" className="btn-ghost !min-h-[36px] !px-3 !text-[13px] text-red-700" disabled={!!busy} onClick={() => onAct('remove', k)}>
              <Trash2 size={15} /> {L('Remove', 'حذف')}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

function AddKey({ L, typical, onClose, onAdded }) {
  const [draft, setDraft] = useState({ provider: 'gemini', label: '', key: '', dailyLimit: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const add = async () => {
    setBusy(true); setError('');
    try {
      const res = await api('add', { ...draft, dailyLimit: draft.dailyLimit ? Number(draft.dailyLimit) : null });
      setDraft({ ...draft, key: '' });
      onAdded(res);
    } catch (e) { setError(e.message); }
    setBusy(false);
  };
  return (
    <Sheet open onClose={onClose} title={L('Add a key to the pool', 'أضف مفتاحًا إلى المجموعة')}>
      <div className="space-y-3">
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
            placeholder={draft.provider === 'groq' ? 'gsk_…' : 'AIza…'} value={draft.key} onChange={(e) => setDraft({ ...draft, key: e.target.value })} />
        </label>
        <label className="block text-[14px] font-semibold">{L('Requests a day (optional)', 'الطلبات في اليوم (اختياري)')}
          <input className="input mt-1" type="number" min="1" step="1" placeholder={String(typical?.[draft.provider] || '')} value={draft.dailyLimit} onChange={(e) => setDraft({ ...draft, dailyLimit: e.target.value })} />
          <span className="muted mt-1 block text-[12px] font-normal leading-5">
            {draft.provider === 'groq'
              ? L('Leave empty to use the daily limit Groq reports with each answer.', 'اتركه فارغًا لاستخدام الحد اليومي الذي يرسله Groq مع كل إجابة.')
              : L(`Google does not report what is left, so the dashboard estimates it from this number (${typical?.gemini || 250} if empty). Copy it from the key's rate-limit page in AI Studio for a closer figure.`, `لا تذكر Google المتبقي، لذا تُقدّره اللوحة من هذا الرقم (${typical?.gemini || 250} إن تُرك فارغًا).`)}
          </span>
        </label>
        <p className="muted text-[12px] leading-5">{L('The key is tested with one short request, then saved on the server. It is never shown again in full.', 'يُختبر المفتاح بطلب قصير ثم يُحفظ على الخادم، ولا يُعرض كاملًا مرة أخرى.')}</p>
        <ErrorNote error={error} />
        <button type="button" className="btn-primary w-full justify-center" disabled={busy || !draft.key.trim()} onClick={add}>
          {busy ? <Loader2 size={17} className="animate-spin" /> : <Plus size={17} />} {L('Test and add', 'اختبر وأضف')}
        </button>
      </div>
    </Sheet>
  );
}

export function AiKeysTab({ L }) {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState('load');
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [adding, setAdding] = useState(false);
  const [period, setPeriod] = useState('today');
  const [filter, setFilter] = useState('all');

  const load = async () => {
    setBusy('load'); setError('');
    try { setData(await api('list')); } catch (e) { setError(e.message); }
    setBusy('');
  };
  useEffect(() => { load(); }, []);

  const act = async (what, k) => {
    setMsg(''); setError('');
    let action = what; let extra = {};
    if (what === 'toggle') { action = 'update'; extra = { on: !k.on }; }
    if (what === 'limit') {
      const v = window.prompt(L(`Requests a day for “${k.label}”. Leave empty for the ${k.provider === 'groq' ? 'figure Groq reports' : 'typical free limit'}.`, `الطلبات في اليوم لـ «${k.label}». اتركه فارغًا للحد المعتاد.`), k.dailyLimit || '');
      if (v === null) return;
      action = 'update'; extra = { dailyLimit: v.trim() ? Number(v) : null };
    }
    if (what === 'remove' && !window.confirm(L(`Remove “${k.label}” from the pool? Its key is deleted from the server.`, `حذف «${k.label}» من المجموعة؟ يُحذف مفتاحه من الخادم.`))) return;
    setBusy(`${what}-${k.id}`);
    try {
      const res = await api(action, { id: k.id, ...extra });
      if (what === 'test') setMsg(res.ok ? L(`“${k.label}” answered (${res.model}).`, `أجاب «${k.label}» (${res.model}).`) : L(`“${k.label}” did not answer: ${res.message}`, `لم يُجب «${k.label}»: ${res.message}`));
      await load();
    } catch (e) { setError(e.message); setBusy(''); }
  };

  if (!data) {
    return (
      <section className="space-y-2">
        {busy === 'load' && <p className="card flex items-center gap-2 text-sm"><Loader2 size={16} className="animate-spin" /> {L('Loading the AI keys…', 'جارٍ تحميل مفاتيح الذكاء…')}</p>}
        <ErrorNote error={error} />
      </section>
    );
  }

  const keys = data.keys.filter((k) => filter === 'all' || k.provider === filter);
  const top = data.top?.[period] || [];
  return (
    <section className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        {Object.entries(PROVIDER).map(([id, name]) => {
          const s = data.summary[id];
          return (
            <div key={id} className="card !p-3">
              <p className="text-[12px] font-semibold leading-4 text-brand-800">{name}</p>
              <p className="tabular mt-1 text-[22px] font-bold leading-7">{fmt(s.left)}</p>
              <p className="muted text-[12px] leading-4">{L('left today', 'متبقٍ اليوم')}{s.estimated ? L(' (estimated)', ' (تقديري)') : ''}</p>
              <p className="muted mt-1 text-[12px] leading-4">{L(`${s.ready} of ${s.keys} keys working · ${fmt(s.used)} used today · ${fmt(s.limit)} a day on the working keys`, `${s.ready} من ${s.keys} مفاتيح تعمل · استُخدم اليوم ${fmt(s.used)} · ${fmt(s.limit)} يوميًا على المفاتيح العاملة`)}</p>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {[['all', L('All keys', 'كل المفاتيح')], ['gemini', 'Gemini'], ['groq', 'Groq']].map(([id, name]) => (
          <button key={id} type="button" className={`chip ${filter === id ? 'chip-on' : ''}`} onClick={() => setFilter(id)}>{name}</button>
        ))}
        {data.canEdit && <button type="button" className="btn-primary ms-auto !min-h-[40px]" onClick={() => setAdding(true)}><Plus size={17} /> {L('Add key', 'أضف مفتاحًا')}</button>}
        <Info title={L('How the key pool works', 'كيف تعمل مجموعة المفاتيح')}>
          {L('Each request keeps the usual order (Groq first, Gemini first for long texts). Inside a provider, the key with the most room left today answers; a key that is refused rests and the next one takes over; the built-in key from the secret store comes last. Researchers who add their own key in Settings do not use the pool. Google gives no remaining figure, so Gemini figures are estimates from the daily limit and today’s count. Groq sends its real limit and remaining requests with each answer. Keys from the same Google Cloud project, or the same Groq organisation, share one limit, so only keys from separate projects add capacity.',
            'كل طلب يحافظ على الترتيب المعتاد. داخل المزوّد يُجيب المفتاح الأكثر سعة اليوم، والمفتاح المرفوض يرتاح ويأخذ التالي مكانه، والمفتاح المدمج يأتي أخيرًا. أرقام Gemini تقديرية، وأرقام Groq من Groq نفسه. المفاتيح من نفس المشروع تتشارك حدًا واحدًا.')}
        </Info>
      </div>
      {!data.canEdit && <p className="muted text-[13px]">{L('Only the super user can add or change keys.', 'لا يضيف المفاتيح أو يغيّرها إلا المشرف العام.')}</p>}
      <ErrorNote error={error} />
      {msg && <p className="flex items-center gap-2 rounded-2xl bg-brand-50 p-3 text-sm font-semibold text-brand-900"><Check size={16} /> {msg}</p>}

      <ul className="space-y-2">
        {keys.map((k) => <KeyCard key={k.id} k={k} L={L} canEdit={data.canEdit} busy={busy} onAct={act} />)}
      </ul>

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
                  <td className="truncate px-3 py-2">{u.name || u.email || L('Removed account', 'حساب محذوف')}</td>
                  <td className="tabular px-2 py-2 text-end font-semibold">{fmt(u.requests)}</td>
                  <td className="tabular px-2 py-2 text-end">{fmt(u.tokens)}</td>
                  <td className="tabular px-2 py-2 text-end">{u.share}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="muted px-1 text-[12px] leading-5">{L(`Days follow the providers’ day, which starts at midnight in California (10 AM in Cairo). Today is ${data.day}.`, `الأيام تتبع يوم المزوّدين الذي يبدأ منتصف الليل في كاليفورنيا (10 صباحًا بتوقيت القاهرة). اليوم ${data.day}.`)}</p>

      {adding && (
        <AddKey L={L} typical={data.typical} onClose={() => setAdding(false)}
          onAdded={async (res) => {
            setAdding(false);
            setMsg(res.test?.ok ? L('Key tested and added to the pool.', 'اختُبر المفتاح وأُضيف إلى المجموعة.') : L(`Key added, but its test was refused for now (${res.test?.message}). It rests and is tried again later.`, `أُضيف المفتاح لكن اختباره رُفض الآن (${res.test?.message}).`));
            await load();
          }} />
      )}
    </section>
  );
}
