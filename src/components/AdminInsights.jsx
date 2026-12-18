import { useEffect, useMemo, useState } from 'react';
import { Check, Download, ExternalLink, Loader2 } from 'lucide-react';
import { ErrorNote } from './ui.jsx';
import { useStore } from '../lib/store.js';
import { saveToDevice } from '../lib/saveFile.js';
import { STALL_DAYS, dropOff, dropOffCsv, routeName, worstStep } from '../lib/funnel.js';
import { DEFAULT_LIMITS, METERS, cleanLimits } from '../lib/limits.js';
import { AI_CAP_FIELDS, aiCapsDraft, cleanAiCaps, effectiveAiCaps } from '../lib/aiCaps.js';

const AMBER = '#E9A23B';
const CONSOLE = 'https://console.firebase.google.com/project/easy-medical-research/analytics/app/web:YmUwN2ZjNDY1YWQwMDI2OGU0NzA0OA/events';

// Admin > Drop-off: where projects stop along their steps, added up from
// every signed-in account's progress record (funnel/{uid}).
export function DropOffTab({ L, arabic }) {
  const [records, setRecords] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    import('../lib/cloud.js').then((m) => m.listFunnels()).then(setRecords).catch((e) => setError(e.message));
  }, []);
  const result = useMemo(() => (records ? dropOff(records) : null), [records]);
  if (error) return <ErrorNote error={error} />;
  if (!result) return <p className="card flex items-center gap-2 text-sm"><Loader2 size={16} className="animate-spin" aria-hidden="true" /> {L('Adding up progress…', 'أجمع التقدم…')}</p>;
  const csv = () => saveToDevice(new Blob([dropOffCsv(result, arabic)], { type: 'text/csv' }), `easy-research-drop-off-${new Date().toISOString().slice(0, 10)}.csv`);
  const tiles = [
    [L('Accounts', 'الحسابات'), result.accounts],
    [L('Projects', 'المشاريع'), result.projects],
    [L('Never picked a start', 'لم يختر بداية'), result.noStart],
    [L('Finished a route', 'أنهى المسار'), result.finished],
  ];
  return (
    <section className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {tiles.map(([label, n]) => (
          <div key={label} className="card !p-3 text-center"><p className="tabular text-[22px] font-bold">{n}</p><p className="muted text-[12px] leading-4">{label}</p></div>
        ))}
      </div>
      {result.noStart > 0 && (
        <p className="rounded-[14px] px-3 py-2 text-[13px] leading-5" style={{ background: `${AMBER}1F` }}>
          {L(`${result.noStart} ${result.noStart === 1 ? 'project was' : 'projects were'} made but never given a start or a paper (${result.noStartStalled} untouched for ${STALL_DAYS}+ days). That is the first drop-off, before step 1.`,
            `${result.noStart} مشاريع أُنشئت ولم تُعطَ بداية أو ورقة (${result.noStartStalled} لم تُلمس منذ ${STALL_DAYS} أيام أو أكثر). هذا أول تسرّب، قبل الخطوة 1.`)}
        </p>
      )}
      {!result.routes.length && <p className="card text-sm">{L('No project has started a route yet.', 'لم يبدأ أي مشروع مسارًا بعد.')}</p>}
      {result.routes.map((r) => <RouteFunnel key={r.key} route={r} L={L} arabic={arabic} />)}
      <div className="grid gap-2 sm:grid-cols-2">
        <button type="button" className="btn-soft justify-center" onClick={csv}><Download size={17} aria-hidden="true" /> {L('Table as CSV', 'الجدول CSV')}</button>
        <a className="btn-soft justify-center" href={CONSOLE} target="_blank" rel="noreferrer"><ExternalLink size={17} aria-hidden="true" /> {L('Google Analytics events', 'أحداث Google Analytics')}</a>
      </div>
      <p className="muted px-1 text-[12px] leading-5">
        {L(`Counts signed-in accounts whose usage sharing is on. "Stuck" means the project has not changed for ${STALL_DAYS} days. People who use the app without signing in show up only in Google Analytics, as the events step_reached, step_done, step_skipped and route_finished.`,
          `يُحسب فقط من سجّل الدخول وترك مشاركة الاستخدام مفعّلة. "متوقف" يعني أن المشروع لم يتغير منذ ${STALL_DAYS} أيام. من يستخدم التطبيق دون تسجيل دخول يظهر فقط في Google Analytics بالأحداث step_reached وstep_done وstep_skipped وroute_finished.`)}
      </p>
    </section>
  );
}

