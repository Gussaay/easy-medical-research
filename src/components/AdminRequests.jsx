import { useEffect, useState } from 'react';
import { Loader2, Mail, MessageCircle } from 'lucide-react';
import { ErrorNote } from './ui.jsx';
import RequestStatus from './RequestStatus.jsx';
import { STATUSES, readRequest, serviceById, sortRequests, whatsappNumber } from '../lib/services.js';

// Admin > Requests: what people asked the research services for (managers; the Firestore rules check
// again). Each one can be answered on WhatsApp or by email, moved along, and given a reply the person sees.

const day = (t) => (t ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const OPEN = ['new', 'talking', 'working'];

function Request({ r, L, arabic, onSave }) {
  const s = serviceById(r.service);
  const [reply, setReply] = useState(r.reply || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async (change) => {
    setBusy(true); setError('');
    try { await onSave(r.id, change); } catch (e) { setError(e.message); }
    setBusy(false);
  };
  const name = r.name || r.email;
  const phone = r.by === 'whatsapp' ? whatsappNumber(r.phone) : '';
  const title = s ? L(s.en, s.ar) : r.service;
  const hello = L(`Hello ${name}, about your request in Easy Medical Research: ${title}.`, `مرحبًا ${name}، بخصوص طلبك في مساعد البحث الطبي: ${title}.`);
  return (
    <article className="card space-y-3" data-request={r.id}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-[16px] font-semibold leading-6">{title}</h3>
          <p className="muted text-[13px] leading-5"><bdi>{name}</bdi>, {day(r.at)}</p>
        </div>
        <RequestStatus status={r.status} L={L} />
      </div>
      <dl className="space-y-2 text-[14px] leading-6">
        {readRequest(r, arabic).map(([q, a]) => <div key={q}><dt className="muted text-[13px] leading-5">{q}</dt><dd className="whitespace-pre-line break-words" dir="auto">{a}</dd></div>)}
      </dl>
      <div className="flex flex-wrap gap-2">
        {phone && (
          <a className="btn-primary min-h-[44px] px-4" target="_blank" rel="noreferrer" href={`https://wa.me/${phone}?text=${encodeURIComponent(hello)}`}>
            <MessageCircle size={17} aria-hidden="true" /> WhatsApp <bdi dir="ltr">+{phone}</bdi>
          </a>
        )}
        <a className={`${phone ? 'btn-soft' : 'btn-primary'} min-h-[44px] px-4`} href={`mailto:${encodeURIComponent(r.email)}?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(hello)}`}>
          <Mail size={17} aria-hidden="true" /> {L('Email', 'بريد إلكتروني')}
        </a>
      </div>
      <label className="block">
        <span className="label">{L('Where it stands', 'أين وصل')}</span>
        <select className="input" value={r.status} disabled={busy} onChange={(e) => save({ status: e.target.value })}>
          {STATUSES.map((x) => <option key={x.id} value={x.id}>{x.id === 'new' ? L('New', 'جديد') : L(x.en, x.ar)}</option>)}
        </select>
      </label>
      <label className="block">
        <span className="label">{L('Reply shown to the person in the app', 'الرد الذي يظهر لصاحب الطلب في التطبيق')}</span>
        <textarea className="input" rows={2} maxLength={2000} dir="auto" value={reply} onChange={(e) => setReply(e.target.value)} />
      </label>
      {reply.trim() !== (r.reply || '') && (
        <button type="button" className="btn-soft min-h-[44px] px-4" disabled={busy} onClick={() => save({ reply: reply.trim() })}>{busy ? L('Saving…', 'جارٍ الحفظ…') : L('Save the reply', 'احفظ الرد')}</button>
      )}
      <ErrorNote error={error} />
    </article>
  );
}

export function RequestsTab({ L, arabic }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [all, setAll] = useState(false);

  useEffect(() => {
    let on = true;
    import('../lib/cloud.js').then((m) => m.listServiceRequests()).then((l) => { if (on) setList(sortRequests(l, true)); }).catch((e) => { if (on) setError(e.message); });
    return () => { on = false; };
  }, []);

  // The order stays while one is being answered, so a card never jumps away from under the hand.
  const save = async (id, change) => {
    const patch = await (await import('../lib/cloud.js')).updateServiceRequest(id, change);
    setList((l) => l.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  if (error) return <ErrorNote error={error} />;
  if (!list) return <p className="card flex items-center gap-2 text-sm"><Loader2 size={16} className="animate-spin" /> {L('Loading requests…', 'جارٍ تحميل الطلبات…')}</p>;
  if (!list.length) return <p className="card text-[15px] leading-6">{L('No one has asked for a service yet. New requests show here.', 'لم يطلب أحد خدمة بعد. ستظهر الطلبات الجديدة هنا.')}</p>;
  const shown = all ? list : list.filter((r) => OPEN.includes(r.status));
  const closed = list.filter((r) => !OPEN.includes(r.status)).length;
  return (
    <section className="space-y-3">
      {!shown.length && <p className="card text-[15px]">{L('Every request has been dealt with.', 'أُنجز التعامل مع كل الطلبات.')}</p>}
      {shown.map((r) => <Request key={r.id} r={r} L={L} arabic={arabic} onSave={save} />)}
      {closed > 0 && (
        <button type="button" className="btn-ghost w-full" onClick={() => setAll(!all)}>
          {all ? L('Hide closed requests', 'أخفِ الطلبات المنتهية') : L(`Show closed requests (${closed})`, `أظهر الطلبات المنتهية (${closed})`)}
        </button>
      )}
    </section>
  );
}
