// Files kept in a project: a download saved here can be opened, shared or attached again from the
// project's page (v1.0.211 report, E17). The list of names is in the store under 'projectFiles';
// the files themselves are in the browser's own database on this device. They are not sent to the
// account, and the page says so.
import { getStore, setStore, uid } from './store.js';
import { clearExportRetries, removeProjectExports } from './exportActivity.js';

export const FILES_KEY = 'projectFiles';
const DB = 'era-files';
const KEEP = 40;

let opened = null;
function db() {
  if (!opened) {
    opened = new Promise((resolve, reject) => {
      if (!globalThis.indexedDB) { reject(new Error('This browser cannot keep files.')); return; }
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('files');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    opened.catch(() => { opened = null; });
  }
  return opened;
}
async function act(mode, fn) {
  const base = await db();
  return new Promise((resolve, reject) => {
    const tx = base.transaction('files', mode);
    const req = fn(tx.objectStore('files'));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('There is no room left on this device.'));
  });
}

/** The files of one project, the newest first. Pure. */
export const filesOf = (all, projectId) => (Array.isArray(all) ? all : []).filter((x) => x && x.projectId === projectId).sort((a, b) => (b.at || 0) - (a.at || 0));
/** The list with one more file. The same name in the same project is the new version of it. Pure: { list, gone: [ids whose file goes] }. */
export function withFile(all, entry, keep = KEEP) {
  const list = Array.isArray(all) ? all : [];
  const others = list.filter((x) => x && x.projectId !== entry.projectId);
  const mine = [entry, ...filesOf(list, entry.projectId).filter((x) => x.name !== entry.name || (entry.preserveVersion && (x.version !== entry.version || x.artifact !== entry.artifact)))];
  const kept = mine.slice(0, keep);
  const next = [...kept, ...others];
  return { list: next, gone: list.filter((x) => x && !next.some((y) => y.id === x.id)).map((x) => x.id) };
}
export const sizeOf = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((bytes || 0) / 1024))} KB`);

const owner = () => getStore('account', null)?.uid || '';
const scopeOk = (projectId, expectedOwner) => owner() === expectedOwner && (getStore('projects', []) || []).some(p => p?.id === projectId);
export async function keepFile(projectId, blob, name, { version = '', artifact = '', preserveVersion = false, expectedOwner = owner() } = {}) {
  if (!scopeOk(projectId, expectedOwner)) throw new Error('The account or project changed. The file was not kept.');
  const entry = { id: uid(), projectId, owner: expectedOwner, name, type: blob.type || '', size: blob.size || 0, at: Date.now(), version, artifact, preserveVersion };
  await act('readwrite', (s) => s.put(blob, entry.id));
  if (!scopeOk(projectId, expectedOwner)) {
    await act('readwrite', s => s.delete(entry.id)).catch(() => {});
    throw new Error('The account or project changed. The file was not kept.');
  }
  const { list, gone } = withFile(getStore(FILES_KEY, []), entry);
  setStore(FILES_KEY, list);
  for (const id of gone) await act('readwrite', (s) => s.delete(id)).catch(() => {});
  return entry;
}
export async function fileBlob(id) {
  const expectedOwner = owner();
  const entry = (getStore(FILES_KEY, []) || []).find(x => x?.id === id);
  if (!entry || (entry.owner != null && entry.owner !== expectedOwner) || !scopeOk(entry.projectId, expectedOwner)) return null;
  const blob = await act('readonly', (s) => s.get(id));
  if (!scopeOk(entry.projectId, expectedOwner)) return null;
  return blob;
}
export async function dropFile(id) {
  setStore(FILES_KEY, (getStore(FILES_KEY, []) || []).filter((x) => x?.id !== id));
  await act('readwrite', (s) => s.delete(id)).catch(() => {});
}
/** When a project is deleted, its files go with it. */
export function dropProjectFiles(projectId) {
  removeProjectExports(projectId);
  const mine = filesOf(getStore(FILES_KEY, []), projectId);
  if (!mine.length) return;
  setStore(FILES_KEY, (getStore(FILES_KEY, []) || []).filter((x) => x?.projectId !== projectId));
  for (const x of mine) act('readwrite', (s) => s.delete(x.id)).catch(() => {});
}
/** When another account uses this device. */
export const clearProjectFiles = () => { clearExportRetries(); if (globalThis.indexedDB) act('readwrite', (s) => s.clear()).catch(() => {}); };

// ---------- the offer after a download ----------

const waiting = new Set();
/** Hear every file that was just saved to the device: fn({ blob, name }). */
export function onSaved(fn) { waiting.add(fn); return () => waiting.delete(fn); }
export function tellSaved(blob, name, scope = {}) { for (const fn of waiting) { try { fn({ blob, name, projectId: scope.projectId, owner: scope.owner }); } catch { /* the download itself is done */ } } }
