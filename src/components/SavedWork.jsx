// "Saved work" at the foot of a tool page: the results this tool made before,
// kept automatically (toolwork.js), newest first. Each opens in full, copies,
// or is deleted after a confirm. With a project picked, its results come first.
import SureButton from './SureButton.jsx';
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { ChevronDown, History, Trash2 } from 'lucide-react';
import { useStore } from '../lib/store.js';
import { WORK_KEY, deleteWork, saveWork, workFor } from '../lib/toolwork.js';
import { currentProject } from '../lib/paper.js';
import { usePick } from '../lib/pick.js';

const when = (t) => {
  try { return new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch { return ''; }
};

/** Keep a tool's result as soon as it appears (and again when it changes). */
export function useSaveResult(text, { label = '', off = false } = {}) {
  const { pathname, search } = useLocation();
  const pick = usePick();
  useEffect(() => {
    if (off || !text || String(text).trim().length < 20) return;
    const project = currentProject(pathname, search);
    const title = typeof document !== 'undefined' ? (document.querySelector('header h1')?.textContent || '').trim() : '';
    saveWork({ tool: pathname, title, label, text: String(text), projectId: project?.id || null });
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  return pick;
}

export default function SavedWork() {
  const { pathname } = useLocation();
  const [all] = useStore(WORK_KEY, []);
  const [projects] = useStore('projects', []);
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState('');
  const items = workFor(all, pathname);
  if (!items.length) return null;
  const nameOf = (id) => (projects || []).find((p) => p && p.id === id)?.name || '';
  return (
    <section className="rounded-[18px] border border-line bg-card" data-saved-work>
      <button type="button" className="flex min-h-[52px] w-full items-center gap-2 px-4 text-start" aria-expanded={open} onClick={() => setOpen(!open)}>
        <History size={18} className="shrink-0 text-brand-700" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold">Saved work ({items.length})</span>
          <span className="muted block text-[12px] leading-4">Kept automatically, so you don't have to run it again</span>
        </span>
        <ChevronDown size={18} className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <ul className="border-t border-line">
          {items.map((x, i) => {
            const full = shown === x.id;
            const project = nameOf(x.projectId);
            return (
              <li key={x.id} className={`px-4 py-3 ${i ? 'border-t border-line' : ''}`}>
                <div className="flex items-start gap-2">
                  <button type="button" className="min-w-0 flex-1 text-start" onClick={() => setShown(full ? '' : x.id)} aria-expanded={full}>
                    <span className="block text-[12px] font-semibold leading-4 text-brand-800">
                      {[x.label, when(x.updatedAt), project && `Project: ${project}`].filter(Boolean).join(' · ')}
                    </span>
                    <span className={`block whitespace-pre-line text-[14px] leading-6 ${full ? '' : 'line-clamp-2'}`} dir="auto">{x.text.replace(/\*\*/g, '')}</span>
                    {!full && <span className="text-[12px] font-semibold text-brand-700">Open</span>}
                  </button>
                  <SureButton className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-red-700 hover:bg-red-50"
                    label="Delete this saved work" question="Delete this saved work for good? It goes from your other devices too." yes="Delete"
                    onYes={() => deleteWork(x.id)}>
                    <Trash2 size={17} aria-hidden="true" />
                  </SureButton>
                </div>
                {full && (
                  <button type="button" className="btn-soft mt-2 min-h-[40px] px-3 text-[13px]" onClick={() => { try { navigator.clipboard.writeText(x.text.replace(/\*\*/g, '')); } catch { /* blocked */ } }}>Copy</button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
