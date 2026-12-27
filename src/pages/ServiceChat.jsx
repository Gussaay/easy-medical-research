import {useEffect,useMemo,useRef,useState} from 'react';
import {Link,useParams} from 'react-router-dom';
import {ChevronLeft,ChevronUp,Info,Lock,Mail,MessageCircle,Send} from 'lucide-react';
import {useStore,uid as newId} from '../lib/store.js';
import {useArabic} from '../lib/lang.js';
import {canMessage,MAX_MESSAGE,mergeMessages,messageRole,millis,validMessage} from '../lib/serviceChat.js';
import {canCancel,readRequest,serviceById,STATUSES,whatsappNumber} from '../lib/services.js';
import RequestStatus from '../components/RequestStatus.jsx';
import SureButton from '../components/SureButton.jsx';

function time(v){
  const n=millis(v);return n?new Date(n).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'';
}
function Bubble({mine,own=mine,label,text,at,L}){
  return <div className={'ux-bubble-row '+(mine?'ux-bubble-mine':'ux-bubble-other')}>
    <div className="ux-bubble"><p className="ux-bubble-label">{label}</p><p className="whitespace-pre-wrap break-words" dir="auto">{text}</p><p className="ux-bubble-time">{time(at)}{own&&at?' · '+L('Sent','أُرسلت'):''}</p></div>
  </div>;
}
const loadProductionChat=()=>import('../lib/cloud.js');
export function ServiceThread({id,account,L,arabic,loadChat=loadProductionChat}){
  const [request,setRequest]=useState(undefined),[latest,setLatest]=useState(null),[history,setHistory]=useState([]),[olderCursor,setOlderCursor]=useState(null),[hasOlder,setHasOlder]=useState(true),[loadingOlder,setLoadingOlder]=useState(false);
  const [error,setError]=useState(''),[retry,setRetry]=useState(0),[draft,setDraft]=useState(''),[busy,setBusy]=useState(false),[saving,setSaving]=useState(false),[details,setDetails]=useState(false),[atBottom,setAtBottom]=useState(true);
  const scroll=useRef(null),intent=useRef(null),nearBottom=useRef(true),seen=useRef(''),loaded=useRef(false);
  const side=request?messageRole(request,account.uid):'requester';
  const team=side==='team'&&['admin','super_user'].includes(account.role);
  const back=team?'/admin?tab=requests':'/services?view=inbox';
  const messages=useMemo(()=>mergeMessages(history,latest?.messages),[history,latest]);
  useEffect(()=>{
    let live=true;const clean=[];
    const fail=e=>{if(live)setError(e.message);};
    setRequest(undefined);setLatest(null);setHistory([]);setOlderCursor(null);setHasOlder(true);setError('');seen.current='';loaded.current=false;
    const add=async p=>{try{const off=await p;if(live)clean.push(off);else off();}catch(e){fail(e);}};
    loadChat().then(m=>{
      if(!live)return;
      add(m.watchServiceRequest(id,r=>{if(live)setRequest(r);},fail));
      add(m.watchServiceMessages(id,p=>{if(live)setLatest(p);},fail));
    }).catch(fail);
    return()=>{live=false;clean.forEach(off=>off());};
  },[id,account.uid,retry,loadChat]);
  useEffect(()=>{
    if(!latest||!scroll.current)return;
    if(nearBottom.current||!loaded.current)scroll.current.scrollTop=scroll.current.scrollHeight;
    loaded.current=true;
  },[latest?.messages?.at(-1)?.id]);
  useEffect(()=>{
    const message=request?.lastMessage;
    if(!atBottom||!message?.id||message.role===side||seen.current===message.id||!messages.some(m=>m.id===message.id))return;
    if(typeof document!=='undefined'&&document.visibilityState==='hidden')return;
    seen.current=message.id;
    loadChat().then(m=>m.markServiceRead(id,message.id)).catch(()=>{if(seen.current===message.id)seen.current='';});
  },[id,request?.lastMessage?.id,messages,side,atBottom,loadChat]);

  const older=async()=>{
    if(loadingOlder||!hasOlder)return;
    const el=scroll.current,before=el?.scrollHeight||0,top=el?.scrollTop||0;
    nearBottom.current=false;setAtBottom(false);setLoadingOlder(true);setError('');
    try{
      const p=await (await loadChat()).olderServiceMessages(id,olderCursor||latest?.cursor);
      setHistory(list=>mergeMessages(p.messages,list));setOlderCursor(p.cursor);setHasOlder(p.hasOlder);
      requestAnimationFrame(()=>{if(el)el.scrollTop=top+(el.scrollHeight-before);});
    }catch(e){setError(e.message);}finally{setLoadingOlder(false);}
  };
  const send=async e=>{
    e?.preventDefault();
    if(!request||!canMessage(request)||busy||!validMessage(draft))return;
    const text=draft.trim();
    if(!intent.current||intent.current.text!==text)intent.current={id:newId(),text};
    const current=intent.current;
    setBusy(true);setError('');
    try{
      await (await loadChat()).sendServiceMessage(id,current.id,text);
      intent.current=null;setDraft('');nearBottom.current=true;setAtBottom(true);
      requestAnimationFrame(()=>{if(scroll.current)scroll.current.scrollTop=scroll.current.scrollHeight;});
    }catch(e){setError(e.message);}finally{setBusy(false);}
  };
  const update=async status=>{
    setSaving(true);setError('');
    try{await (await loadChat()).updateServiceRequest(id,{status});}catch(e){setError(e.message);}finally{setSaving(false);}
  };
  if(request===undefined)return <section className="card mx-auto mt-4 max-w-xl space-y-3"><Link to="/services" className="btn-soft"><ChevronLeft size={17}/>{L('Back','رجوع')}</Link><p role="status">{error||(typeof navigator!=='undefined'&&navigator.onLine===false?L('You are offline. Reconnect to open this conversation.','أنت غير متصل. اتصل بالإنترنت لفتح المحادثة.'):L('Opening private conversation…','جارٍ فتح المحادثة الخاصة…'))}</p>{error&&<button className="btn-primary" onClick={()=>setRetry(n=>n+1)}>{L('Retry','أعد المحاولة')}</button>}</section>;
  if(!request)return <section className="card mx-auto mt-4 max-w-xl space-y-3"><p>{L('This conversation is not available.','هذه المحادثة غير متاحة.')}</p><Link to="/services" className="btn-soft">{L('Back to services','العودة إلى الخدمات')}</Link></section>;
  const svc=serviceById(request.service),title=svc?L(svc.en,svc.ar):request.service;
  const other=team?request.name||L('Researcher','باحث'):L('Research team','فريق البحث');
  const phone=team&&request.by==='whatsapp'?whatsappNumber(request.phone):'';
  const requestText=request.answers?.topic||L('Research service request','طلب خدمة بحثية');
  return <div className="ux-chat-shell">
    <header className="ux-chat-header pt-safe">
      <Link to={back} className="ux-home-settings" aria-label={L('Back to inbox','العودة إلى صندوق الرسائل')}><ChevronLeft className="flip-rtl" size={23}/></Link>
      <span className="ux-row-icon !h-10 !w-10 rounded-full"><MessageCircle size={21}/></span>
      <div className="min-w-0 flex-1"><h1 className="text-[16px] font-bold truncate">{other}</h1><p className="muted text-[12px] truncate">{title}</p></div>
      <button type="button" className="ux-home-settings" aria-label={L('Request details','تفاصيل الطلب')} aria-expanded={details} onClick={()=>setDetails(v=>!v)}><Info size={21}/></button>
    </header>
    <div className="ux-chat-status"><RequestStatus status={request.status} L={L} mine={!team}/><span className="text-[11px] muted flex items-center gap-1"><Lock size={12}/>{L('Private conversation','محادثة خاصة')}</span></div>
    {details&&<section className="ux-chat-details space-y-3">
      <dl className="space-y-2 text-sm">{readRequest(request,arabic).map(([q,a])=><div key={q}><dt className="muted text-xs">{q}</dt><dd dir="auto" className="whitespace-pre-wrap break-words">{a}</dd></div>)}</dl>
      {team&&<><label className="block"><span className="label">{L('Request status','حالة الطلب')}</span><select className="input" disabled={saving} value={request.status} onChange={e=>update(e.target.value)}>{STATUSES.map(s=><option key={s.id} value={s.id}>{L(s.en,s.ar)}</option>)}</select></label>
        <div className="flex gap-2 flex-wrap">{phone&&<a className="btn-soft" href={'https://wa.me/'+phone} target="_blank" rel="noreferrer"><MessageCircle size={16}/>WhatsApp</a>}{request.by==='email'&&request.email&&<a href={'mailto:'+encodeURIComponent(request.email)} className="btn-soft"><Mail size={16}/>{L('Email','بريد إلكتروني')}</a>}</div></>}
      {!team&&canCancel(request)&&<SureButton className="btn-soft" onYes={()=>update('cancelled')} question={L('Cancel this request?','هل تلغي هذا الطلب؟')} yes={L('Cancel it','ألغِه')} no={L('Keep it','أبقه')}>{L('Cancel request','إلغاء الطلب')}</SureButton>}
    </section>}
    <div className="ux-chat-scroll" ref={scroll} onScroll={()=>{const el=scroll.current;if(el){const near=el.scrollHeight-el.scrollTop-el.clientHeight<100;nearBottom.current=near;setAtBottom(near);}}} role="log" aria-label={L('Conversation messages','رسائل المحادثة')} aria-live="polite">
      {latest?.hasOlder&&hasOlder&&<button type="button" className="btn-soft mx-auto !min-h-[40px]" disabled={loadingOlder} onClick={older}><ChevronUp size={15}/>{loadingOlder?L('Loading…','جارٍ التحميل…'):L('Load earlier messages','تحميل رسائل أقدم')}</button>}
      <div className="ux-chat-date">{L('Original request','الطلب الأصلي')} · {time(request.at)}</div>
      <Bubble mine={!team} label={team?other:L('You','أنت')} text={requestText} L={L}/>
      {request.reply&&<Bubble mine={team} label={L('Earlier team reply','رد سابق من الفريق')} text={request.reply} L={L}/>}
      {latest===null&&!error&&<p role="status" className="ux-chat-date">{L('Loading messages…','جارٍ تحميل الرسائل…')}</p>}
      {messages.map(m=><Bubble key={m.id} mine={m.role===side} own={m.senderUid===account.uid} label={m.senderUid===account.uid?L('You','أنت'):m.role==='team'?L('Research team','فريق البحث'):other} text={m.text} at={m.createdAt} L={L}/>)}
      {latest&&messages.length===0&&!request.reply&&<p className="ux-chat-date">{L('Send a message to continue the conversation.','أرسل رسالة لمتابعة المحادثة.')}</p>}
    </div>
    <footer className="ux-chat-compose">
      {error&&<p role="alert" className="text-xs text-red-700 mb-2">{error}</p>}
      {canMessage(request)?<>
        <form onSubmit={send} className="ux-composer">
          <textarea value={draft} maxLength={MAX_MESSAGE} rows={1} onChange={e=>{setDraft(e.target.value);intent.current=null;}} onKeyDown={e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();send(e);}}} disabled={busy} aria-label={L('Message research team','رسالة إلى فريق البحث')} placeholder={L('Write a message…','اكتب رسالة…')} dir="auto"/>
          <button type="submit" aria-label={L('Send message','أرسل الرسالة')} className="ux-send-message" disabled={busy||!validMessage(draft)}><Send size={20} className="flip-rtl"/></button>
        </form>
        <p className="text-[11px] muted mt-1">{L('Only participants can read messages. Do not include identifiable patient data.','لا يقرأ الرسائل إلا المشاركون. لا تُدرج بيانات مرضى تكشف الهوية.')}</p>
      </>:<div className="card text-sm text-center">{L('This conversation is closed. You can still read its history.','هذه المحادثة منتهية. يمكنك قراءة سجلها.')} {!team&&<Link to="/services/consult" className="font-semibold text-[color:var(--brand-ink)]">{L('Start a new conversation','ابدأ محادثة جديدة')}</Link>}</div>}
    </footer>
  </div>;
}
export default function ServiceChat(){
  const {id}=useParams(),arabic=useArabic(),L=(en,ar)=>arabic?ar:en;
  const [account]=useStore('account',null);
  if(!account?.uid)return <p className="card">{L('Sign in to open a private conversation.','سجّل الدخول لفتح محادثة خاصة.')}</p>;
  return <ServiceThread key={account.uid+':'+id} {...{id,account,L,arabic}}/>;
}
