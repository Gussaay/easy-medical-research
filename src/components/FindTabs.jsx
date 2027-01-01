import { Link, useLocation } from 'react-router-dom';

/** The two ways to find evidence, side by side at the top of both pages: papers, or an answer with its sources. */
export default function FindTabs({ L }) {
  const { pathname, search } = useLocation();
  const context = new URLSearchParams(search);
  const preserved = new URLSearchParams();
  for (const key of ['project','text','fromStage']) if (context.has(key)) preserved.set(key,context.get(key));
  const tabs = [
    ['/literature', L('Papers', 'أوراق'), pathname === '/literature'],
    ['/ask', L('An answer', 'إجابة'), pathname !== '/literature'],
  ];
  return (
    <nav className="grid grid-cols-2 gap-1 rounded-full bg-brand-100 p-1" aria-label={L('What to find', 'ماذا تبحث عنه')}>
      {tabs.map(([to, name, on]) => (
        <Link key={to} to={to+(preserved.size?'?'+preserved:'')} aria-current={on ? 'page' : undefined}
          className={`grid min-h-[44px] place-items-center rounded-full text-[14px] font-semibold ${on ? 'bg-card text-brand-800 shadow-card' : 'text-brand-800'}`}>
          {name}
        </Link>
      ))}
    </nav>
  );
}