function RouteFunnel({ route, L, arabic }) {
  const worst = worstStep(route);
  const top = Math.max(1, route.total);
  return (
    <section className="card space-y-2">
      <div>
        <h3 className="text-[15px] font-bold leading-6">{routeName(route.pathway, route.start, arabic)}</h3>
        <p className="muted text-[13px]">{L(`${route.total} ${route.total === 1 ? 'project' : 'projects'}, ${route.finished} finished`, `${route.total} مشاريع، أنهى ${route.finished}`)}</p>
      </div>
      {worst && (
        <p className="rounded-[12px] px-3 py-2 text-[13px] font-semibold leading-5" style={{ background: `${AMBER}1F` }}>
          {L(`Biggest drop: step ${worst.index + 1}, ${worst.step.en}. ${worst.lost} of ${worst.step.reached} went no further (${Math.round(worst.share * 100)}%).`,
            `أكبر تسرّب: الخطوة ${worst.index + 1}، ${worst.step.ar}. ${worst.lost} من ${worst.step.reached} لم يتجاوزوها (${Math.round(worst.share * 100)}%).`)}
        </p>
      )}
      <ol className="space-y-1.5">
        {route.steps.map((s, i) => (
          <li key={s.id} className="text-[13px]">
            <div className="flex items-baseline gap-2">
              <span className="tabular w-5 shrink-0 text-end font-semibold">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate">{arabic ? s.ar : s.en}</span>
              <span className="tabular shrink-0 font-semibold">{s.reached}</span>
            </div>
            <div className="ms-7 mt-0.5 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div className="h-full rounded-full bg-brand-600" style={{ width: `${Math.round((s.reached / top) * 100)}%` }} />
            </div>
            <p className="muted ms-7 mt-0.5 text-[12px]">
              {L(`${s.done} done · ${s.skipped} skipped · ${s.here} on it now`, `${s.done} أنجز · ${s.skipped} تخطّى · ${s.here} عليها الآن`)}
              {s.stalled > 0 && <span className="font-semibold" style={{ color: '#9A6212' }}> · {L(`${s.stalled} stuck ${STALL_DAYS}+ days`, `${s.stalled} متوقف ${STALL_DAYS}+ أيام`)}</span>}
            </p>
          </li>
        ))}
        <li className="flex items-baseline gap-2 text-[13px] font-semibold">
          <span className="w-5 shrink-0 text-end"><Check size={14} aria-hidden="true" /></span>
          <span className="flex-1">{L('Finished', 'أنهى')}</span>
          <span className="tabular">{route.finished}</span>
        </li>
      </ol>
    </section>
  );
}

