import { useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { Send } from 'lucide-react';
import { ErrorNote, Page } from '../components/ui.jsx';
import { useStore } from '../lib/store.js';
import { useArabic } from '../lib/lang.js';
import { buildRequest, missingIn, questionsFor, serviceById } from '../lib/services.js';

const EMPTY = { answers: {}, deadline: '', note: '' };

/** Choices as chips: one answer, or several. A second tap takes an answer back. */
function Chips({ options, value, multi, onChange, labelledby, invalid, describedby, L }) {
  const list = multi ? value || [] : [];
  const on = (id) => (multi ? list.includes(id) : value === id);
  const tap = (id) => onChange(multi ? (on(id) ? list.filter((x) => x !== id) : [...list, id]) : (on(id) ? '' : id));
  return (
    <div role="group" aria-labelledby={labelledby} aria-describedby={describedby} data-invalid={invalid || undefined} className="flex flex-wrap gap-2">
      {options.map(([id, en, ar]) => (
        <button key={id} type="button" aria-pressed={on(id)} onClick={() => tap(id)} className={`chip min-h-[44px] px-4 ${on(id) ? 'chip-on' : ''}`}>{L(en, ar)}</button>
      ))}
    </div>
  );
}

function Field({ id, label, optional, error, children, L }) {
  return (
    <div className="space-y-1.5" id={`q-${id}`}>
      <label id={`l-${id}`} htmlFor={`f-${id}`} className="block text-[15px] font-medium leading-6">
        {label}{optional && <span className="muted text-[13px] font-normal"> {L('(optional)', '(اختياري)')}</span>}
      </label>
      {children}
      {error && <p id={`e-${id}`} role="alert" className="text-[14px] leading-5 text-red-700">{L(...error)}</p>}
    </div>
  );
}

/** One service: a few questions, how to reach the person, and Send. What is typed is kept until it is sent. */
export default function ServiceRequest() {
  const { id } = useParams();
  const service = serviceById(id);
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const navigate = useNavigate();
  const [account] = useStore('account', null);
  const [drafts, setDrafts] = useStore('serviceDrafts', {});
  const [contact, setContact] = useStore('serviceContact', { by: 'app', phone: '' });
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!service) return <Navigate to="/services" replace />;

  const draft = { ...EMPTY, ...(drafts?.[id] || {}) };
  const by = id==='consult'?'app':['email','whatsapp','app'].includes(contact?.by)?contact.by:'app';
  const phone = contact?.phone || '';
  const form = { ...draft, by, phone };
  const change = (patch) => setDrafts((all) => ({ ...(all || {}), [id]: { ...EMPTY, ...(all?.[id] || {}), ...patch } }));
  const answer = (q, value) => setDrafts((all) => {
    const was = { ...EMPTY, ...(all?.[id] || {}) };
    return { ...(all || {}), [id]: { ...was, answers: { ...was.answers, [q]: value } } };
  });
  const missing = checked ? missingIn(service, form) : {};
  const today = new Date().toLocaleDateString('en-CA');

  const send = async (e) => {
    e.preventDefault();
    if (busy) return;
    setChecked(true); setError('');
    const first = Object.keys(missingIn(service, form))[0];
    if (first) {
      const box = document.getElementById(`q-${first}`);
      box?.scrollIntoView({ block: 'center' });
      box?.querySelector('input, textarea, button')?.focus({ preventScroll: true });
      return;
    }
    setBusy(true);
    try {
      const requestId=await (await import('../lib/cloud.js')).sendServiceRequest(buildRequest(service, form, account || {}));
      setDrafts((all) => { const rest = { ...(all || {}) }; delete rest[id]; return rest; });
      import('../lib/analytics.js').then((m) => m.track('service_request', { service: id })).catch(() => {});
      navigate('/services/chat/'+encodeURIComponent(requestId), { replace: true });
    } catch (x) { setError(x.message); setBusy(false); }
  };

  return (
    <Page title={L(service.en, service.ar)} back="/services">
      <p className="px-1 text-[15px] leading-6">{L(service.say, service.sayAr)}</p>
      <form onSubmit={send} noValidate className="space-y-4">
        <section className="card space-y-5">
          {questionsFor(service, draft.answers).map((q) => {
            const value = draft.answers[q.id];
            const bad = missing[q.id];
            const shared = { 'aria-invalid': bad ? true : undefined, 'aria-describedby': bad ? `e-${q.id}` : undefined };
            return (
              <Field key={q.id} id={q.id} label={L(q.en, q.ar)} optional={!q.need} error={bad} L={L}>
                {q.options
                  ? <Chips options={q.options} multi={q.kind === 'many'} value={value} onChange={(v) => answer(q.id, v)} labelledby={`l-${q.id}`} describedby={shared['aria-describedby']} invalid={Boolean(bad)} L={L} />
                  : q.kind === 'area'
                    ? <textarea id={`f-${q.id}`} className="input" rows={3} maxLength={1500} dir="auto" value={value || ''} placeholder={L(q.hint || '', q.hintAr || '')} onChange={(e) => answer(q.id, e.target.value)} {...shared} />
                    : <input id={`f-${q.id}`} className="input" maxLength={200} dir="auto" value={value || ''} placeholder={L(q.hint || '', q.hintAr || '')} onChange={(e) => answer(q.id, e.target.value)} {...shared} />}
              </Field>
            );
          })}
          {id!=='consult'&&<><Field id="deadline" label={L('When do you need it?', 'متى تحتاجه؟')} optional L={L}>
            <input id="f-deadline" type="date" min={today} className="input" value={draft.deadline} onChange={(e) => change({ deadline: e.target.value })} />
          </Field>
          <Field id="note" label={L('Anything else we should know?', 'هل من شيء آخر علينا معرفته؟')} optional L={L}>
            <textarea id="f-note" className="input" rows={3} maxLength={3000} dir="auto" value={draft.note} onChange={(e) => change({ note: e.target.value })} />
          </Field></>}
        </section>

        {id!=='consult'&&<section className="card space-y-5">
          <Field id="by" label={L('How should we contact you?', 'كيف نتواصل معك؟')} L={L}>
            <Chips options={[['app','In-app messages','رسائل التطبيق'],['whatsapp', 'WhatsApp', 'واتساب'], ['email', 'Email', 'البريد الإلكتروني']]} value={by} onChange={(v) => v && setContact({ by: v, phone })} labelledby="l-by" L={L} />
          </Field>
          {by === 'whatsapp' ? (
            <Field id="phone" label={L('Your WhatsApp number', 'رقم واتساب')} error={missing.phone} L={L}>
              <input id="f-phone" type="tel" inputMode="tel" autoComplete="tel" dir="ltr" maxLength={40} className="input" placeholder="+249 912 345 678" value={phone}
                aria-invalid={missing.phone ? true : undefined} aria-describedby={missing.phone ? 'e-phone' : undefined} onChange={(e) => setContact({ by, phone: e.target.value })} />
            </Field>
           ) : by==='email' ? (
            <p className="text-[14px] leading-6">{L('We will write to', 'سنكتب إلى')} <bdi className="break-all font-semibold">{account?.email}</bdi></p>
          ):<p className="muted text-sm">{L('Your private conversation will appear in Research services.','ستظهر محادثتك الخاصة في خدمات البحث.')}</p>}
        </section>}

        <p className="muted px-1 text-[14px] leading-6">
          {L('Only what you write here is sent. Do not include identifiable patient information. Your projects and files stay private. We agree the price and time before work starts.',
            'لا يُرسل إلا ما تكتبه هنا، وتبقى مشاريعك وملفاتك خاصة. نتفق معك على السعر والوقت قبل بدء أي عمل.')}
        </p>
        <ErrorNote error={error} />
        <button type="submit" disabled={busy} className="btn-primary min-h-[52px] w-full text-[16px]">
          <Send size={18} aria-hidden="true" className="flip-rtl" /> {busy ? L('Sending…','جارٍ الإرسال…') : id==='consult'?L('Start conversation','ابدأ المحادثة'):L('Send the request','أرسل الطلب')}
        </button>
      </form>
    </Page>
  );
}
