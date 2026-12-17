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

/** Keys kept per project (<prefix><id>) that this device still holds for projects that no longer exist. */
export function leftoverKeys(keys = [], liveIds = [], prefixes = []) {
  const alive = new Set((liveIds || []).map(String));
  return (keys || []).filter((k) => typeof k === 'string' && prefixes.some((p) => k.startsWith(p) && !alive.has(k.slice(p.length))));
}