// Admin > Limits: the free allowances and whether they apply.
export function LimitsTab({ L, canEdit }) {
  const [saved] = useStore('limitsConfig', null);
  const [draft, setDraft] = useState(() => cleanLimits(saved || DEFAULT_LIMITS));
  const [touched, setTouched] = useState(false);
  // The saved limits may arrive from the account after the tab opened: show them, unless an edit has begun.
  useEffect(() => { if (!touched) setDraft(cleanLimits(saved || DEFAULT_LIMITS)); }, [saved]); // eslint-disable-line react-hooks/exhaustive-deps
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const modes = [
    ['off', L('Off', 'متوقفة'), L('No meters and no limits.', 'لا مؤشرات ولا حدود.')],
    ['preview', L('Beta preview', 'معاينة تجريبية'), L('People see the amber meters, but nothing is ever stopped.', 'يرى الناس المؤشرات الكهرمانية، لكن لا يتوقف شيء.')],
    ['on', L('On', 'مفعّلة'), L('Free accounts stop at their allowance. Paid and institution plans never do.', 'تتوقف الحسابات المجانية عند حدها. الخطط المدفوعة وخطط المؤسسات لا تتوقف.')],
  ];
  const save = async () => {
    setBusy(true); setMsg(''); setError('');
    try {
      await (await import('../lib/cloud.js')).saveLimits(cleanLimits(draft));
      setTouched(false);
      setMsg(L('Saved. Everyone gets it the next time they open the app.', 'حُفظ. يصل إلى الجميع عند فتح التطبيق في المرة القادمة.'));
    } catch (e) { setError(e.message); }
    setBusy(false);
  };
  return (
    <section className="space-y-3">
      <fieldset className="card space-y-2" disabled={!canEdit}>
        <legend className="sr-only">{L('Limits', 'الحدود')}</legend>
        {modes.map(([id, name, what]) => (
          <label key={id} className="flex min-h-[44px] cursor-pointer items-start gap-3">
            <input type="radio" name="limits-mode" className="mt-1" checked={draft.mode === id} onChange={() => { setTouched(true); setDraft({ ...draft, mode: id }); }} />
            <span><span className="block text-[15px] font-semibold">{name}</span><span className="muted block text-[13px] leading-5">{what}</span></span>
          </label>
        ))}
      </fieldset>
      <fieldset className="card space-y-2" disabled={!canEdit}>
        <legend className="sr-only">{L('Free allowance a month', 'الحد المجاني شهريًا')}</legend>
        <p className="text-[14px] font-semibold">{L('Free each month', 'المجاني كل شهر')}</p>
        {METERS.map((m) => (
          <label key={m.id} className="flex items-center gap-3 text-[14px]">
            <span className="min-w-0 flex-1 capitalize">{L(m.en[1], m.ar)}</span>
            <input type="number" min="0" step="1" className="input !w-24 text-center" value={draft.free[m.id]}
              onChange={(e) => { setTouched(true); setDraft({ ...draft, free: { ...draft.free, [m.id]: e.target.value } }); }} />
          </label>
        ))}
        <p className="muted text-[12px] leading-5">
          {L('A reference check counts once per uploaded paper (or per new list pasted on the Verify page). A full review counts once per uploaded paper. Each originality check counts. AI actions are not limited, because they run on each person’s own key.',
            'فحص المراجع يُحسب مرة لكل ورقة مرفوعة (أو لكل قائمة جديدة في صفحة التحقق). المراجعة الكاملة تُحسب مرة لكل ورقة مرفوعة. كل فحص أصالة يُحسب. لا حد لعمليات الذكاء الاصطناعي لأنها تعمل بمفتاح كل شخص.')}
        </p>
      </fieldset>
      {canEdit
        ? <button type="button" className="btn-primary w-full justify-center" disabled={busy} onClick={save}>{busy ? <Loader2 size={17} className="animate-spin" /> : <Check size={17} />} {L('Save the limits', 'احفظ الحدود')}</button>
        : <p className="muted text-[13px]">{L('Only the super user can change the limits.', 'لا يغيّر الحدود إلا المشرف العام.')}</p>}
      <ErrorNote error={error} />
      {msg && <p className="rounded-2xl bg-brand-50 p-3 text-sm font-semibold text-brand-900">{msg}</p>}
      <p className="muted px-1 text-[12px] leading-5">
        {L('Counts are kept on each device, so they are a soft limit for now. Payments are not connected: when limits are on, Plans still says payments are coming.',
          'تُحفظ العدّات على كل جهاز، فهي حد مرن حاليًا. الدفع غير مفعّل: عند تفعيل الحدود تقول صفحة الخطط إن الدفع قادم.')}
      </p>
      <AiCapCard L={L} canEdit={canEdit} />
    </section>
  );
}

