import { Link, Navigate } from 'react-router-dom';
import { useEffect } from 'react';
import { BookOpenCheck, GraduationCap, HeartHandshake, MessageCircle, Settings, Sparkles, ArrowUpRight } from 'lucide-react';
import Logo from '../components/Logo.jsx';
import BrandLockup from '../components/BrandLockup.jsx';
import { SyncPill } from '../components/SyncStatus.jsx';
import { useStore } from '../lib/store.js';
import { greeting } from '../lib/homefacts.js';
import { clearPick } from '../lib/pick.js';
import {useServiceInbox} from '../components/ServiceInbox.jsx';
import {isUnread} from '../lib/serviceChat.js';
import {assistantAccess} from '../lib/serviceAccess.js';

const GATES=[
 {to:'/assistant',icon:Sparkles,en:'AI Research Assistant',ar:'مساعد البحث الذكي',say:'Work on your projects from question to publication.',sayAr:'ابدأ مشروعك البحثي من السؤال إلى النشر.',tone:'blue'},
 {to:'/companion',icon:BookOpenCheck,en:'Research Companion',ar:'مرفقات الكتاب',say:'11 workshops, datasets and the sample paper for book owners.',sayAr:'١١ ورشة وبيانات ونموذج بحث لمشتري الكتاب.',tone:'green'},
 {to:'/education',icon:GraduationCap,en:'Online Training & Courses',ar:'التدريب والدورات',say:'Structured learning and professional development.',sayAr:'تعلّم منظم وتطوير مهني.',tone:'amber'},
 {to:'/services',icon:HeartHandshake,en:'Research Services',ar:'خدمات البحث',say:'Request support from our research team.',sayAr:'اطلب دعم فريق البحث.',tone:'violet'},
];
function Gate({gate,label,waiting,L}){
 const Icon=gate.icon;
 return <Link to={gate.to} data-gate={gate.to} data-tone={gate.tone} className="group relative flex min-h-[208px] flex-col items-start gap-3 rounded-[22px] border border-line bg-card p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 sm:p-5">
   <span className={'grid size-12 place-items-center rounded-2xl '+({blue:'bg-blue-100 text-blue-800',green:'bg-emerald-100 text-emerald-800',amber:'bg-amber-100 text-amber-800',violet:'bg-violet-100 text-violet-800'}[gate.tone])}><Icon size={26} strokeWidth={1.8}/></span>
   <div className="flex-1 space-y-1.5"><h2 className="text-base sm:text-lg font-bold leading-tight">{L(gate.en,gate.ar)}</h2><p className="muted text-[13px] leading-5">{L(gate.say,gate.sayAr)}</p></div>
   <span className="rounded-full border border-line px-2 py-1 text-xs font-semibold">{label}</span>
   <ArrowUpRight aria-hidden="true" size={17} className="absolute end-4 top-4 muted"/>
   {waiting>0&&<span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-900">{waiting} {L('unread','غير مقروءة')}</span>}
 </Link>;
}
export default function Home(){
 const [settings]=useStore('settings',{}),[account]=useStore('account',null);
 const L=(en,ar)=>settings.lang==='ar'?ar:en;
 const manager=['super_user','admin'].includes(account?.role);
 useEffect(()=>{try{sessionStorage.removeItem('era:from');}catch{} clearPick();},[]);
 const inbox=useServiceInbox(account?.uid,manager);
 const waiting=(inbox.list||[]).filter(r=>isUnread(r,inbox.receipts[r.id],account?.uid)||(manager&&r.status==='new')).length;
 const shared=new URLSearchParams(window.location.search);
 if(shared.get('text')||shared.get('url'))return <Navigate to="/assistant" replace/>;
 const hello=greeting(new Date().getHours(),account?.name||'');
 const a=assistantAccess(account);
 const aiLabel=a.state==='subscribed'||a.state==='staff'?L('Access active','متاح'):a.state==='trial'?L('Trial active','التجربة مفعّلة'):a.state==='expired'?L('Subscription required','يتطلب اشتراكاً'):L('3-day free trial','تجربة مجانية ٣ أيام');
 const labels=[aiLabel,L('Book owners only','لمشتري الكتاب'),L('Coming soon','قريباً'),L('Open to all members','لجميع المسجلين')];
 return <div className="ux-home min-h-screen">
  <header className="ux-home-header pt-safe"><div className="ux-home-head-inner"><Logo size={39}/><div className="min-w-0 flex-1"><BrandLockup nameTag="p" nameClass="text-[16px] font-bold leading-5" underClass="text-[11px] leading-4 muted"/></div><Link to={manager?'/admin?tab=requests':'/services?view=inbox'} className="ux-home-settings relative" aria-label={L('Research team inbox','صندوق فريق البحث')}><MessageCircle size={21}/>{waiting>0&&<span className="ux-inbox-badge">{waiting>99?'99+':waiting}</span>}</Link><Link to="/settings" aria-label={L('Settings','الإعدادات')} className="ux-home-settings"><Settings size={20}/></Link></div></header>
  <main className="mx-auto max-w-3xl px-4 pt-6 pb-12 space-y-6">
   <div className="ux-home-greeting"><div><h1 className="font-display" dir="auto">{L(hello.en,hello.ar)}</h1><p>{L('Choose a service to get started.','اختر الخدمة للبدء.')}</p></div><SyncPill compact/></div>
   <nav aria-label={L('Main services','الخدمات الرئيسية')} className="grid grid-cols-2 gap-3 sm:gap-4" data-main-services>{GATES.map((g,i)=><Gate key={g.to} gate={g} label={labels[i]} waiting={g.to==='/services'?waiting:0} L={L}/>)}</nav>
   <p className="muted text-center text-xs leading-5">{L('One account. Four independent services. Your research data remains yours.','حساب واحد وأربع خدمات مستقلة. بياناتك البحثية تبقى لك.')}</p>
  </main>
 </div>;
}
