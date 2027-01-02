import { useEffect, useRef, useState } from 'react';
import { Link2, MessageSquareText } from 'lucide-react';
import { Sheet } from '../ui.jsx';
import { getStore, useStore, writeSafe } from '../../lib/store.js';
import { ensureDoc, getDoc, saveDoc } from '../../lib/manudoc.js';
import { intakeScope, checkIntakeScope } from '../../lib/manuscriptIntake.js';
import { feedbackId, reviewRequest, reviewUrl } from '../../lib/reviewLinkClient.js';
import { reviewSnapshot, validatePreview, planReviewApply } from '../../lib/reviewLinkApply.js';
import ReviewDiff from './ReviewDiff.jsx';

const identity = () => getStore('account',null)?.uid || '';
const localOrigin = () => import.meta.env?.VITE_FIREBASE_EMULATOR ? window.location.origin : undefined;
const liveProject = id => (getStore('projects',[]) || []).some(p=>p.id===id);

/**
 * A single editor share entry. Supply the canonical document getter and a safe
 * owner-only writer to reuse this for proposal sections or other documents.
 * getCurrent must return {paras:[{id,o,t?}]} with stable ids.
 * applyFeedback must return after local save; it must revalidate latest text.
 */
export default function ReviewLinks({ projectId, documentKey='manuscript', title, getCurrent, applyFeedback, L = en=>en }) {
  const [account] = useStore('account',null);
  const [open,setOpen] = useState(false);
  const [links,setLinks] = useState([]);
  const [preview,setPreview] = useState(null);
  const [selected,setSelected] = useState(new Set());
  const [label,setLabel] = useState('');
  const [days,setDays] = useState(14);
  const [confirmed,setConfirmed] = useState(false);
  const [url,setUrl] = useState('');
  const [copyNote,setCopyNote] = useState('');
  const [active,setActive] = useState(null);
  const [review,setReview] = useState([]);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [status,setStatus] = useState('');
  const guard = useRef('');
  const inFlight = useRef(false);
  const currentScope = useRef('');
  const scope = `${account?.uid || ''}|${projectId}|${documentKey}`;
  currentScope.current=scope;
  useEffect(()=>{
    setOpen(false);setLinks([]);setPreview(null);setUrl('');setActive(null);setReview([]);setError('');setStatus('');setBusy(false);
  },[scope]);
  const check = () => {
    if (guard.current!==scope || currentScope.current!==scope || !account?.uid || identity()!==account.uid || !liveProject(projectId)) throw Error('The project or account changed. Nothing was applied.');
  };
  async function run(fn) {
    if(inFlight.current)return;
    inFlight.current=true;setBusy(true);setError('');setStatus('');
    try { check();await fn();check(); }
    catch(e) { if(currentScope.current===scope)setError(e.message); }
    finally { inFlight.current=false;if(currentScope.current===scope)setBusy(false); }
  }
  const ownerRequest = (action, params) => { check(); return reviewRequest(action,{...params,expectedUid:account.uid}); };
  async function list() {
    const r=await ownerRequest('list',{projectId,documentKey});
    check();setLinks(r.links||[]);
  }
  function show() {
    if(!account?.uid || !liveProject(projectId))return;
    guard.current=scope;setOpen(true);setError('');setStatus('');setUrl('');setActive(null);setReview([]);setPreview(null);
    run(list);
  }
  function startPreview() {
    try {
      check(); const doc=getCurrent(); const next=reviewSnapshot(doc,title);
      if (!next.paragraphs.length) throw Error('There is no document text to share.');
      setPreview(next);setSelected(new Set(next.paragraphs.map(p=>p.id)));setConfirmed(false);setLabel('');setDays(14);setUrl('');setActive(null);setError('');
    } catch(e) {setError(e.message);}
  }
  const exact = preview && {title:preview.title, paragraphs:preview.paragraphs.filter(p=>selected.has(p.id))};
  const validation = exact ? validatePreview(exact) : '';
  function create() {
    return run(async()=>{
      if (!confirmed || validation || !label.trim() || !exact) return;
      const r=await ownerRequest('create',{projectId,documentKey,reviewerLabel:label.trim(),expiryDays:days,snapshot:exact,confirmed:true});
      check();setUrl(reviewUrl(r.token,localOrigin()));setPreview(null);setConfirmed(false);
      setLinks(xs=>[r.link,...xs.filter(x=>x.id!==r.link.id)]);
      setStatus(L('The private review link is ready. Copy it now; the secret will not be shown again.','رابط المراجعة الخاص جاهز. انسخه الآن؛ لن يظهر الرمز مرة أخرى.'));
    });
  }
  async function copy() {
    try{await navigator.clipboard.writeText(url);setCopyNote(L('Copied.','تم النسخ.'));}
    catch{setCopyNote(L('Select and copy the link below.','حدد الرابط أدناه وانسخه.'));}
  }
  const readFeedback = link => run(async()=>{
    const data=await ownerRequest('feedback',{shareId:link.id});
    check();setActive(data.link);setReview(data.feedback||[]);setPreview(null);setLinks(xs=>xs.map(x=>x.id===data.link.id?data.link:x));
  });
  const revoke = link => run(async()=>{
    const r=await ownerRequest('revoke',{shareId:link.id});check();
    setLinks(xs=>xs.map(x=>x.id===link.id?r.link:x));
    if(active?.id===link.id)setActive(r.link);
    // A previously displayed bearer for another link must not be confused with
    // a revoked link; clear this one-time display on every revoke.
    setUrl('');setStatus(L('Revoked. Further access and submissions are blocked; previously copied text cannot be recalled.','أُلغي الرابط. لن يعمل مجددًا، لكن لا يمكن استرجاع النص المنسوخ سابقًا.'));
  });
  const decide = (feedback, disposition) => run(async()=>{
    if(!active || feedback.status!=='new')return;
    check();
    if (['accepted','imported'].includes(disposition)) {
      // Reserve this paragraph decision on the server before mutating the
      // local canonical document; another reviewer/device cannot reserve it.
      const claimId=feedbackId();
      const args={shareId:active.id,feedbackId:feedback.id,claimId};
      const claim=await ownerRequest('claim',args);
      try {
        check();await applyFeedback(claim.feedback,disposition);check();
      } catch(e) {
        if(identity()===account.uid)try { await ownerRequest('release',args); } catch { /* lease expires */ }
        throw e;
      }
      try {
        const r=await ownerRequest('decide',{...args,status:disposition});
        check();setReview(xs=>xs.map(f=>f.id===feedback.id?r.feedback:f));
      } catch(e) {
        throw Error('The document change was saved locally, but the review status could not be recorded. Refresh before retrying. '+e.message);
      }
    }else{
      const r=await ownerRequest('decide',{shareId:active.id,feedbackId:feedback.id,status:disposition});
      check();setReview(xs=>xs.map(f=>f.id===feedback.id?r.feedback:f));
    }
  });
  function close(){if(!busy){setOpen(false);setUrl('');setPreview(null);setReview([]);setActive(null);setCopyNote('');}}
  return <>
    <button type="button" className="inline-flex min-h-10 items-center gap-1.5 rounded-full px-2.5 text-sm font-semibold text-brand-800 hover:bg-surface-wash" onClick={show} aria-label={L('Share for review','مشاركة للمراجعة')} title={L('Share for review','مشاركة للمراجعة')} data-share-for-review>
      <Link2 size={18} aria-hidden="true"/><span className="max-[430px]:sr-only">{L('Review','مراجعة')}</span>
    </button>
    {open && <Sheet open={open} onClose={close} title={L('Share for review','مشاركة للمراجعة')} size="wide">
      <div className="space-y-4">
        <p className="muted text-sm">{L('Send one review link per reviewer. They can suggest edits in a browser without the app or a password. Their name is self-declared, not verified.','أرسل رابطًا لكل مراجع. يمكنه اقتراح تعديلات عبر المتصفح دون تطبيق أو كلمة مرور. الاسم غير موثق.')}</p>
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {status && <p role="status" className="rounded-xl bg-brand-50 p-3 text-sm text-brand-900">{status}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary" onClick={startPreview} disabled={busy}>{L('New reviewer link','رابط جديد للمراجع')}</button>
          <button type="button" className="btn-soft" onClick={()=>run(list)} disabled={busy}>{L('Refresh links','تحديث الروابط')}</button>
        </div>
        {preview && <section className="card space-y-3" data-review-preview>
          <h3 className="font-bold">{L('Preview exactly what will be shared','معاينة ما سيُشارك بالضبط')}</h3>
          <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{L('Anyone who has the link can read the selected paragraphs until it expires or is revoked. Remove patient identifiers, confidential material and any text you are not entitled to share. Original files, hidden revisions, datasets and unrelated project material are not included.','يمكن لأي شخص يملك الرابط قراءة الفقرات المحددة حتى انتهاء الصلاحية أو إلغائه. احذف بيانات تعريف المرضى والمواد السرية وأي نص لا يحق لك مشاركته. لا تُشارك الملفات الأصلية أو التعديلات المخفية أو البيانات أو المواد الأخرى.')}</p>
          <label className="block text-sm font-semibold">{L('Shared title','عنوان المشاركة')}
            <input className="input mt-1" value={preview.title} maxLength={240} onChange={e=>{setPreview(p=>({...p,title:e.target.value}));setConfirmed(false);}} disabled={busy}/>
          </label>
          <label className="block text-sm font-semibold">{L('Reviewer label (only you see this)','اسم المراجع (تراه أنت فقط)')}
            <input className="input mt-1" value={label} maxLength={100} onChange={e=>setLabel(e.target.value)} disabled={busy}/>
          </label>
          <label className="block text-sm font-semibold">{L('Link expiry','صلاحية الرابط')}
            <select className="input mt-1" value={days} onChange={e=>setDays(Number(e.target.value))} disabled={busy}>{[1,3,7,14,30].map(n=><option key={n} value={n}>{n} {L('days','أيام')}</option>)}</select>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold">{selected.size}/{preview.paragraphs.length} {L('paragraphs selected','فقرة محددة')}</span>
            <button type="button" className="btn-soft" disabled={busy} onClick={()=>{setSelected(new Set(preview.paragraphs.map(p=>p.id)));setConfirmed(false);}}>{L('Select all','تحديد الكل')}</button>
            <button type="button" className="btn-soft" disabled={busy} onClick={()=>{setSelected(new Set());setConfirmed(false);}}>{L('Clear selection','إلغاء التحديد')}</button>
          </div>
          <div className="max-h-[45vh] overflow-auto space-y-2 rounded-xl border p-3">
            {preview.paragraphs.map((p,i)=><label key={p.id} className="flex items-start gap-3 p-2 rounded-md text-sm">
              <input type="checkbox" className="mt-1" checked={selected.has(p.id)} disabled={busy} aria-label={L(`Include paragraph ${i+1}`,`تضمين الفقرة ${i+1}`)} onChange={e=>{const next=new Set(selected);if(e.target.checked)next.add(p.id);else next.delete(p.id);setSelected(next);setConfirmed(false);}}/>
              <span className="min-w-0 whitespace-pre-wrap break-words" dir="auto">{p.text}</span>
            </label>)}
          </div>
          {validation && <p className="text-sm text-red-700">{validation}</p>}
          <label className="flex items-start gap-2 text-sm font-medium"><input type="checkbox" className="mt-1" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={busy}/>
            {L('I have reviewed this exact selection and confirm it is safe and authorised to share.','راجعت هذا النص المحدد وأؤكد أنه آمن ومصرح بمشاركته.')}
          </label>
          <div className="flex gap-2">
            <button type="button" className="btn-primary" disabled={busy||!confirmed||!!validation||!label.trim()} onClick={create}>{busy?L('Creating…','جارٍ الإنشاء…'):L('Create link','إنشاء الرابط')}</button>
            <button type="button" className="btn-soft" disabled={busy} onClick={()=>setPreview(null)}>{L('Cancel','إلغاء')}</button>
          </div>
        </section>}
        {url && <section className="card space-y-2">
          <label className="text-sm font-bold">{L('Secret reviewer link','رابط المراجع السري')}
            <input aria-label={L('Secret reviewer link','رابط المراجع السري')} className="input mt-1" readOnly dir="ltr" value={url} onFocus={e=>e.target.select()}/>
          </label>
          <button type="button" className="btn-soft" onClick={copy}>{L('Copy link','نسخ الرابط')}</button>
          {copyNote && <p role="status" className="text-sm">{copyNote}</p>}
        </section>}
        <section className="card space-y-3">
          <h3 className="font-bold">{L('Review links','روابط المراجعة')}</h3>
          {!links.length && !busy && <p className="muted text-sm">{L('No reviewer links yet.','لا توجد روابط مراجعة بعد.')}</p>}
          {links.map(link=><div key={link.id} className="border-b pb-3 last:border-0 space-y-2">
            <p className="font-semibold break-words" dir="auto">{link.reviewerLabel} · {link.title}</p>
            <p className="text-xs muted">{link.revokedAt?L('Revoked','ملغى'):link.expiresAt<=Date.now()?L('Expired','منتهي'):L('Expires','ينتهي')+' '+new Date(link.expiresAt).toLocaleDateString()} · {link.feedbackCount} {L('suggestions','اقتراحات')}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-soft" onClick={()=>readFeedback(link)} disabled={busy}><MessageSquareText size={16}/>{L('Read feedback','قراءة الملاحظات')}</button>
              {!link.revokedAt && link.expiresAt>Date.now() && <button type="button" className="btn-soft" onClick={()=>revoke(link)} disabled={busy}>{L('Revoke link','إلغاء الرابط')}</button>}
            </div>
          </div>)}
        </section>
        {active && <section className="card space-y-3" data-review-feedback>
          <h3 className="font-bold">{L('Feedback for','ملاحظات')} {active.reviewerLabel}</h3>
          <p className="muted text-sm">{L('Review each item. If the paragraph has changed since sharing, the original suggestion stays visible and will not overwrite it.','راجع كل عنصر. إذا تغيرت الفقرة بعد المشاركة، يبقى الاقتراح ظاهرًا ولا يستبدل النص الجديد.')}</p>
          {!review.length && <p className="muted text-sm">{L('No suggestions yet.','لا توجد اقتراحات بعد.')}</p>}
          {review.map(f=><article key={f.id} className="border-b space-y-2 pb-4 last:border-0">
            <p className="text-sm font-bold break-words" dir="auto">{f.name} <span className="muted font-normal">{L('(self-declared)','(غير موثق)')}</span></p>
            {f.kind==='edit'?<ReviewDiff before={f.base} after={f.replacement}/>:<blockquote className="rounded-lg border p-2 whitespace-pre-wrap break-words text-sm" dir="auto">{f.base}</blockquote>}
            {f.comment && <p className="whitespace-pre-wrap break-words text-sm" dir="auto">{f.comment}</p>}
            {f.status==='new' ? <div className="flex flex-wrap gap-2">
              {f.kind==='edit'?<>
                <button type="button" className="btn-primary" disabled={busy} onClick={()=>decide(f,'accepted')}>{L('Accept change','قبول التعديل')}</button>
                <button type="button" className="btn-soft" disabled={busy} onClick={()=>decide(f,'imported')}>{L('Keep as tracked edit','إبقاء التعديل متتبعًا')}</button>
              </>:<button type="button" className="btn-primary" disabled={busy} onClick={()=>decide(f,'resolved')}>{L('Resolve comment','إغلاق التعليق')}</button>}
              <button type="button" className="btn-soft" disabled={busy} onClick={()=>decide(f,'rejected')}>{L('Reject','رفض')}</button>
            </div>:<p className="text-xs font-semibold text-brand-700">{({accepted:L('Accepted','مقبول'),imported:L('Imported as tracked edit','أُدرج كتعديل متتبع'),resolved:L('Resolved','مغلق'),rejected:L('Rejected','مرفوض')})[f.status]}</p>}
          </article>)}
        </section>}
      </div>
    </Sheet>}
  </>;
}

export function ManuscriptReviewLinks({ project, L, getCurrent }) {
  const current = () => {
    // Commit any typing, but stable paragraph ids must come from the canonical
    // saved manuscript (a generated temporary doc does not survive a reload).
    getCurrent?.();
    return ensureDoc(project.id,project.manuscript?.name);
  };
  const apply = async (feedback, status) => {
    const scope = intakeScope(project.id);
    const doc=current() || getDoc(project.id,project.manuscript?.name);
    const next = planReviewApply(doc,feedback,status);
    checkIntakeScope(scope);
    if(next.changed)saveDoc(project.id,next.doc,{label:'Shared reviewer suggestion',by:next.by});
    await writeSafe();
    checkIntakeScope(scope);
    if(getStore('saveTrouble',null))throw Error('The device could not confirm saving the change. Review the current document before trying again.');
  };
  return <ReviewLinks projectId={project.id} documentKey="manuscript" title={project.manuscript?.name||project.name||'Manuscript'} getCurrent={current} applyFeedback={apply} L={L}/>;
}
