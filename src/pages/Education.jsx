import { useEffect } from 'react';
import { Page } from '../components/ui.jsx';
import { ToolRow } from './Tools.jsx';
import { placeById } from '../lib/modules.js';
import { useArabic } from '../lib/lang.js';

// The second gate of the main page. The functions are those of the Learning place (modules.js), in two groups.
const GROUPS = [
  { id: 'learn', en: 'Learn', ar: 'تعلّم', to: ['/learn?tab=path', '/learn?tab=videos', '/learn?tab=books', '/gallery'] },
  { id: 'train', en: 'Practise', ar: 'تدرّب', to: ['/learn?tab=sprint', '/learn?tab=checklists'] },
];

export default function Education() {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const { tools, tone } = placeById('learn');
  // A lesson opened from here leads back here, not to the project visited before.
  useEffect(() => { try { sessionStorage.removeItem('era:from'); } catch { /* storage blocked */ } }, []);
  return (
    <Page title={L('Research education and training', 'تعليم البحث والتدريب عليه')} back="/">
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
