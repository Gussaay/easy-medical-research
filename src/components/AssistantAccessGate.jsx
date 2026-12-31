import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Sparkles, Clock3, LockKeyhole, Loader2, ArrowLeft } from 'lucide-react';
import { assistantAccess, serviceForPath } from '../lib/serviceAccess.js';
import { useStore } from '../lib/store.js';
import { refreshAssistantProfile } from '../lib/cloud.js';
export function AssistantAccessPanel({profile,refresh,error,busy=false}) {
  const [settings]=useStore('settings',{}),L=(en,ar)=>settings.lang==='ar'?ar:en;
  const state=profile?assistantAccess(profile):{state:'checking'};
  const start=()=>refresh(true);
  return <main className="mx-auto max-w-lg px-4 pt-safe pb-10 min-h-screen space-y-4">
    <Link to="/" className="btn-soft mt-5"><ArrowLeft size={17}/>{L('Home','الرئيسية')}</Link>
    <section className="card mt-4 space-y-4 text-center p-6" data-assistant-access={state.state}>
      <div className="mx-auto grid size-16 place-items-center rounded-2xl bg-brand-50 text-brand-800"><Sparkles size={32}/></div>
      <h1 className="font-display text-2xl font-bold">{L('AI Research Assistant','مساعد البحث الذكي')}</h1>
      {state.state==='checking'&&!error?<p className="muted flex items-center justify-center gap-2"><Loader2 size={18} className="animate-spin"/>{L('Checking your account…','جارٍ التحقق من حسابك…')}</p>:null}
      {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
      {state.state==='eligible'&&<>
        <p className="muted text-sm leading-6">{L('Try the complete research workspace for 72 hours. Your one-time free trial starts when you activate it, not when you register.','جرّب مساحة البحث لمدة ٧٢ ساعة. تبدأ التجربة المجانية لمرة واحدة عند التفعيل وليس التسجيل.')}</p>
        <button type="button" data-start-trial className="btn-primary w-full justify-center" disabled={busy} onClick={start}><Clock3 size={18}/>{L('Start 3-day free trial','ابدأ التجربة المجانية لمدة ٣ أيام')}</button>
      </>}
      {state.state==='expired'&&<p className="text-sm leading-6">{L('Your 3-day trial has ended. Your research and saved projects remain in your account. Subscribe to continue using the assistant.','انتهت تجربتك المجانية. أبحاثك ومشاريعك محفوظة؛ اشترك لمواصلة استخدام المساعد.')}</p>}
      {state.state==='blocked'&&<p>{L('This account is unavailable. Contact support.','هذا الحساب غير متاح. تواصل مع الدعم.')}</p>}
      {error&&<button disabled={busy} onClick={()=>refresh(false)} className="btn-soft w-full">{L('Retry','أعد المحاولة')}</button>}
      <Link to="/plans" className="btn-soft w-full justify-center"><LockKeyhole size={18}/>{L('Subscription & access','الاشتراك والصلاحية')}</Link>
      <Link to="/services" className="text-sm font-semibold text-brand-800">{L('Research services remain open to all registered users','خدمات البحث متاحة لجميع المسجلين')}</Link>
    </section>
  </main>;
}
export default function AssistantAccessGate({children}){
  const {pathname}=useLocation(),[account]=useStore('account',null);
  const required=serviceForPath(pathname)==='assistant';
  const uid=account?.uid;
  const [profile,setProfile]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[,tick]=useState(0);
  const refresh=async(start=false)=>{
    if(!uid)return;
    setBusy(true);setError('');
    try {const p=await refreshAssistantProfile(start);if(p.uid===uid)setProfile(p);}
    catch(e){setError(e.message||'Unable to verify access. Connect and retry.');setProfile(null);}
    finally{setBusy(false);}
  };
  useEffect(()=>{
    if(!required||!uid)return;
    setProfile(null);refresh(false);
    const clock=setInterval(()=>tick(n=>n+1),1000);
    const poll=setInterval(()=>refresh(false),60000);
    const focus=()=>{if(document.visibilityState==='visible')refresh(false);};
    document.addEventListener('visibilitychange',focus);
    return()=>{clearInterval(clock);clearInterval(poll);document.removeEventListener('visibilitychange',focus);};
  },[required,uid,account?.role,account?.plan]); // fresh after profile creation/role change
  if(!required)return children;
  if(profile?.uid===uid&&assistantAccess(profile).allowed)return children;
  return <AssistantAccessPanel profile={profile?.uid===uid?profile:null} refresh={refresh} error={error} busy={busy}/>;
}
