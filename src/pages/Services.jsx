import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, ChevronDown } from 'lucide-react';
import { CalmNote, ErrorNote, Page } from '../components/ui.jsx';
import RequestStatus from '../components/RequestStatus.jsx';
import SureButton from '../components/SureButton.jsx';
import { ToolRow } from './Tools.jsx';
import { SERVICES, canCancel, readRequest, serviceById, sortRequests } from '../lib/services.js';
import { useArabic } from '../lib/lang.js';

/** One request the person sent: what it was, where it stands and the team's reply. */
function MyRequest({ r, L, arabic, onCancel, busy }) {
  const s = serviceById(r.service);
  return (
    <li className="space-y-2 px-4 py-3" data-request={r.id}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold leading-6">{s ? L(s.en, s.ar) : r.service}</p>
          <p className="muted line-clamp-2 text-[13px] leading-5" dir="auto">{r.answers?.topic}</p>
        </div>
        <RequestStatus status={r.status} L={L} mine />
      </div>
      {r.reply && (
        <div className="rounded-[12px] bg-brand-50 px-3 py-2">
          <p className="text-[13px] font-semibold leading-5">{L('Reply from the team', 'رد الفريق')}</p>
          <p className="whitespace-pre-line text-[14px] leading-6" dir="auto">{r.reply}</p>
        </div>
      )}
      <details className="group">
        <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-1 text-[14px] font-medium text-brand-800">
          {L(`What you sent on ${new Date(r.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`, `ما أرسلته في ${new Date(r.at).toLocaleDateString('ar')}`)}
          <ChevronDown size={16} className="transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <dl className="space-y-2 pb-1 text-[14px] leading-6">
          {readRequest(r, arabic).map(([q, a]) => <div key={q}><dt className="muted text-[13px] leading-5">{q}</dt><dd className="whitespace-pre-line" dir="auto">{a}</dd></div>)}
        </dl>
        {canCancel(r) && !busy && (
          <SureButton className="btn-soft min-h-[44px] px-4" onYes={() => onCancel(r)}
            question={L('Cancel this request?', 'هل تلغي هذا الطلب؟')} yes={L('Cancel it', 'ألغِه')} no={L('Keep it', 'أبقه')}>
            {L('Cancel this request', 'إلغاء الطلب')}
          </SureButton>
        )}
      </details>
    </li>
  );
}

/** The third gate of the main page: four services to ask for, and the requests already sent. */
export default function Services() {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const [params] = useSearchParams();
  const sent = params.has('sent');
  const [mine, setMine] = useState(null);
  const [late, setLate] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let on = true;
    import('../lib/cloud.js').then((m) => m.myServiceRequests()).then((l) => { if (on) setMine(sortRequests(l)); }).catch(() => { if (on) setLate(true); });
    return () => { on = false; };
  }, []);

  const cancel = async (r) => {
    setBusy(r.id); setError('');
    try {
      const patch = await (await import('../lib/cloud.js')).updateServiceRequest(r.id, { status: 'cancelled' });
      setMine((l) => l.map((x) => (x.id === r.id ? { ...x, ...patch } : x)));
    } catch (e) { setError(e.message); }
    setBusy('');
  };

  const requests = mine?.length > 0 && (
    <section className="space-y-2" aria-labelledby="my-requests">
      <h2 id="my-requests" className="font-display px-1 text-[18px] font-semibold leading-6">{L('Your requests', 'طلباتك')}</h2>
      <ul className="divide-y divide-line overflow-hidden rounded-[18px] border border-line bg-card">
        {mine.map((r) => <MyRequest key={r.id} r={r} L={L} arabic={arabic} onCancel={cancel} busy={busy === r.id} />)}
      </ul>
    </section>
  );

  return (
    <Page title={L('Research services', 'خدمات البحث')} back="/">
      {sent && (
        <p role="status" className="er-banner er-banner-success">
          <CheckCircle2 aria-hidden="true" />
          <span>{L('Your request was sent. We will contact you, and the reply will also show here.', 'أُرسل طلبك. سنتواصل معك، وسيظهر الرد هنا أيضًا.')}</span>
        </p>
      )}
      <ErrorNote error={error} />
      {sent && requests}
      <section className="space-y-2" aria-labelledby="ask-for">
        <h2 id="ask-for" className="font-display px-1 text-[18px] font-semibold leading-6">{L('What do you need?', 'ماذا تحتاج؟')}</h2>
        <ul className="divide-y divide-line overflow-hidden rounded-[18px] border border-line bg-card">
          {SERVICES.map((s) => (
            <li key={s.id}><ToolRow tool={{ to: `/services/${s.id}`, icon: s.icon, title: s.en, ar: s.ar }} tone="writing" sub={L(s.say, s.sayAr)} L={L} /></li>
          ))}
        </ul>
      </section>
      {!sent && requests}
      {late && <CalmNote>{L('Requests you sent before could not be loaded. Check that you are online, then open this page again.', 'تعذر تحميل طلباتك السابقة. تأكد من اتصالك بالإنترنت ثم افتح الصفحة من جديد.')}</CalmNote>}
    </Page>
  );
}
