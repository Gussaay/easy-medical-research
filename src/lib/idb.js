// IndexedDB backup of the library: survives localStorage clearing,
// works offline on weak connections. Backup/restore, not primary store.
const DB_NAME = 'easy-research';
const STORE = 'backup';

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function backupLibrary(library, owner = '') {
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(
        { library, owner, savedAt: Date.now() }, 'library',
      );
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  } catch { /* backup is best-effort */ }
}

export async function restoreLibrary() {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const request = db.transaction(STORE).objectStore(STORE).get('library');
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
  } catch {
    return null;
  }
}

/** Remove the backup, when the device's work is cleared for another account. */
export async function clearLibraryBackup() {
  try {
    const db = await openDb();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete('library');
      tx.oncomplete = resolve;
      tx.onerror = resolve;
    });
  } catch { /* nothing to clear */ }
}
