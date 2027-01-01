// What happens to a project's papers when the project is deleted. Kept apart
// from projects.js (which reads the browser's storage) so it can be tested alone.
//
// Deleting a project is not deleting a note: the project's paper and every change
// made to it, its data file, its readings, its reference checks, its saved tool
// results and its place on the pathway all go with it, here and in the account,
// and no other project loses anything (owner, 18 Dec 2026: "a project can never
// be removed"). The counting and the filtering are pure, so both are tested.

/** The papers filed under one project. */
export function papersOf(library = [], projectId) {
  return (library || []).filter((p) => p && projectId && p.projectId === projectId);
}

/**
 * The library after a project is deleted. With withPapers the project's papers
 * go too, so they do not come back unfiled under "My saved papers" (owner's
 * retest, 2026-12-16); without it they stay, unfiled.
 */
export function libraryAfterDelete(library = [], projectId, withPapers = false) {
  const list = Array.isArray(library) ? library : [];
  if (!projectId) return list;
  return withPapers
    ? list.filter((p) => !p || p.projectId !== projectId)
    : list.map((p) => (p && p.projectId === projectId ? { ...p, projectId: null } : p));
}

/**
 * Deleted projects whose own paper (its text, kept per project) still has to be
 * removed from the account: deleted on this device (`dropped`) or on another
 * one (the account's delete notes for 'projects', `gone`), not saved again
 * since (`live`), and not done already (`done`). Owner, 2026-12-17: "deleting
 * a project with its paper deletes them from the device and the database".
 */
export function projectsToDrop({ dropped = [], gone = {}, live = [], done = {} } = {}) {
  const alive = new Set((live || []).map(String));
  const ids = new Set([...(dropped || []).map(String), ...Object.keys(gone || {}).map(String)]);
  return [...ids].filter((id) => id && !alive.has(id) && !(done || {})[id]);
}

/**
 * Everything one project owns, counted, so the confirmation can name what goes
 * before anything is deleted. `project` is the record itself (for its data file).
 */
export function ownedByProject(stores = {}, id) {
  const list = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);
  const project = stores.project || list(stores.projects).find((p) => p && p.id === id) || null;
  const empty = { papers: 0, paper: false, dataset: null, toolWork: 0, copies: 0, reading: 0, proposals: 0, pipelines: 0 };
  if (!id) return empty;
  const dataset = list(stores.datasets).find((d) => d && (d.projectId === id || d.id === project?.dataId)) || null;
  return {
    papers: papersOf(stores.library, id).length,
    paper: list(stores.manuscripts).some((m) => m && m.id === id),
    dataset,
    toolWork: list(stores.toolWork).filter((x) => x && x.projectId === id).length,
    copies: list(stores.submissionCopies).filter((x) => x && x.projectId === id).length,
    reading: list(stores.reading).filter((x) => x && (x.projectId === id || String(x.id || '').startsWith(`ref:${id}:`))).length,
    proposals: list(stores.proposals).filter((x) => x && (x.panelProjectId === id || x.projectId === id)).length,
    pipelines: list(stores.pipelines).filter((x) => x && x.projectId === id).length,
  };
}

/**
 * The stores after a project is deleted: only that project's own entries go, and
 * only the stores that actually change are returned. A project that is not there
 * changes nothing. With withPapers the project's papers go too, otherwise they
 * stay in the library, unfiled.
 */
export function storesAfterDelete(stores = {}, id, { withPapers = false } = {}) {
  const out = {};
  if (!id) return out;
  const project = stores.project || (Array.isArray(stores.projects) ? stores.projects.find((p) => p && p.id === id) : null) || null;
  const keep = (key, test) => {
    const all = Array.isArray(stores[key]) ? stores[key] : [];
    const next = all.filter((x) => !(x && test(x)));
    if (next.length !== all.length) out[key] = next;
  };
  keep('projects', (p) => p.id === id);
  keep('manuscripts', (m) => m.id === id);
  keep('datasets', (d) => d.projectId === id || (project?.dataId != null && d.id === project.dataId));
  keep('toolWork', (x) => x.projectId === id);
  keep('submissionCopies', (x) => x.projectId === id);
  keep('proposals', (x) => x.panelProjectId === id || x.projectId === id);
  keep('pipelines', (x) => x.projectId === id);
  keep('alerts', (x) => x.kind === 'project-quality-watch' && x.projectId === id);
  keep('reading', (x) => x.projectId === id || String(x.id || '').startsWith(`ref:${id}:`));
  const library = Array.isArray(stores.library) ? stores.library : [];
  const nextLibrary = libraryAfterDelete(library, id, withPapers);
  if (JSON.stringify(nextLibrary) !== JSON.stringify(library)) out.library = nextLibrary;
  return out;
}

/** Keys kept per project (<prefix><id>) that this device still holds for projects that no longer exist. */
export function leftoverKeys(keys = [], liveIds = [], prefixes = []) {
  const alive = new Set((liveIds || []).map(String));
  return (keys || []).filter((k) => typeof k === 'string' && prefixes.some((p) => k.startsWith(p) && !alive.has(k.slice(p.length))));
}
