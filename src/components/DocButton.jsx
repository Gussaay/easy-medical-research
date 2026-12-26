import { Suspense, lazy, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { FilePenLine } from 'lucide-react';
import { useStore, getStore } from '../lib/store.js';
import { projectForPath } from '../lib/projects.js';
import { pathwayById } from '../lib/pathways.js';
import { textKey } from '../lib/manudoc.js';
import { changeCount } from '../lib/tracked.js';
import { openPanel, usePanelOpen } from '../lib/panels.js';

const ManuscriptEditor = lazy(() => import('./ManuscriptEditor.jsx'));

/** The project on screen when it has an uploaded paper: { project, doc }, or null. */
function useOpenPaper() {
  const { pathname, search } = useLocation();
  const [projects] = useStore('projects', []);
  const [manuscripts] = useStore('manuscripts', []);
  const onProject = pathname.match(/^\/project\/(?!new)([^/]+)/);
  const id = onProject ? onProject[1] : projectForPath(pathname, search)?.project.id;
  const project = id && (projects || []).find((p) => p.id === id);
  if (!project?.manuscript?.analysis) return null;
  const doc = (manuscripts || []).find((m) => m.id === project.id)?.doc;
  return doc || getStore(textKey(project.id), '') ? { project, doc } : null;
}

/**
 * The paper's editor, one tap away on every step of a project that has one: a small button at the
 * top of the page, with the number of tracked changes. It used to float over the foot of the page
 * (Dr Qusay, 26 Dec 2026: "remove the overcrowded bottom").
 */
export function DocIcon() {
  const { pathname } = useLocation();
  const [settings] = useStore('settings', {});
  const paper = useOpenPaper();
  if (!paper) return null;
  const L = (en, ar) => (settings.lang === 'ar' ? ar : en);
  const n = changeCount(paper.doc);
  const name = pathname === '/thesis' ? L('Open the pages view', 'افتح عرض الصفحات') : L('Open your document', 'افتح مستندك');
  return (
    <button type="button" data-open-doc onClick={() => openPanel('document')} title={name}
      aria-label={n ? `${name}. ${L(`${n} tracked changes`, `${n} تعديلات متتبَّعة`)}` : name}
      className={`mod-${pathwayById(paper.project.pathway)?.tone || 'writing'} mod-solid doc-fab relative grid h-11 w-11 shrink-0 place-items-center rounded-full`}>
      <FilePenLine size={20} aria-hidden="true" />
      {n > 0 && <span className="absolute -end-1.5 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-amber-400 px-1 text-[11px] font-bold leading-none text-slate-900" aria-hidden="true">{n}</span>}
    </button>
  );
}

/** The editor itself, kept apart from the page so it stays open while the page under it changes. */
export default function DocButton() {
  const [settings] = useStore('settings', {});
  const [open, setOpen] = useState(false);
  const paper = useOpenPaper();
  usePanelOpen('document', () => setOpen(true));
  const L = (en, ar) => (settings.lang === 'ar' ? ar : en);
  if (!paper || !open) return null;
  return (
    <Suspense fallback={null}>
      <ManuscriptEditor open={open} onClose={() => setOpen(false)} project={paper.project} L={L} />
    </Suspense>
  );
}
