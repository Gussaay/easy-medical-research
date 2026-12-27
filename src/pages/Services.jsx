import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, CheckCircle2, MessageCircle } from 'lucide-react';
import { Page } from '../components/ui.jsx';
import ServiceInbox from '../components/ServiceInbox.jsx';
import { ToolRow } from './Tools.jsx';
import { SERVICES } from '../lib/services.js';
import { useArabic } from '../lib/lang.js';
import { useStore } from '../lib/store.js';

export default function Services(){
  const arabic=useArabic(), L=(en,ar)=>arabic?ar:en;
  const [params]=useSearchParams(),[account]=useStore('account',null);
  const team=['admin','super_user'].includes(account?.role);
  const inboxOnly=params.get('view')==='inbox';
  return <Page title={inboxOnly?L('Messages','الرسائل'):L('Research services','خدمات البحث')} back="/">
    {params.has('sent')&&<p role="status" className="er-banner er-banner-success"><CheckCircle2/><span>{L('Your request was sent. Continue the conversation here.','أُرسل طلبك. تابع المحادثة هنا.')}</span></p>}
    {!inboxOnly&&<div className="ux-feature">
      <p className="ux-feature-label"><MessageCircle size={17}/>{L('Research team','فريق البحث')}</p>
      <h2 className="ux-feature-heading">{L('How can we help?','كيف يمكننا مساعدتك؟')}</h2>
      <p className="ux-feature-copy">{L('Discuss your research needs privately with the team. You can agree next steps in the app.','ناقش احتياجاتك البحثية بخصوصية مع الفريق واتفق على الخطوات التالية داخل التطبيق.')}</p>
      <div className="ux-feature-actions"><Link to="/services/consult" className="ux-feature-primary"><MessageCircle size={18}/>{L('Message research team','راسل فريق البحث')}<ArrowRight size={16} className="flip-rtl"/></Link>{team&&<Link to="/admin?tab=requests" className="ux-feature-secondary">{L('Team inbox','صندوق الفريق')}</Link>}</div>
    </div>}
    <ServiceInbox L={L}/>
    {inboxOnly?<Link to="/services" className="btn-soft w-full">{L('Browse research services','استعرض خدمات البحث')}<ArrowRight size={16} className="flip-rtl"/></Link>:<section className="space-y-2" aria-labelledby="ask-for"><h2 id="ask-for" className="font-display text-lg font-semibold">{L('Choose a service','اختر خدمة')}</h2>
      <ul className="ux-list">{SERVICES.map(s=><li key={s.id}><ToolRow tool={{to:'/services/'+s.id,icon:s.icon,title:s.en,ar:s.ar}} tone="writing" sub={L(s.say,s.sayAr)} L={L}/></li>)}</ul>
    </section>}
    <p className="muted text-xs">{L('Please do not share identifiable patient information in service requests or messages.','يرجى عدم مشاركة معلومات المرضى التي تكشف عن هويتهم في الطلبات أو الرسائل.')}</p>
  </Page>;
}
