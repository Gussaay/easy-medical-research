// "Pick from your project" on every tool page (owner, 2026-12-16: "each tool has a
// pick-up button to pick your project file if you need"). The pick lasts for this
// visit (sessionStorage), so a tool opened later without a project starts empty as
// before. A tool opened from a project's guide already has that project; the pick
// only changes which project's paper, references or data file the tool offers.
import { useEffect, useState } from 'react';
import { getStore } from './store.js';

const KEY = 'era:pick';
const EVENT = 'era:pick';

/** The project picked on a tool page this visit, or '' (none picked), or null (never picked). */
export function pickedId() {
  try { const v = sessionStorage.getItem(KEY); return v == null ? null : v; } catch { return null; }
}

/** Pick a project for the tools ('' clears it). */
export function pickProject(id) {
  try { sessionStorage.setItem(KEY, id || ''); } catch { /* storage blocked */ }
  try { window.dispatchEvent(new CustomEvent(EVENT, { detail: id || '' })); } catch { /* no window */ }
}

/** Clear a previous tool pick when entering a different project. */
export function clearPick() {
  try { sessionStorage.removeItem(KEY); } catch { /* storage blocked */ }
  try { window.dispatchEvent(new CustomEvent(EVENT)); } catch { /* no window */ }
}

/** Re-render when the pick changes. */
export function usePick() {
  const [id, setId] = useState(pickedId);
  useEffect(() => {
    const fn = () => setId(pickedId());
    window.addEventListener(EVENT, fn);
    fn();
    return () => window.removeEventListener(EVENT, fn);
  }, []);
  return id;
}

/** What a project can offer a tool: its paper, its references, its data file. */
export function projectOffers(project, { datasets = [], library = [] } = {}) {
  if (!project) return { paper: false, references: false, data: false };
  const paper = Boolean(project.manuscript?.analysis);
  const data = Boolean(project.dataId && (datasets || []).some((d) => d && d.id === project.dataId));
  const references = paper || (library || []).some((p) => p && p.projectId === project.id);
  return { paper, references, data };
}

/** The projects that have something of the kind a tool uses ('paper', 'references', 'data'). */
export function projectsFor(kind, projects = getStore('projects', []) || [], extra = {}) {
  return (projects || []).filter((p) => p && projectOffers(p, extra)[kind]);
}
