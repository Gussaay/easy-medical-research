import { Link } from 'react-router-dom';
import { GraduationCap, CalendarClock, BookOpenCheck } from 'lucide-react';
import { Page } from '../components/ui.jsx';
import { useArabic } from '../lib/lang.js';
export default function Education(){
 const ar=useArabic(),L=(en,a)=>ar?a:en;
 return <Page title={L('Online Training & Courses','التدريب والدورات عبر الإنترنت')} back="/">
   <section className="card space-y-4 text-center p-6" data-training-coming-soon>
    <span className="grid size-16 mx-auto place-items-center rounded-2xl bg-amber-100 text-amber-800"><GraduationCap size={32}/></span>
    <h2 className="text-2xl font-bold">{L('Coming soon','قريباً')}</h2>
    <p className="muted leading-6">{L('Our online training programme is being prepared. The complete matching book and guided course remain unavailable during the publishing trial. Your previous progress is preserved.','البرنامج التدريبي قيد الإعداد. الكتاب الكامل والدورة المطابقة متوقفان خلال فترة النشر وتقدمك السابق محفوظ.')}</p>
    <span className="inline-flex items-center gap-2 rounded-full border border-line px-3 py-1.5 text-sm"><CalendarClock size={17}/>{L('Not yet open for enrolment','التسجيل غير متاح حالياً')}</span>
   </section>
   <Link to="/companion" className="btn-soft w-full justify-center"><BookOpenCheck size={19}/>{L('Research Companion for book owners','مرفقات الكتاب للمشترين')}</Link>
 </Page>;
}
