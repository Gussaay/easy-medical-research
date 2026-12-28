import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { GraduationCap, ArrowRight, BookOpen, Download } from 'lucide-react';
import { Page } from '../components/ui.jsx';
import { ToolRow } from './Tools.jsx';
import { placeById } from '../lib/modules.js';
import { clearPick } from '../lib/pick.js';
import { useArabic } from '../lib/lang.js';
import { BOOK_DISTRIBUTION_PAUSED } from '../lib/bookDistribution.js';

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
  useEffect(() => { try { sessionStorage.removeItem('era:from'); } catch { /* storage blocked */ } clearPick(); }, []);
  return (
    <Page title={L('Research education and training', 'تعليم البحث والتدريب عليه')} back="/">
      <section className="ux-feature">
        <p className="ux-feature-label"><GraduationCap size={18}/>{L('Main course','الدورة الرئيسية')}</p>
        <h2 className="ux-feature-heading">Easy Paediatric Research Guide</h2>
        <p className="ux-feature-copy">{BOOK_DISTRIBUTION_PAUSED?L('The complete book and matching course are temporarily paused. Your progress is retained; the independent companion workshops remain free.', 'تم تعليق الكتاب الكامل والدورة المطابقة مؤقتاً. تقدمك محفوظ، وتظل الورش المستقلة مجانية.'):L('11 chapters, a guided synthetic neonatal project, practical exercises and knowledge checks. Course progress is independent of book reading; use the research workspace for your own studies.', '١١ فصلاً، مشروع تدريبي اصطناعي لحديثي الولادة، وأدوات عملية واختبارات.')}</p>
        <div className="ux-feature-actions"><Link to="/learn?tab=path" className="ux-feature-primary">{BOOK_DISTRIBUTION_PAUSED?L('Course status','حالة الدورة'):L('Learn and practise','تعلّم وتدرّب')}<ArrowRight size={17} className="flip-rtl"/></Link><Link to="/book" className="ux-feature-secondary">{BOOK_DISTRIBUTION_PAUSED?L('Book status','حالة الكتاب'):L('Read the book','اقرأ الكتاب')}<ArrowRight size={17} className="flip-rtl"/></Link></div>
      </section>
      <section className="card space-y-2" aria-labelledby="companion-heading">
        <div className="flex items-center gap-2"><BookOpen size={21} className="text-[color:var(--brand-ink)]"/><h2 id="companion-heading" className="font-display text-[18px] font-semibold">{L('Book companion','مرفقات الكتاب')}</h2></div>
        <p className="text-sm muted">{L('A separate resource module for readers: chapter worksheets, the original synthetic dataset and interactive calculators. No sign-in required.', 'وحدة مستقلة للقارئ: أوراق عمل الفصول والبيانات الاصطناعية والحاسبات التفاعلية. لا حاجة إلى تسجيل الدخول.')}</p>
        <Link to="/companion" className="btn-primary"><Download size={17}/>{L('Public book companion and downloads','مرفقات الكتاب والتحميلات')}<ArrowRight size={16} className="flip-rtl"/></Link>
      </section>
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
