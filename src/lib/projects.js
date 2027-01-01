// Projects are the centre of the app. Each project follows one of the three
// pathways, and keeps its own place in that pathway's guide.
// Stored under 'projects' (the same list the Library files papers into):
//   { id, name, pathway, createdAt, updated, guide: { start, index, log, help } }
import { clearStore, getStore, setStore, uid } from './store.js';
import { pathwayById } from './pathways.js';
import { storesAfterDelete } from './projectdelete.js';
import { READING_PREFIX } from './shared.js';
import { THESIS_PARTS } from './thesisStore.js';
import { placeForPath } from './modules.js';
import { dropWork } from './useReview.js';
import { explicitScope } from './projectscope.js';
import { clearPick } from './pick.js';
import { dropProjectFiles } from './projectfiles.js';

export const EMPTY_GUIDE = { start: null, index: 0, log: [], help: [] };

export function createProject(name, pathway, guide = EMPTY_GUIDE, more = {}) {
  const project = { id: uid(), name: name.trim() || 'Untitled project', pathway, createdAt: Date.now(), updated: Date.now(), guide, ...more };
  setStore('projects', [project, ...getStore('projects', [])]);
  setActiveProject(project.id);
  import('./analytics.js').then((a) => a.track('project_created', { pathway })).catch(() => {});
  return project;
}

export function updateProject(id, change) {
  setStore('projects', getStore('projects', []).map((p) => (p.id === id ? { ...p, ...change, updated: Date.now() } : p)));
}

/** The stores a project's deletion has to look through, read once. */
function projectStores() {
  const projects = getStore('projects', []) || [];
  return {
    projects,
    library: getStore('library', []) || [],
    manuscripts: getStore('manuscripts', []) || [],
    datasets: getStore('datasets', []) || [],
    toolWork: getStore('toolWork', []) || [],
    submissionCopies: getStore('submissionCopies', []) || [],
    proposals: getStore('proposals', []) || [],
    pipelines: getStore('pipelines', []) || [],
    reading: getStore('reading', []) || [],
    alerts: getStore('alerts', []) || [],
  };
}

/** The stores as they stand, for the confirmation that names what will go. */
export function projectStoresFor(project) {
  return { ...projectStores(), project: project || null };
}

/**
 * Delete a project and everything kept for it: the project, its paper with every
 * change made to it, its data file, its saved tool results, its submission copies,
 * its readings and its reference verdicts, its figures and drafts, and its place on
 * the pathway — here and, through cloud.js, in the account. No other project loses
 * anything (owner, 18 Dec 2026). Returns the project's name, or null when there is
 * no such project.
 */
export function deleteProject(id, { withPapers = false, silent = false } = {}) {
  const stores = projectStores();
  const project = (stores.projects || []).find((p) => p && p.id === id);
  if (!project) return null;
  // The reference verdicts checked for this project's list go with it, unless another
  // project still lists the same reference (that verdict is still in use there).
  const refs = (project?.manuscript?.analysis?.references || []).map((r) => r?.raw || '').filter(Boolean);
  const liveRefs = (stores.projects || [])
    .filter((p) => p && p.id !== id)
    .flatMap((p) => (p.manuscript?.analysis?.references || []).map((r) => r?.raw || ''))
    .filter(Boolean);
  const next = storesAfterDelete({ ...stores, project }, id, { withPapers });
  for (const [key, value] of Object.entries(next)) setStore(key, value, key === 'projects' ? { removed: id } : {});
  // A review's screening goes with the project, and so do the numbers typed into it.
  dropWork((stores.pipelines || []).filter((x) => x && x.projectId === id).map((x) => x.id));
  dropProjectFiles(id);
  if (getStore('activeProject', null) === id) setStore('activeProject', null);
  // A value kept per project (<prefix><id>): the paper's text, the text inserted into it,
  // its readings, its figures and charts, its saved drafts, its originality report and its thesis.
  // A paper uploaded again is read fresh, not answered from the deleted project's reading
  // (developer review, 17 Dec 2026).
  for (const prefix of ['projectMemory:', 'manuscriptText:', 'inserted:', 'handled:', READING_PREFIX, 'figures:', 'drafts:', 'originality:', ...THESIS_PARTS.map((part) => `${part}:`)]) {
    try { clearStore(`${prefix}${id}`); } catch { /* storage blocked */ }
  }
  // Where the project stood: its progress number, when its step was last seen, a snoozed nudge.
  for (const key of ['projectProgress', 'stepSeen', 'stallSnooze', 'workNotes', 'assistantChat']) {
    const all = { ...(getStore(key, {}) || {}) };
    if (id in all) { delete all[id]; setStore(key, all); }
  }
  // The reference check that ran for this project, and the texts it fetched for its references.
  const jobs = { ...(getStore('verifyJobs', {}) || {}) };
  if (jobs[`project:${id}`]) { delete jobs[`project:${id}`]; setStore('verifyJobs', jobs); }
  const texts = { ...(getStore('readingText', {}) || {}) };
  let textsChanged = false;
  for (const key of Object.keys(texts)) if (key.startsWith(`ref:${id}:`)) { delete texts[key]; textsChanged = true; }
  if (textsChanged) setStore('readingText', texts);
  // The readings kept on this device for the paper, and the account's copy of them.
  import('./steady.js').then((s) => s.forgetReadings(id)).catch(() => {});
  import('./cloud.js').then((c) => c.forgetProjectData(id)).catch(() => {});
  import('./verifyrunner.js').then((v) => v.forgetProjectVerdicts(refs, liveRefs)).catch(() => {});
  // The projects page says it is gone, so nobody is left wondering where it went
  // (silent for a project cleared up in the background, not deleted by the person).
  if (!silent) setStore('projectGone', { id, name: project.name || '', at: Date.now() });
  return { name: project.name || '' };
}

export function setActiveProject(id) {
  setStore('activeProject', id);
  try { sessionStorage.setItem('era:from', `project:${id}`); } catch { /* storage blocked */ }
  clearPick();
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

/** The route's project origin, even if the project has since been deleted. */
export function originProjectId(pathname, search = '') {
  const place = placeForPath(pathname, search);
  if (!place || place.id === 'settings') return null;
  const explicit = explicitScope(pathname, search);
  if (explicit) return explicit.id;
  let from = '';
  try { from = sessionStorage.getItem('era:from') || ''; } catch { /* storage blocked */ }
  return from.startsWith('project:') ? from.slice(8) : null;
}

// When a tool page was opened from a project, that project and its pathway.
export function projectForPath(pathname, search = '') {
  const id = originProjectId(pathname, search);
  const project = getStore('projects', []).find((p) => p.id === id);
  const path = project && pathwayById(project.pathway);
  return path ? { project, path } : undefined;
}
