import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Page } from '../components/ui.jsx';
import { useArabic } from '../lib/lang.js';
import { useStore } from '../lib/store.js';
import { assistantAccess } from '../lib/serviceAccess.js';
import { refreshAssistantProfile } from '../lib/cloud.js';

export default function Plans() {
  const arabic=useArabic(),L=(en,ar)=>arabic?ar:en;
  const [account]=useStore('account',null);
  const state=assistantAccess(account);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{refreshAssistantProfile().catch(e=>setError(e.message));},[account?.uid]);
  async function start(){setBusy(true);setError('');try{await refreshAssistantProfile(true);}catch(e){setError(e.message);}finally{setBusy(false);}}
  return <Page title={L('AI Assistant subscription','اشتراك مساعد البحث الذكي')} back="/">
    <section className="card space-y-4">
      <h2 className="text-xl font-bold">{L('Your subscription','اشتراكك')}</h2>
      {error&&<p role="alert" className="text-red-700 text-sm">{error}</p>}
      <p className="font-semibold">{state.state==='trial'?L('3-day trial active','التجربة المجانية مفعّلة'):state.allowed?L('Access active','الصلاحية مفعّلة'):state.state==='expired'?L('Trial ended — subscription required','انتهت التجربة ويلزم الاشتراك'):L('3-day free trial available','تجربة مجانية لمدة ٣ أيام متاحة')}</p>
      {state.expiresAt&&<p className="muted text-sm">{L(state.state==='subscribed'?'Subscription end:':'Access end:','انتهاء الصلاحية:')} {new Date(state.expiresAt).toLocaleString()}</p>}
      <p className="muted text-sm">{L('Registration is free. The AI Research Assistant has a one-time 72-hour trial followed by subscription access. Existing projects are retained after the trial. Provider limits still apply.','التسجيل مجاني؛ تجربة واحدة لمدة ٧٢ ساعة ثم اشتراك لمساعد البحث. المشاريع محفوظة بعد انتهاء التجربة.')}</p>
      {state.state==='eligible'&&<button disabled={busy} className="btn-primary w-full justify-center" onClick={start}>{L('Start free trial','ابدأ التجربة المجانية')}</button>}
      {state.allowed&&<Link className="btn-primary" to="/assistant">{L('Open assistant','افتح المساعد')}</Link>}
      <p className="text-sm muted">{L('Online payment is not connected yet. Contact the research team to arrange subscription activation. No automatic charges.','الدفع الإلكتروني غير متاح حالياً. تواصل مع فريق البحث لتفعيل الاشتراك. لا توجد رسوم تلقائية.')}</p>
      <Link className="btn-soft w-full justify-center" to="/services/consult">{L('Contact team about subscription','تواصل مع الفريق بخصوص الاشتراك')}</Link>
    </section>
  </Page>;
}
