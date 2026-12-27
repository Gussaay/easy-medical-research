import {useEffect,useMemo,useState} from 'react';
import {Link} from 'react-router-dom';
import {ChevronRight, Inbox, MessageCircle, Plus, Search} from 'lucide-react';
import {useStore} from '../lib/store.js';
import {filterThreads,isUnread,threadPreview,threadTime} from '../lib/serviceChat.js';
import {serviceById} from '../lib/services.js';
import RequestStatus from './RequestStatus.jsx';

const loadProductionChat=()=>import('../lib/cloud.js');
export function useServiceInbox(uid,team,retry=0,loadChat=loadProductionChat){
  const ownerKey=uid+':'+team;
  const [state,setState]=useState({ownerKey,list:null,receipts:{},error:''});
  useEffect(()=>{
    let live=true;const clean=[];setState({ownerKey,list:null,receipts:{},error:''});
    if(!uid)return undefined;
    const error=e=>{if(live)setState(v=>({...v,error:e.message}));};
    const add=async p=>{try{const off=await p;if(live)clean.push(off);else off();}catch(e){error(e);}};
    loadChat().then(m=>{
      if(!live)return;
      add(m.watchServiceInbox(team,list=>{if(live)setState(v=>({...v,list,error:''}));},error));
      add(m.watchServiceReceipts(receipts=>{if(live)setState(v=>({...v,receipts}));},error));
    }).catch(error);
    return()=>{live=false;clean.forEach(fn=>fn());};
  },[uid,team,retry,loadChat]);
  return state.ownerKey===ownerKey?state:{ownerKey,list:null,receipts:{},error:''};
}

function timeLabel(r){
  const n=threadTime(r);if(!n)return '';
  const d=new Date(n),now=new Date();
  return d.toDateString()===now.toDateString()?d.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):d.toLocaleDateString([],{month:'short',day:'numeric'});
}
export default function ServiceInbox({team=false,L,loadChat=loadProductionChat}){
  const [account]=useStore('account',null);
  const [scope,setScope]=useState('all'),[query,setQuery]=useState(''),[retry,setRetry]=useState(0);
  const {list,receipts,error}=useServiceInbox(account?.uid,team,retry,loadChat);
  const rows=useMemo(()=>(list||[]).map(r=>{const s=serviceById(r.service);return {...r,title:s?L(s.en,s.ar):r.service};}),[list,L]);
  const shown=filterThreads(rows,{scope,query,receipts,uid:account?.uid,team});
  const unread=rows.filter(r=>isUnread(r,receipts[r.id],account?.uid)).length;
  return <section className="space-y-3" aria-label={L('Research team conversations','محادثات فريق البحث')}>
    <div className="ux-section-heading !mb-0"><div><h2>{team?L('Team inbox','صندوق الفريق'):L('Your conversations','محادثاتك')}</h2><p>{unread?L(unread===1?'1 unread conversation':unread+' unread conversations',unread+' محادثات غير مقروءة'):L('Private in-app messages','رسائل خاصة داخل التطبيق')}</p></div>{!team&&<Link to="/services/consult" className="btn-soft !min-h-[40px] !px-3"><Plus size={17}/>{L('New','جديد')}</Link>}</div>
    <div className="ux-searchbox"><Search size={18} aria-hidden="true"/><input type="search" aria-label={L('Search conversations','ابحث في المحادثات')} placeholder={L('Search conversations','ابحث في المحادثات')} value={query} onChange={e=>setQuery(e.target.value)} dir="auto"/></div>
    <div className="ux-segments ux-inbox-filters" role="group" aria-label={L('Filter conversations','تصفية المحادثات')}>
      {[['all',L('All','الكل')],['unread',L('Unread','غير مقروء')],['open',L('Open','مفتوحة')],['closed',L('Closed','منتهية')]].map(([id,label])=><button key={id} type="button" aria-pressed={scope===id} onClick={()=>setScope(id)}>{label}{id==='unread'&&unread>0?' · '+unread:''}</button>)}
    </div>
    {error&&<div className="card space-y-2"><p role="alert" className="text-sm">{error}</p><button className="btn-soft" onClick={()=>setRetry(n=>n+1)}>{L('Retry','أعد المحاولة')}</button></div>}
    {!list&&!error?<p role="status" className="card muted text-sm">{(typeof navigator!=='undefined'&&navigator.onLine===false?L('You are offline. Reconnect to load messages.','أنت غير متصل. اتصل بالإنترنت لتحميل الرسائل.'):L('Connecting to your inbox…','جارٍ الاتصال بصندوق الرسائل…'))}</p>:shown.length?<ul className="ux-list">
      {shown.map(r=>{
        const s=serviceById(r.service),Icon=s?.icon||MessageCircle,u=isUnread(r,receipts[r.id],account?.uid);
        return <li key={r.id} data-request={r.id}><Link to={'/services/chat/'+encodeURIComponent(r.id)} className="ux-row ux-thread-row">
          <span className="ux-row-icon" aria-hidden="true"><Icon size={23}/></span>
          <div className="min-w-0 flex-1">
            <div className="flex items-start gap-2"><span className="ux-row-title flex-1 min-w-0 line-clamp-1">{team?(r.name||r.email||L('Researcher','باحث')):r.title}</span><span className="muted shrink-0 text-[11px]">{timeLabel(r)}</span>{u&&<span className="ux-unread-dot" aria-label={L('Unread','غير مقروء')}/>}</div>
            {team&&<p className="text-xs font-medium line-clamp-1">{r.title}</p>}
            <p className={'ux-row-sub line-clamp-2 '+(u?'font-semibold !text-ink':'')} dir="auto">{threadPreview(r)||L('Open conversation','افتح المحادثة')}</p>
            <div className="mt-1"><RequestStatus status={r.status} L={L} mine={!team}/></div>
          </div><ChevronRight size={18} className="ux-row-chevron flip-rtl"/>
        </Link></li>;
      })}
    </ul>:list&&<div className="card text-center p-6 space-y-2"><Inbox size={30} className="mx-auto text-[color:var(--brand-ink)]"/><h3 className="font-semibold">{rows.length?L('No matching conversations','لا توجد محادثات مطابقة'):L('No conversations yet','لا توجد محادثات بعد')}</h3><p className="muted text-sm">{team?L('New research requests will appear here.','ستظهر طلبات البحث الجديدة هنا.'):L('Start a private conversation or choose a service below.','ابدأ محادثة خاصة أو اختر خدمة أدناه.')}</p>{!team&&!rows.length&&<Link to="/services/consult" className="btn-primary"><MessageCircle size={17}/>{L('Message the team','راسل الفريق')}</Link>}</div>}
  </section>;
}
