import { useEffect, useState } from 'react';
import { Building2, Check, Download, KeyRound, Plus, Trash2 } from 'lucide-react';
import { Page, CopyButton } from '../components/ui.jsx';
import { tabFromUrl } from '../lib/modules.js';
import { useArabic } from '../lib/lang.js';
import { getStore, setStore, uid, useStore } from '../lib/store.js';
import { saveToDevice } from '../lib/saveFile.js';
import { AllMeters } from '../components/UsageMeter.jsx';
import { DEFAULT_LIMITS, METERS, cleanLimits } from '../lib/limits.js';
import { PLANS, checkSeatCode, daysLeft, entitlements, makeSeatCodes, orgTag, seatsCsv, tierOf, usedToday } from '../lib/licence.js';
import { allowanceNote, allowanceView } from '../lib/aicount.js';
import { refreshAiQuota } from '../lib/ai.js';

// Plans and institution licences. The screens and the rules are real; payment
// is not connected, so nothing here can take money.
export default function Plans() {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const [tab, setTab] = useState(() => tabFromUrl(['plans', 'join', 'institution'], 'plans'));
  const tabs = [
    ['plans', L('Plans', 'الخطط')],
    ['join', L('Join with a code', 'انضم برمز')],
    ['institution', L('For institutions', 'للمؤسسات')],
  ];
  return (
    <Page title={L('Plans & licences', 'الخطط والتراخيص')} subtitle={L('Free, personal and institution plans', 'الخطة المجانية والشخصية وخطة المؤسسات')}>
      <p className="rounded-2xl bg-gold-100 p-3 text-sm font-semibold text-slate-700">
        {L('Preview: payments are not connected yet, so nothing on these screens charges you.',
          'معاينة: الدفع غير مفعّل بعد، فلا شيء في هذه الشاشات يأخذ منك مالًا.')}
      </p>
      <div className="flex flex-wrap gap-2" role="tablist">
        {tabs.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id}
            className={`chip ${tab === id ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}
            onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {tab === 'plans' && <PlanList L={L} />}
      {tab === 'join' && <Join L={L} />}
      {tab === 'institution' && <Institution L={L} />}
    </Page>
  );
}

function PlanList({ L }) {
  const [licence] = useStore('licence', {});
  const [usage] = useStore('aiUsage', {});
  const [quota] = useStore('aiQuota', null);
  const [library] = useStore('library', []);
  const [limitsConfig] = useStore('limitsConfig', null);
  const limits = cleanLimits(limitsConfig || DEFAULT_LIMITS);
  const ent = entitlements(licence);
  const [account] = useStore('account', null);
  const tier = tierOf({ account, licence });
  const counts = allowanceView({ usage, quota });
  const note = allowanceNote(counts, L);
  // The allowance is the server's number, so read it when this page opens rather
  // than showing whatever was last seen on another screen.
  // The server's count, re-read whenever this page opens or the app comes back
  // to the foreground, so the allowance line is never a stale number.
  useEffect(() => {
    refreshAiQuota();
    const onVisible = () => { if (document.visibilityState === 'visible') refreshAiQuota(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);
  const fmt = (n) => (n === Infinity ? L('no limit', 'بلا حد') : n);
  return (
    <>
      <section className="card space-y-2">
        <h2 className="font-extrabold">{L('Your plan', 'خطتك')}: {L(ent.plan.name, ent.plan.ar)}{licence.orgName ? ` · ${licence.orgName}` : ''}</h2>
        {/* The two states every limit hangs on, in one line, and true of the mode in force
            (owner, 18 Dec 2026): a page cannot say "limited" and "unlimited" at once. */}
        <p className="text-sm font-semibold">
          {tier.unlimited
            ? L('Paid: unlimited from the app. No daily allowance and no monthly free checks. Your provider’s own limits still apply to any key you use.', 'مدفوع: بلا حد من التطبيق. لا حد يومي ولا فحوص مجانية شهرية. وتبقى حدود المزوّد نفسه سارية على أي مفتاح تستخدمه.')
            : limits.mode === 'on'
              ? L('Free: limited. The daily allowance and the monthly free checks below apply.', 'مجاني: محدود. يسري الحد اليومي والفحوص المجانية أدناه.')
              : limits.mode === 'preview'
                ? L('Free: the numbers below are what a free plan will have. Nothing is stopped during the beta.', 'مجاني: الأرقام أدناه هي ما ستكون عليه الخطة المجانية. لا شيء يتوقف خلال الفترة التجريبية.')
                : L('Free: no limits at the moment.', 'مجاني: بلا حدود حاليًا.')}
        </p>
        {tier.unlimited && (
          <p className="muted text-[12px] leading-5">{L('The price and the way to pay are set by the app’s owner and are not built yet. Nothing on this page charges you.', 'السعر وطريقة الدفع يضعهما صاحب التطبيق ولم يُبنَيا بعد. لا شيء في هذه الصفحة يأخذ منك مالًا.')}</p>
        )}
        {ent.expired && <p className="text-sm font-semibold text-amber-800">{L('Your institution licence has ended, so you are back on Free.', 'انتهى ترخيص مؤسستك فعدت إلى الخطة المجانية.')}</p>}
        <p className="text-sm">{L('Saved items', 'العناصر المحفوظة')}: {limits.mode === 'on' || ent.plan.id !== 'free' ? `${library.length} / ${fmt(ent.savedLimit)}` : `${library.length} · ${L('no limit during the beta', 'بلا حد خلال الفترة التجريبية')}`}</p>
        {/* Two counters, two scopes: the device's actions, and the app's own allowance (server). */}
        <p className="text-sm">{L('AI actions today (any AI, on this device)', 'عمليات الذكاء الاصطناعي اليوم (أي ذكاء، على هذا الجهاز)')}: {counts.actions || usedToday(usage)}</p>
        {counts.appKnown && !counts.unlimited && counts.appLimit != null && (
          <p className="text-sm">{L(`App AI allowance left today: ${counts.appLeft} of ${counts.appLimit}`, `حد ذكاء التطبيق المتبقي اليوم: ${counts.appLeft} من ${counts.appLimit}`)}</p>
        )}
        {note && <p className="muted text-[12px] leading-5">{note}</p>}
        <AllMeters ids={METERS.map((m) => m.id)} />
        <p className="muted text-[13px]">
          {L('The app’s own AI runs on a daily allowance (shown in Settings). With your own Gemini or Groq key there is no limit from the app. The meters above show the free checks each month.',
            'ذكاء التطبيق يعمل بحد يومي (يظهر في الإعدادات). وبمفتاح Gemini أو Groq الخاص بك لا حد من التطبيق. المؤشرات أعلاه توضح الفحوص المجانية كل شهر.')}
        </p>
      </section>
      {PLANS.map((plan) => (
        <section key={plan.id} className={`card space-y-2 ${ent.plan.id === plan.id ? 'ring-2 ring-brand-600' : ''}`}>
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-lg font-extrabold">{L(plan.name, plan.ar)}</h3>
            <p className="font-bold text-brand-800">
              {plan.invoiced ? L('Invoiced to the institution', 'فاتورة للمؤسسة')
                : plan.price.egp ? L(`About ${plan.price.egp} EGP or $${plan.price.usd} a month`, `حوالي ${plan.price.egp} جنيه مصري أو ${plan.price.usd} دولارات شهريًا`)
                  : L('Free', 'مجانًا')}
            </p>
          </div>
          <ul className="space-y-1 text-sm">
            {[...plan.features, ...(plan.id === 'free' && limits.mode !== 'off' ? METERS.map((m) => [`${limits.free[m.id]} ${m.en[limits.free[m.id] === 1 ? 0 : 1]} a month`, `${limits.free[m.id]} من ${m.ar} شهريًا`]) : [])]
              .map(([en, ar]) => (plan.id === 'free' && en === '20 saved items' && limits.mode !== 'on'
                // Same truth as the line at the top: during the beta saved items are not stopped.
                ? [L('No limit on saved items during the beta', 'بلا حد للعناصر المحفوظة خلال الفترة التجريبية'), ar]
                : [en, ar]))
              .map(([en, ar]) => <li key={en} className="flex items-center gap-2"><Check size={15} className="text-green-700" /> {L(en, ar)}</li>)}
          </ul>
          {plan.id === 'personal' && (
            <button className="btn-soft w-full" disabled>{L('Payments not connected yet', 'الدفع غير مفعّل بعد')}</button>
          )}
        </section>
      ))}
    </>
  );
}

function Join({ L }) {
  const [licence, setLicence] = useStore('licence', {});
  const [code, setCode] = useState('');
  const [name, setName] = useState(() => getStore('settings', {}).myName || '');
  const [message, setMessage] = useState('');
  const join = () => {
    const r = checkSeatCode(code);
    if (!r.ok) {
      setMessage(r.reason === 'format'
        ? L('That does not look like a seat code. It should look like ERA-XXXX-XXXX-X.', 'لا يبدو هذا رمز مقعد. يجب أن يكون بالشكل ERA-XXXX-XXXX-X.')
        : L('One character is wrong: the code’s check letter does not match. Look at it again.', 'هناك حرف خاطئ: حرف التحقق لا يطابق. راجع الرمز مرة أخرى.'));
      return;
    }
    const orgs = getStore('institutions', []);
    const org = orgs.find((o) => orgTag(o.id) === r.tag);
    setLicence({ plan: 'institution', code: r.code, tag: r.tag, orgName: org?.name || '', expires: org?.expires || '', joinedAt: new Date().toISOString(), memberName: name.trim(), verified: false });
    if (org) {
      const members = (org.members || []).filter((m) => m.code !== r.code);
      setStore('institutions', orgs.map((o) => (o.id === org.id ? { ...o, members: [...members, { code: r.code, name: name.trim(), joinedAt: new Date().toISOString() }] } : o)));
    }
    setMessage(L('Code accepted. Your institution plan is on for this device.', 'قُبل الرمز. خطة مؤسستك مفعّلة على هذا الجهاز.'));
  };
  return (
    <section className="card space-y-3">
      <p className="muted text-sm leading-relaxed">
        {L('If your university or hospital gave you a seat code, enter it here.', 'إذا أعطتك جامعتك أو مستشفاك رمز مقعد فأدخله هنا.')}
      </p>
      {licence.plan === 'institution' && (
        <p className="rounded-2xl bg-green-50 p-3 text-sm font-semibold text-green-800">
          {L('You joined with', 'انضممت بالرمز')} {licence.code}{licence.orgName ? ` (${licence.orgName})` : ''}.
        </p>
      )}
      <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={L('Your name', 'اسمك')} />
      <input className="input font-mono uppercase" dir="ltr" value={code} onChange={(e) => setCode(e.target.value)} placeholder="ERA-XXXX-XXXX-X" />
      <button className="btn-primary w-full" disabled={!code.trim()} onClick={join}><KeyRound size={18} /> {L('Join', 'انضم')}</button>
      {message && <p className="rounded-2xl bg-brand-50 p-3 text-sm font-semibold text-brand-900">{message}</p>}
      {licence.plan === 'institution' && (
        <button className="btn-soft" onClick={() => { setLicence({}); setMessage(''); }}>{L('Leave the institution plan', 'غادر خطة المؤسسة')}</button>
      )}
      <p className="muted text-[13px]">
        {L('For now the app checks only that a code is well formed. Once the licence server is live it will also check that the seat is real and free.',
          'يتحقق التطبيق حاليًا من صحة شكل الرمز فقط. عند تشغيل خادم التراخيص سيتحقق أيضًا من أن المقعد حقيقي وشاغر.')}
      </p>
    </section>
  );
}

function Institution({ L }) {
  const [orgs, setOrgs] = useStore('institutions', []);
  const [form, setForm] = useState({ name: '', contact: '', seats: 25, expires: '' });
  const [openId, setOpenId] = useState(null);
  const [note, setNote] = useState('');

  const create = () => {
    if (!form.name.trim() || !form.expires) return;
    const id = uid();
    const seats = Math.max(1, Math.min(2000, Number(form.seats) || 1));
    const org = { id, name: form.name.trim(), contact: form.contact.trim(), seats, expires: form.expires, createdAt: new Date().toISOString(), codes: makeSeatCodes(id, seats), members: [] };
    setOrgs([org, ...orgs]); setOpenId(id); setForm({ name: '', contact: '', seats: 25, expires: '' });
  };
  const addSeats = (org, n) => {
    const codes = [...new Set([...org.codes, ...makeSeatCodes(org.id, n, String(org.codes.length))])].slice(0, org.codes.length + n);
    setOrgs(orgs.map((o) => (o.id === org.id ? { ...o, seats: codes.length, codes } : o)));
  };
  const saveCsv = async (org) => {
    try { setNote(await saveToDevice(new Blob([seatsCsv(org, org.members)], { type: 'text/csv' }), `${org.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-seats.csv`)); } catch (e) { setNote(e.message); }
  };

  return (
    <>
      <section className="card space-y-3">
        <h2 className="flex items-center gap-2 font-extrabold"><Building2 size={18} className="text-brand-700" /> {L('Set up an institution licence', 'إعداد ترخيص مؤسسة')}</h2>
        <p className="muted text-sm leading-relaxed">
          {L('For a university, faculty or hospital. You get one seat code per person, and see who has joined. The institution is invoiced directly.',
            'لجامعة أو كلية أو مستشفى. تحصل على رمز مقعد لكل شخص وترى من انضم. تُرسل الفاتورة للمؤسسة مباشرة.')}
        </p>
        <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={L('Institution name', 'اسم المؤسسة')} />
        <input className="input" value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} placeholder={L('Contact person', 'جهة الاتصال')} />
        <div className="grid grid-cols-2 gap-2">
          <label className="text-sm font-semibold">{L('Seats', 'المقاعد')}
            <input className="input mt-1" type="number" min="1" max="2000" value={form.seats} onChange={(e) => setForm({ ...form, seats: e.target.value })} />
          </label>
          <label className="text-sm font-semibold">{L('Ends on', 'ينتهي في')}
            <input className="input mt-1" type="date" value={form.expires} onChange={(e) => setForm({ ...form, expires: e.target.value })} />
          </label>
        </div>
        <button className="btn-primary w-full" disabled={!form.name.trim() || !form.expires} onClick={create}><Plus size={18} /> {L('Create the licence and seat codes', 'أنشئ الترخيص ورموز المقاعد')}</button>
      </section>
      {note && <p className="rounded-2xl bg-brand-50 p-3 text-sm font-semibold text-brand-900">{note}</p>}
      {orgs.map((org) => {
        const left = daysLeft(org.expires);
        const joined = new Map((org.members || []).map((m) => [m.code, m]));
        return (
          <section key={org.id} className="card space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-extrabold">{org.name}</h3>
                <p className="muted text-sm">
                  {L(`${joined.size} of ${org.codes.length} seats taken`, `${joined.size} من ${org.codes.length} مقاعد مشغولة`)} · {left >= 0 ? L(`${left} days left`, `باقٍ ${left} يومًا`) : L('Ended', 'انتهى')}
                </p>
              </div>
              <button className="btn-soft px-2" aria-label={L('Delete', 'حذف')} onClick={() => { if (window.confirm(L(`Delete ${org.name}?`, `حذف ${org.name}؟`))) setOrgs(orgs.filter((o) => o.id !== org.id)); }}><Trash2 size={16} /></button>
            </div>
            <div className="flex flex-wrap gap-2">
              <button className="btn-soft" onClick={() => setOpenId(openId === org.id ? null : org.id)}>{openId === org.id ? L('Hide codes', 'إخفاء الرموز') : L('Show codes', 'عرض الرموز')}</button>
              <button className="btn-soft" onClick={() => saveCsv(org)}><Download size={16} /> CSV</button>
              <button className="btn-soft" onClick={() => addSeats(org, 5)}><Plus size={16} /> {L('5 seats', '5 مقاعد')}</button>
              <CopyButton text={org.codes.join('\n')} label={L('Copy all codes', 'نسخ كل الرموز')} />
            </div>
            {openId === org.id && (
              <ol className="grid gap-1 font-mono text-[13px] sm:grid-cols-2" dir="ltr">
                {org.codes.map((code, i) => (
                  <li key={code} className="flex justify-between rounded-lg bg-slate-50 px-2 py-1">
                    <span>{i + 1}. {code}</span>
                    {joined.get(code) && <span className="font-sans text-green-800">{joined.get(code).name || L('joined', 'انضم')}</span>}
                  </li>
                ))}
              </ol>
            )}
          </section>
        );
      })}
      <p className="muted text-[13px]">
        {L('Members show here only when they join on this device until the licence server is live.',
          'لا يظهر الأعضاء هنا إلا إذا انضموا على هذا الجهاز إلى أن يعمل خادم التراخيص.')}
      </p>
    </>
  );
}
