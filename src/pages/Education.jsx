import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { GraduationCap, ArrowRight } from 'lucide-react';
import { Page } from '../components/ui.jsx';
import { ToolRow } from './Tools.jsx';
import { placeById } from '../lib/modules.js';
import { useArabic } from '../lib/lang.js';

// The second gate of the main page. The functions are those of the Learning place (modules.js), in two groups.
const GROUPS = [
  { id: 'learn', en: 'Supplementary learning', ar: 'تعلّم تكميلي', to: ['/learn?tab=videos', '/learn?tab=books', '/gallery'] },
  { id: 'train', en: 'Supplementary practice', ar: 'تدرّب', to: ['/learn?tab=sprint', '/learn?tab=checklists'] },
];

export default function Education() {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const { tools, tone } = placeById('learn');
  // A lesson opened from here leads back here, not to the project visited before.
  useEffect(() => { try { sessionStorage.removeItem('era:from'); } catch { /* storage blocked */ } }, []);
  return (
    <Page title={L('Research education and training', 'تعليم البحث والتدريب عليه')} back="/">
      <section className="ux-feature">
        <p className="ux-feature-label"><GraduationCap size={18}/>{L('Main course','الدورة الرئيسية')}</p>
        <h2 className="ux-feature-heading">Easy Paediatric Research Guide</h2>
        <p className="ux-feature-copy">{L('11 chapters, one synthetic neonatal research project, practical tools and knowledge checks.', '١١ فصلاً، مشروع تدريبي اصطناعي لحديثي الولادة، وأدوات عملية واختبارات.')}</p>
        <div className="ux-feature-actions"><Link to="/learn?tab=path" className="ux-feature-primary">{L('Learn and practise','تعلّم وتدرّب')}<ArrowRight size={17} className="flip-rtl"/></Link><Link to="/book" className="ux-feature-secondary">{L('Read the book','اقرأ الكتاب')}<ArrowRight size={17} className="flip-rtl"/></Link></div>
      </section>
      <section className="card space-y-2"><h2 className="font-display text-lg font-bold">{L('Interactive electronic book','الكتاب الإلكتروني التفاعلي')}</h2><p className="text-sm muted">{L('Read any section, search the full text, bookmark figures and explore tables. Reading is separate from course progress.','اقرأ أي قسم، وابحث في النص الكامل، واحفظ العلامات المرجعية واستعرض الرسوم والجداول. القراءة مستقلة عن تقدّم الدورة.')}</p><Link to="/book" className="btn-primary">{L('Open interactive book','افتح الكتاب التفاعلي')} <ArrowRight size={16} className="flip-rtl"/></Link></section>
      <Link to="/companion" className="btn-soft">{L('Public book companion and downloads','مرفقات الكتاب والتحميلات')}</Link>
      {GROUPS.map((g) => (
        <section key={g.id} className="space-y-2" aria-labelledby={`edu-${g.id}`}>
          <h2 id={`edu-${g.id}`} className="font-display px-1 text-[18px] font-semibold leading-6">{L(g.en, g.ar)}</h2>
          <ul className="divide-y divide-line overflow-hidden rounded-[18px] border border-line bg-card">
            {g.to.map((to) => tools.find((t) => t.to === to)).filter(Boolean).map((t) => <li key={t.to}><ToolRow tool={t} tone={tone} sub={L(t.tag, t.tagAr)} L={L} /></li>)}
          </ul>
        </section>
      ))}
    </Page>
  );
}
