// A permanent, account-scoped marker fences out legacy writers. Install the
// accompanying Firestore rules before this client is released.
export const SYNC_PROTOCOL = 2;
export const protocolError = () => Object.assign(new Error('Your account needs the latest sync security rules. Local work is kept; update the app and retry.'), { code: 'sync-upgrade-required' });

export async function ensureCloudProtocol({ F, db, uid, active, timed, writeMs }) {
  const marker = F.doc(db, 'users', uid, 'syncProtocol', 'version');
  active();
  try {
    await timed(F.runTransaction(db, async tx => {
      active();
      const snap = await tx.get(marker);
      if (!snap.exists()) tx.set(marker, { version: SYNC_PROTOCOL });
      else if (snap.data().version !== SYNC_PROTOCOL) throw protocolError();
      active();
    }), writeMs);
  } catch (error) {
    if (String(error?.code).endsWith('permission-denied')) throw protocolError();
    throw error;
  }
  active();
}

export function protocolIO({ F, db, uid, active, timed, readMs, writeMs }) {
  const ref = id => F.doc(db, 'users', uid, 'store', id);
  const permit = F.doc(db, 'users', uid, 'syncProtocol', 'deletion');
  const data = snap => snap.exists() ? snap.data() : null;
  const versioned = value => ({ ...value, protocol: SYNC_PROTOCOL });
  const transact = fn => {
    active();
    return timed(F.runTransaction(db, async tx => {
      active();
      const deletes = [];
      const result = await fn({
        get: async id => data(await tx.get(ref(id))),
        set: (id, value) => { active(); tx.set(ref(id), versioned(value)); },
        delete: id => { active(); deletes.push(id); tx.delete(ref(id)); },
      });
      // Legacy clients send direct deletes, never a fresh atomic permit.
      if (deletes.length) {
        if (deletes.length > 8) throw Error('Delete in smaller groups.');
        tx.set(permit, { at: F.serverTimestamp(), ids: deletes });
      }
      active();
      return result;
    }), writeMs);
  };
  return {
    active,
    read: async id => { active(); return data(await timed(F.getDocFromServer(ref(id)), readMs)); },
    write: async (id, value) => { active(); await timed(F.setDoc(ref(id), versioned(value)), writeMs); },
    remove: id => transact(async tx => { tx.delete(id); }),
    transact,
  };
}
