// Local, owner-scoped ledger of actual exports. No network or paid inference.
// Never claims a web download finished: only the browser's handoff is observable.
import { getStore, setStore, uid, onStoreChange } from './store.js';
import { explicitScope } from './projectscope.js';

export const EXPORT_KEY = 'exportActivity';
const MAX = 100;
const ACTIVE = new Set(['requested', 'generating', 'writing']);
const live = new Set();
const cancelled = new Set();
const owner = () => getStore('account', null)?.uid || '';
const projectExists = id => !id || (getStore('projects', []) || []).some(p => p?.id === id);
const list = () => getStore(EXPORT_KEY, []) || [];
const safe = v => String(v || '').slice(0, 240);

// Read a HashRouter path at the instant the user starts work; null is standalone.
// Generic downloads without a project link stay standalone; a previous active
// project is not proof that this export belongs to it.
export function exportScope(projectId, { pathname, search } = {}) {
  if (projectId === undefined) {
    const hash = typeof window !== 'undefined' ? window.location.hash : '';
    const [path, query] = hash.replace(/^#/, '').split('?');
    const explicit = explicitScope(pathname ?? path, search ?? query ?? '');
    projectId = explicit ? explicit.id : null;
  }
  if (projectId && !projectExists(projectId)) throw new Error('This project is no longer available.');
  return { owner: owner(), projectId: projectId || null };
}

export function checkExportScope(scope) {
  if (!scope || owner() !== scope.owner || !projectExists(scope.projectId)) {
    throw new Error('The account or project changed. The export was stopped.');
  }
  return scope;
}

export function exportRows(all, projectId, accountUid, active = live, { allProjects = false, projects = getStore('projects', []) || [] } = {}) {
  const ids = new Set(projects.map(p => p?.id).filter(Boolean));
  return (Array.isArray(all) ? all : []).filter(r => r && r.owner === accountUid && (allProjects ? !r.projectId || ids.has(r.projectId) : r.projectId === (projectId || null)))
    .map(r => ACTIVE.has(r.status) && !active.has(r.id)
      ? { ...r, status: 'interrupted', error: 'The previous session ended before this export finished. Start it again from the document.' }
      : r)
    .sort((a, b) => b.at - a.at);
}

export function beginExport(filename, scope, { artifact = '', version = '', retryOf = '' } = {}) {
  checkExportScope(scope);
  const row = { id: uid(), owner:scope.owner, projectId:scope.projectId, name: safe(filename), artifact: safe(artifact), version: safe(version), retryOf: safe(retryOf), at: Date.now(), status: 'requested' };
  live.add(row.id);
  setStore(EXPORT_KEY, [row, ...list()].slice(0, MAX));
  return row;
}

export function updateExport(row, patch) {
  if (owner() !== row.owner || !projectExists(row.projectId)) return false;
  if (!list().some(r => r.id === row.id && r.owner === row.owner)) return false;
  setStore(EXPORT_KEY, list().map(r => r.id === row.id && r.owner === row.owner ? { ...r, ...patch, updatedAt: Date.now() } : r));
  return true;
}

export function endExport(row, patch) {
  live.delete(row.id);
  cancelled.delete(row.id);
  updateExport(row, patch);
}


// Cancellation is supported before device writing begins. The producer may need
// to finish its current computation, but a cancelled export never reaches disk.
export function cancelExport(row) {
  checkExportScope(row);
  const current = list().find(x=>x.id===row.id&&x.owner===row.owner);
  if (!current || !live.has(row.id) || !['requested','generating'].includes(current.status)) return false;
  cancelled.add(row.id);
  updateExport(row,{status:'cancelled',error:'Cancelled before writing the file.'});
  return true;
}
export function ensureNotCancelled(row) {
  if (cancelled.has(row.id)) {
    const err = new Error('Cancelled before writing the file.');
    err.name = 'AbortError';
    throw err;
  }
}

// Retrying an interrupted/failed operation safely is possible only for the current
// session's exact producer. Persist metadata, never closures or failed blob copies.
const retries = new Map();
export function rememberRetry(row, retry) {
  if (owner() !== row.owner || !projectExists(row.projectId)) return;
  retries.set(row.id, { row, retry });
  while (retries.size > 12) retries.delete(retries.keys().next().value);
}
export function retryAvailable(row) {
  const x = retries.get(row.id);
  return Boolean(x && x.row.owner === owner() && projectExists(x.row.projectId));
}
export async function retryExport(row) {
  if (!retryAvailable(row)) throw new Error('This export cannot be resumed here. Start it again from the document.');
  checkExportScope(row);
  return retries.get(row.id).retry();
}
export function forgetRetry(row) { retries.delete(row.id); }
export const clearExportRetries = () => retries.clear();
export function removeProjectExports(projectId) {
  setStore(EXPORT_KEY, list().filter(r => r.projectId !== projectId));
  for (const [id, x] of retries) if (x.row.projectId === projectId) retries.delete(id);
}
onStoreChange((key, value, _meta, before) => { if (key === 'account' && before?.uid !== value?.uid) clearExportRetries(); });
