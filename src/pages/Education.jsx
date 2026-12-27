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
      <section className="card space-y-3 bg-brand-800 text-white">
        <p className="flex items-center gap-2 font-semibold"><GraduationCap size={20}/> Main course</p>
        <h2 className="font-display text-xl font-bold">Easy Paediatric Research Guide</h2>
        <p className="text-sm leading-relaxed text-brand-100">11 chapters, the same synthetic neonatal register project, practical app tools and knowledge checks.</p>
        <Link to="/learn?tab=path" className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-3 font-semibold text-brand-900">Learn and practise <ArrowRight size={18}/></Link>
      </section>
      <section className="card space-y-2"><h2 className="font-display text-xl font-bold">Interactive electronic book</h2><p className="text-sm">Read or search the complete authorised edition in any order. Bookmarks, printed-page navigation, figures and tables are separate from course progress.</p><Link to="/book" className="btn-primary">Open interactive book <ArrowRight size={18}/></Link></section>
      <Link to="/companion" className="btn-soft">Public book companion & downloads</Link>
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
