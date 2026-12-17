// Projects are the centre of the app. Each project follows one of the three
// pathways, and keeps its own place in that pathway's guide.
// Stored under 'projects' (the same list the Library files papers into):
//   { id, name, pathway, createdAt, updated, guide: { start, index, log, help } }
import { clearStore, getStore, setStore, uid } from './store.js';
import { pathwayById } from './pathways.js';
import { libraryAfterDelete } from './projectdelete.js';
import { READING_PREFIX } from './shared.js';

export const EMPTY_GUIDE = { start: null, index: 0, log: [], help: [] };

export function createProject(name, pathway, guide = EMPTY_GUIDE) {
  const project = { id: uid(), name: name.trim() || 'Untitled project', pathway, createdAt: Date.now(), updated: Date.now(), guide };
  setStore('projects', [project, ...getStore('projects', [])]);
  setActiveProject(project.id);
  import('./analytics.js').then((a) => a.track('project_created', { pathway })).catch(() => {});
  return project;
}

export function updateProject(id, change) {
  setStore('projects', getStore('projects', []).map((p) => (p.id === id ? { ...p, ...change, updated: Date.now() } : p)));
}

export function deleteProject(id, { withPapers = false } = {}) {
  const project = (getStore('projects', []) || []).find((p) => p.id === id);
  // The reference verdicts checked for this project's list go with it, unless another
  // project still lists the same reference (that verdict is still in use there).
  const refs = (project?.manuscript?.analysis?.references || []).map((r) => r?.raw || '').filter(Boolean);
  const liveRefs = (getStore('projects', []) || [])
    .filter((p) => p && p.id !== id)
    .flatMap((p) => (p.manuscript?.analysis?.references || []).map((r) => r?.raw || ''))
    .filter(Boolean);
  setStore('projects', getStore('projects', []).filter((p) => p.id !== id));
  // With withPapers its papers go too; otherwise they stay in the Library, unfiled.
  setStore('library', libraryAfterDelete(getStore('library', []), id, withPapers));
  if (getStore('activeProject', null) === id) setStore('activeProject', null);
  // The project's paper goes with it: its editable copy, history and review ('manuscripts'),
  // the paper's text and inserted-text list kept for this project, and the readings kept
  // for its paper — here and, through cloud.js, in the account. A paper uploaded again is
  // read fresh, not answered from the deleted project's reading (developer review, 17 Dec 2026).
  setStore('manuscripts', (getStore('manuscripts', []) || []).filter((m) => !m || m.id !== id));
  for (const prefix of ['manuscriptText:', 'inserted:', READING_PREFIX]) { try { clearStore(`${prefix}${id}`); } catch { /* storage blocked */ } }
  import('./cloud.js').then((c) => c.forgetProjectData(id)).catch(() => {});
  import('./verifyrunner.js').then((v) => v.forgetProjectVerdicts(refs, liveRefs)).catch(() => {});
}

export function setActiveProject(id) {
  setStore('activeProject', id);
  try { sessionStorage.setItem('era:from', `project:${id}`); sessionStorage.removeItem('era:pick'); } catch { /* storage blocked */ }
}

// Guide progress saved before projects existed becomes a project of its own, once.
export function migratePathwayProgress() {
  if (getStore('pathwaysMigrated', false)) return;
  const old = getStore('pathways', {});
  const made = Object.entries(old)
    .filter(([id, g]) => pathwayById(id) && g?.start)
    .map(([id, g]) => ({
      id: uid(), name: pathwayById(id).title, pathway: id, createdAt: g.updated || Date.now(), updated: g.updated || Date.now(),
      guide: { start: g.start, index: g.index || 0, log: g.log || [], help: g.help || [] },
    }));
  if (made.length) setStore('projects', [...made, ...getStore('projects', [])]);
  setStore('pathwaysMigrated', true);
}

// When a tool page was opened from a project's guide, that project and its pathway.
export function projectForPath(pathname, search = '') {
  let from = '';
  try { from = sessionStorage.getItem('era:from') || ''; } catch { /* storage blocked */ }
  if (!from.startsWith('project:')) return undefined;
  const project = getStore('projects', []).find((p) => p.id === from.slice(8));
  const path = project && pathwayById(project.pathway);
  if (!path) return undefined;
  const full = pathname + search;
  const lists = path.steps.some((s) => s.tools.some((t) => t.to === full || t.to.split('?')[0] === pathname))
    || ['/library', '/literature', '/citation', '/studio', '/figures', '/supervisor', '/trust', '/arabic-writing'].includes(pathname);
  return lists ? { project, path } : undefined;
}
