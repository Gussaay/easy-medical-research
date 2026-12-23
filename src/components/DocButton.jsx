import { Suspense, lazy, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { FilePenLine } from 'lucide-react';
import { useStore, getStore } from '../lib/store.js';
import { projectForPath } from '../lib/projects.js';
import { pathwayById } from '../lib/pathways.js';
import { textKey } from '../lib/manudoc.js';
import { changeCount } from '../lib/tracked.js';

const ManuscriptEditor = lazy(() => import('./ManuscriptEditor.jsx'));

// The paper's editor, one tap away on every step of a project that has an
// uploaded paper: on the project page and on each tool opened from it.
export default function DocButton() {
  const { pathname, search } = useLocation();
  const [projects] = useStore('projects', []);
  const [manuscripts] = useStore('manuscripts', []);
  const [settings] = useStore('settings', {});
  const [open, setOpen] = useState(false);
  const L = (en, ar) => (settings.lang === 'ar' ? ar : en);

  const onProject = pathname.match(/^\/project\/(?!new)([^/]+)/);
  const id = onProject ? onProject[1] : projectForPath(pathname, search)?.project.id;
  const project = id && (projects || []).find((p) => p.id === id);
  if (!project?.manuscript?.analysis) return null;
  const doc = (manuscripts || []).find((m) => m.id === project.id)?.doc;
  if (!doc && !getStore(textKey(project.id), '')) return null;
  const n = changeCount(doc);

  return (
    <>
      <div className="h-40" aria-hidden="true" />
      {/* It sits outside the project's page, so it takes the pathway's colours itself; without them the button was white on white. */}
      <button type="button" onClick={() => setOpen(true)}
        className={`mod-${pathwayById(project.pathway)?.tone || 'writing'} mod-solid doc-fab fixed end-4 z-30 inline-flex min-h-[52px] items-center gap-2 rounded-full px-4 text-[14px] font-semibold shadow-lg bottom-[calc(5.25rem+env(safe-area-inset-bottom))]`}
        aria-label={pathname === '/thesis' ? L('Open the pages view', 'افتح عرض الصفحات') : L('Open your document', 'افتح مستندك')}>
        <FilePenLine size={20} aria-hidden="true" />
        <span className="hidden min-[360px]:inline">{pathname === '/thesis' ? L('Pages view', 'عرض الصفحات') : L('Document', 'المستند')}</span>
        {n > 0 && <span className="grid h-6 min-w-6 place-items-center rounded-full bg-amber-400 px-1.5 text-[12px] font-bold text-slate-900">{n}</span>}
      </button>
      {open && (
        <Suspense fallback={null}>
          <ManuscriptEditor open={open} onClose={() => setOpen(false)} project={project} L={L} />
        </Suspense>
      )}
    </>
  );
}
