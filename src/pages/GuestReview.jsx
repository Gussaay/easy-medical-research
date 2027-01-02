import { useEffect, useRef, useState } from 'react';
import { reviewRequest, tokenFromFragment, feedbackId } from '../lib/reviewLinkClient.js';
import ReviewDiff from '../components/review/ReviewDiff.jsx';

const PAGE = 40;
export default function GuestReview() {
  const token = tokenFromFragment(window.location.hash);
  const [lang,setLang] = useState('en');
  const L = (en,ar) => lang === 'ar' ? ar : en;
  const [data,setData] = useState(null);
  const [error,setError] = useState('');
  const [loading,setLoading] = useState(Boolean(token));
  const [name,setName] = useState('');
  const [page,setPage] = useState(0);
  const [picked,setPicked] = useState('');
  const [kind,setKind] = useState('comment');
  const [replacement,setReplacement] = useState('');
  const [comment,setComment] = useState('');
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const [sent,setSent] = useState({});
  const pending = useRef(null);
  const inFlight = useRef(false);
  useEffect(() => {
    // No tokens, document content or reviewer name are persisted on this device.
    document.title = 'Document review | Easy Medical Research';
    let alive = true;
    if (!token) { setError('This review link is unavailable. Ask the author for a new link.'); return; }
    reviewRequest('read',{token}).then(value => { if (alive) setData(value); }).catch(e => { if (alive) setError(e.message); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  },[token]);

  const paragraphs = data?.snapshot?.paragraphs || [];
  const selected = paragraphs.find(p=>p.id===picked);
  const start = page*PAGE;
  function choose(p,k) {
    setPicked(p.id);setKind(k);setReplacement(p.text);setComment('');setMessage('');setError('');pending.current=null;
  }
  async function submit() {
    if (!selected || inFlight.current || !name.trim()) return;
    inFlight.current=true;setBusy(true);setError('');setMessage('');
    const feedback = { paragraphId:selected.id,kind,name:name.trim(),comment:comment.trim(), ...(kind==='edit'?{replacement}:{}) };
    const sig = JSON.stringify(feedback);
    if (pending.current?.sig !== sig) pending.current={sig,id:feedbackId()};
    try {
      await reviewRequest('submit',{token,version:data.version,feedback:{...feedback,id:pending.current.id}});
      setSent(prev=>({...prev,[selected.id]:(prev[selected.id]||0)+1}));setPicked('');pending.current=null;
      setMessage(L('Your suggestion was sent. The author will decide whether to apply it.','أُرسل اقتراحك. سيقرر المؤلف ما إذا كان سيطبقه.'));
    } catch(e) { setError(e.message); }
    finally { inFlight.current=false;setBusy(false); }
  }
  return <main className="mx-auto max-w-3xl p-4 pb-20 space-y-4" dir={lang==='ar'?'rtl':'ltr'} data-guest-review>
    <header className="flex items-start justify-between gap-3 border-b pb-3">
      <div><p className="text-xs font-bold uppercase tracking-wide text-brand-700">Easy Medical Research</p>
        <h1 className="text-xl font-bold">{L('Review a shared document','مراجعة مستند مشترك')}</h1>
      </div>
      <button type="button" className="btn-soft" onClick={()=>setLang(lang==='ar'?'en':'ar')}>{lang==='ar'?'English':'العربية'}</button>
    </header>
    {loading && <p role="status">{L('Opening the shared snapshot…','جارٍ فتح النسخة المشتركة…')}</p>}
    {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-800" role="alert">{error}</p>}
    {!loading && !data && <p className="muted text-sm">{L('The link may be expired or revoked. No account or password is needed for an active review link.','قد تكون صلاحية الرابط منتهية أو أُلغي. لا تحتاج إلى حساب أو كلمة مرور للرابط النشط.')}</p>}
    {data && <>
      <section className="card space-y-2">
        <h2 className="text-lg font-bold break-words" dir="auto">{data.snapshot.title}</h2>
        <p className="muted text-sm">{L('This is a fixed snapshot. Your edits and comments are suggestions, not direct changes to the author’s document.','هذه نسخة ثابتة. تعديلاتك وتعليقاتك اقتراحات وليست تغييرات مباشرة على مستند المؤلف.')}</p>
        <p className="muted text-xs">{L('Link expires','ينتهي الرابط')} {new Date(data.expiresAt).toLocaleDateString(lang)}</p>
        <label className="block text-sm font-semibold">{L('Your name (self-declared)','اسمك (تكتبه بنفسك)')}
          <input className="input mt-1" dir="auto" maxLength={100} value={name} onChange={e=>setName(e.target.value)} disabled={busy} autoComplete="off" />
        </label>
      </section>
      {message && <p role="status" className="rounded-xl bg-brand-50 p-3 text-sm text-brand-900">{message}</p>}
      <div className="flex flex-wrap gap-2 items-center justify-between">
        <button type="button" className="btn-soft" disabled={!page||busy||!!picked} onClick={()=>setPage(p=>p-1)}>{L('Previous','السابق')}</button>
        <span className="text-sm" aria-live="polite">{start+1}–{Math.min(start+PAGE,paragraphs.length)} / {paragraphs.length}</span>
        <button type="button" className="btn-soft" disabled={start+PAGE>=paragraphs.length||busy||!!picked} onClick={()=>setPage(p=>p+1)}>{L('Next','التالي')}</button>
      </div>
      <article className="card space-y-3">
        {paragraphs.slice(start,start+PAGE).map((p,i)=><section key={p.id} className="border-b pb-4 last:border-0" data-review-paragraph={p.id}>
          <p className="text-sm leading-relaxed whitespace-pre-wrap break-words" dir="auto"><span className="muted text-xs pe-2">{start+i+1}.</span>{p.text}</p>
          {picked===p.id ? <div className="space-y-3 mt-3">
            {kind==='edit' && <>
              <label className="block text-sm font-semibold">{L('Suggest replacement text','اقترح نصًا بديلًا')}
                <textarea className="input mt-1 min-h-28" dir="auto" maxLength={12000} value={replacement} onChange={e=>setReplacement(e.target.value)} disabled={busy} />
              </label>
              <ReviewDiff before={p.text} after={replacement}/>
            </>}
            <label className="block text-sm font-semibold">{kind==='edit'?L('Reason or comment (optional)','السبب أو التعليق (اختياري)'):L('Comment','تعليق')}
              <textarea className="input mt-1 min-h-20" dir="auto" maxLength={3000} value={comment} onChange={e=>setComment(e.target.value)} disabled={busy}/>
            </label>
            {!name.trim() && <p className="text-sm text-amber-700">{L('Enter your name at the top before sending.','أدخل اسمك في الأعلى قبل الإرسال.')}</p>}
            <div className="flex gap-2 flex-wrap">
              <button type="button" className="btn-primary" disabled={busy||!name.trim()||(kind==='edit'?replacement===p.text:!comment.trim())} onClick={submit}>
                {busy?L('Sending…','جارٍ الإرسال…'):L('Send suggestion','إرسال الاقتراح')}
              </button>
              <button type="button" className="btn-soft" disabled={busy} onClick={()=>{setPicked('');pending.current=null;setError('');}}>{L('Cancel','إلغاء')}</button>
            </div>
          </div>:<div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="btn-soft text-sm" disabled={busy||!!picked} onClick={()=>choose(p,'edit')}>{L('Suggest edit','اقترح تعديلًا')}</button>
            <button type="button" className="btn-soft text-sm" disabled={busy||!!picked} onClick={()=>choose(p,'comment')}>{L('Comment','تعليق')}</button>
            {sent[p.id] && <span className="text-xs text-brand-700 self-center">{sent[p.id]} {L('sent','أُرسل')}</span>}
          </div>}
        </section>)}
      </article>
      <p className="muted text-xs">{L('Only the paragraphs shown here were shared. You cannot view any other project material or use the author’s account.','لم تُشارك سوى الفقرات الظاهرة هنا. لا يمكنك عرض مواد أخرى للمشروع أو استخدام حساب المؤلف.')}</p>
    </>}
    <p className="text-xs muted"><a href="/privacy.html" target="_blank" rel="noopener noreferrer" className="underline">{L('Privacy policy','سياسة الخصوصية')}</a></p>
  </main>;
}