// Admin > Limits, second card: the shared-key AI cap kept in config/ai. The
// server reads that document over AI_DEFAULTS, so this card shows the number
// actually in force and whether the document or the code default set it, and
// writes only the two cap fields. Only a super user may write it; the rules
// check config/{doc} again.
export function AiCapCard({ L, canEdit }) {
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState(null);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    import('../lib/cloud.js')
      .then((m) => m.readAiCaps())
      .then((doc) => { if (live) { setSaved(doc || {}); setDraft(aiCapsDraft(doc || {})); } })
      .catch((e) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, []);

  const eff = effectiveAiCaps(saved || {});
  const save = async () => {
    setMsg(''); setError('');
    const cleaned = cleanAiCaps(draft || {});
    if (cleaned.error) {
      setError(cleaned.error === 'poolBelowPerson'
        ? L('The pool has to be at least what one researcher may use.', 'لازم يكون المخزون المشترك أكبر من حد الفرد أو يساويه.')
        : L('Write a whole number, zero or more, in both boxes.', 'اكتب عددًا صحيحًا، صفرًا أو أكثر، في الخانتين.'));
      return;
    }
    setBusy(true);
    try {
      await (await import('../lib/cloud.js')).saveAiCaps(cleaned.caps);
      setSaved({ ...(saved || {}), ...cleaned.caps });
      setTouched(false);
      setMsg(L('Saved. The server reads it on the next AI call.', 'حُفظ. السيرفر يقرأه في أول نداء ذكاء بعد كده.'));
    } catch (e) { setError(e.message); }
    setBusy(false);
  };

  return (
    <section className="card space-y-2">
      <div>
        <p className="text-[14px] font-semibold">{L('Shared AI cap (the app’s own key)', 'حد الذكاء المشترك (مفتاح التطبيق)')}</p>
        <p className="muted text-[12px] leading-5">
          {L('A full review makes dozens of calls, so the per-person cap has to clear one review. Kept in config/ai, where the server reads it.',
            'المراجعة الكاملة بتعمل عشرات النداءات، فحد الفرد لازم يعدّي مراجعة كاملة. محفوظ في config/ai والسيرفر بيقرأه من هناك.')}
        </p>
      </div>
      <fieldset className="space-y-2" disabled={!canEdit || !draft}>
        <legend className="sr-only">{L('Shared AI cap', 'حد الذكاء المشترك')}</legend>
        {AI_CAP_FIELDS.map((f) => (
          <label key={f.key} className="flex items-center gap-3 text-[14px]">
            <span className="min-w-0 flex-1">{L(f.en, f.ar)}</span>
            <input type="number" min="0" step="1" className="input !w-24 text-center" value={draft ? draft[f.key] : ''}
              onChange={(e) => { setTouched(true); setDraft({ ...draft, [f.key]: e.target.value }); }} />
          </label>
        ))}
      </fieldset>
      <div>
        <p className="muted text-[12px] font-semibold uppercase tracking-wide">{L('In force now', 'الساري الآن')}</p>
        <ul className="space-y-1 text-[13px]">
          {AI_CAP_FIELDS.map((f) => (
            <li key={f.key} className="flex items-baseline gap-2">
              <span className="min-w-0 flex-1">{L(f.en, f.ar)}</span>
              <span className="tabular font-bold">{eff[f.key].value.toLocaleString('en-US')}</span>
              <span className="muted shrink-0 text-[12px]">
                {eff[f.key].from === 'document' ? L('from config/ai', 'من config/ai') : L('code default', 'افتراضي الكود')}
              </span>
            </li>
          ))}
        </ul>
      </div>
      {canEdit
        ? <button type="button" className="btn-primary w-full justify-center" disabled={busy || !draft} onClick={save}>{busy ? <Loader2 size={17} className="animate-spin" /> : <Check size={17} />} {L('Save the AI cap', 'احفظ حد الذكاء')}</button>
        : <p className="muted text-[13px]">{L('Only the super user can change the AI cap.', 'لا يغيّر حد الذكاء إلا المشرف العام.')}</p>}
      <ErrorNote error={error} />
      {msg && <p className="rounded-2xl bg-brand-50 p-3 text-sm font-semibold text-brand-900">{msg}</p>}
      <p className="muted text-[12px] leading-5">
        {L('The figures above are what the server would use right now: a value in config/ai when one is saved there, otherwise the default written in the code.',
          'الأرقام اللي فوق هي اللي السيرفر بيستخدمها دلوقتي: قيمة من config/ai لو موجودة، وإلا الافتراضي المكتوب في الكود.')}
      </p>
    </section>
  );
}
