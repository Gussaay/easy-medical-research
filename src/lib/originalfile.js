// The Word file as the author uploaded it, kept beside the editable paper so
// the editor can show its own pages and the download can keep its layout.
//
// The copy for this device is in IndexedDB: a thesis with pictures is too big
// for localStorage. The lasting copy goes where the person keeps their files
// (filehome.js), and another device reads it from there. A copy on this device
// never leaves it.
import { getStore } from './store.js';
import { DEVICE_FILES_KEY, getFileHome, readAccountFile, saveUserFile } from './filehome.js';

const DB = 'easy-research-files';
const STORE = 'originals';

function open() {
  return new Promise((resolve, reject) => {
    const q = indexedDB.open(DB, 1);
    q.onupgradeneeded = () => q.result.createObjectStore(STORE);
    q.onsuccess = () => resolve(q.result);
    q.onerror = () => reject(q.error);
  });
}

async function run(mode, fn) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const q = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(q?.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

const isDocx = (name) => /\.docx$/i.test(String(name || ''));
const listeners = new Set();
const tell = (id) => listeners.forEach((fn) => fn(id));
export function onOriginal(fn) { listeners.add(fn); return () => listeners.delete(fn); }

/** Keep this device's copy of the uploaded file. Another kind of file replaces a kept Word file with nothing. */
export async function keepHere(projectId, name, bytes) {
  try {
    if (isDocx(name)) await run('readwrite', (s) => s.put({ name, bytes, at: Date.now() }, projectId));
    else await run('readwrite', (s) => s.delete(projectId));
  } catch { /* a full or blocked store: the account copy is still there */ }
  tell(projectId);
}

/** The uploaded file, kept on this device and saved in the person's own file home. Throws when the home refuses it. */
export async function keepOriginal(projectId, file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  await keepHere(projectId, file.name, bytes);
  return saveUserFile({ name: file.name, mime: file.type || 'application/octet-stream', bytes });
}

const fromBase64 = (s) => { const raw = atob(s); const out = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i); return out; };

/** The author's Word file for this project, or null: from this device, else from the account. */
export async function getOriginal(projectId, name) {
  if (!isDocx(name)) return null;
  try {
    const here = await run('readonly', (s) => s.get(projectId));
    if (here?.bytes?.length && here.name === name) return here.bytes;
  } catch { /* try the other homes */ }
  const saved = (getStore(DEVICE_FILES_KEY, {}) || {})[name];
  if (saved?.base64) return fromBase64(saved.base64);
  if (getFileHome() !== 'firebase') return null;
  try {
    const bytes = await readAccountFile(name);
    if (bytes?.length) { await run('readwrite', (s) => s.put({ name, bytes, at: Date.now() }, projectId)).catch(() => {}); return bytes; }
  } catch { /* not there, or no connection */ }
  return null;
}

/** When the device's work is cleared for another account, the files go too. */
export async function clearOriginals() {
  try { await run('readwrite', (s) => s.clear()); } catch { /* nothing kept */ }
}
