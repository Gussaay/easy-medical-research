// What happens to a project's papers when the project is deleted. Kept apart
// from projects.js (which reads the browser's storage) so it can be tested alone.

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
