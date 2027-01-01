// The "Pick from your project" bar at the top of a tool page. It lists the
// projects that hold what this tool uses (the paper and its references, or the
// data file), and the tool's fields then offer that project's part with "Use it",
// the same way a tool opened from a project's guide does. With no project that
// fits, the bar says so once and the tool works on what is typed or uploaded.
import { useLocation, useSearchParams } from 'react-router-dom';
import { FolderOpen } from 'lucide-react';
import { useStore } from '../lib/store.js';
import { pickProject, projectsFor, usePick } from '../lib/pick.js';
import { currentProject } from '../lib/paper.js';
import { explicitScope, resolveScope } from '../lib/projectscope.js';
import { originProjectId } from '../lib/projects.js';

const WHAT = {
  paper: 'paper',
  data: 'data file',
};

/** The project a data tool uses: the picked one, else the one the page was opened from, else the active one. */
export function usePickedDataProject() {
  const { pathname, search } = useLocation();
  const [projects] = useStore('projects', []);
  const [datasets] = useStore('datasets', []);
  const pick = usePick();
  const list = projectsFor('data', projects, { datasets });
  const selected = resolveScope({ pathname, search, projects, picked: pick, origin: originProjectId(pathname, search) }).project;
  return list.find(p => p.id === selected?.id) || null;
}

/** The project a data page was opened from or that is picked there, whether or not it has data yet. */
export function useDataProject() {
  const { pathname, search } = useLocation();
  const [projects] = useStore('projects', []);
  const pick = usePick();
  return resolveScope({ pathname, search, projects, picked: pick, origin: originProjectId(pathname, search) }).project;
}

export function useProjectChoice() {
  const { pathname, search } = useLocation();
  const [params, setParams] = useSearchParams();
  return id => {
    if (!explicitScope(pathname, search)) { pickProject(id); return; }
    const next = new URLSearchParams(params);
    next.delete('project'); next.delete('text');
    next.set(id ? 'project' : 'text', id || '1');
    setParams(next);
  };
}

export default function ProjectPick({ kind = 'paper' }) {
  const { pathname, search } = useLocation();
  const [projects] = useStore('projects', []);
  const [datasets] = useStore('datasets', []);
  const [library] = useStore('library', []);
  const pick = usePick();
  const list = projectsFor(kind, projects, { datasets, library });
  const fromData = usePickedDataProject();
  const choose = useProjectChoice();
  if (!(projects || []).length) return null;
  const now = kind === 'data' ? fromData : currentProject(pathname, search);
  const value = now && list.some((p) => p.id === now.id) ? now.id : '';
  const what = WHAT[kind] || 'file';
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-[14px] border border-brand-100 bg-brand-50 px-3 py-2 text-[13px]" data-project-pick={kind}>
      <FolderOpen size={16} className="shrink-0 text-brand-700" aria-hidden="true" />
      {list.length ? (
        <>
          <label htmlFor={`pick-${kind}`} className="shrink-0 font-semibold text-slate-700">Pick from your project</label>
          <select id={`pick-${kind}`} className="input min-h-[40px] min-w-0 flex-1 py-1 text-[13px]" value={value}
            onChange={(e) => choose(e.target.value)} aria-describedby={`pick-${kind}-note`}>
            <option value="">{pick === '' || !value ? `None: type or upload here` : 'None'}</option>
            {list.map((p) => <option key={p.id} value={p.id}>{p.name || 'Untitled project'}</option>)}
          </select>
          <span id={`pick-${kind}-note`} className="sr-only">{`Uses the project's ${what} in this tool`}</span>
        </>
      ) : (
        <span className="muted min-w-0 flex-1">{`None of your projects has a ${what} yet. Type or upload here instead.`}</span>
      )}
    </div>
  );
}
