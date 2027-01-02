// "Delete my account" (Settings), which Google Play requires of any app that
// lets people create an account. Deletes the account and everything stored
// under it: the synced projects, library and papers (users/{uid} with all its
// sub-collections), uploaded files (Storage users/{uid}/), service requests
// and their messages, bug reports, the sign-up funnel, AI call logs and the
// per-person AI usage counters, then the sign-in itself.
// Kept: nothing that names the person. Day totals (aiUsage/{day}) are counts
// only.
import { HttpsError } from 'firebase-functions/v2/https';
import { getAuth } from 'firebase-admin/auth';
import { getStorage } from 'firebase-admin/storage';

const BUCKET = 'easy-medical-research.firebasestorage.app';
// Deleting needs a fresh sign-in, so a phone left signed in cannot be used
// to wipe someone's work.
export const RECENT_SIGN_IN_SECONDS = 30 * 60;

export function signedInRecently(authTime, nowSeconds = Math.floor(Date.now() / 1000)) {
  return Number.isFinite(authTime) && nowSeconds - authTime <= RECENT_SIGN_IN_SECONDS;
}

async function deleteWhere(db, collection, field, uid) {
  let n = 0;
  for (;;) {
    const snap = await db.collection(collection).where(field, '==', uid).limit(200).get();
    if (snap.empty) return n;
    for (const d of snap.docs) { await db.recursiveDelete(d.ref); n += 1; }
  }
}

export async function deleteMyAccount(db, request) {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.');
  if (request.data?.confirm !== 'DELETE') throw new HttpsError('invalid-argument', 'Type DELETE to confirm.');
  if (!signedInRecently(Number(request.auth.token?.auth_time))) {
    throw new HttpsError('failed-precondition', 'recent-sign-in');
  }
  const owner = await db.doc('config/owner').get();
  if (owner.exists && owner.data()?.uid === uid) {
    throw new HttpsError('failed-precondition', 'owner');
  }

  const counts = {};
  await db.recursiveDelete(db.doc(`users/${uid}`));
  for (const path of [`funnel/${uid}`, `aiCalls/${uid}`, `companionRequests/${uid}`, `companionEntitlements/${uid}`]) {
    await db.recursiveDelete(db.doc(path));
  }
  counts.serviceRequests = await deleteWhere(db, 'serviceRequests', 'uid', uid);
  counts.bugReports = await deleteWhere(db, 'bugReports', 'uid', uid);
  counts.reviewShares = await deleteWhere(db, 'reviewShares', 'ownerUid', uid);
  await db.recursiveDelete(db.doc(`reviewShareOwners/${uid}`));
  const days = await db.collection('aiUsage').listDocuments();
  for (let i = 0; i < days.length; i += 400) {
    const batch = db.batch();
    for (const d of days.slice(i, i + 400)) batch.delete(d.collection('users').doc(uid));
    await batch.commit();
  }
  try {
    await getStorage().bucket(BUCKET).deleteFiles({ prefix: `users/${uid}/` });
  } catch (e) {
    // No files is not an error; anything else is, so the account is kept
    // and the person can try again rather than lose the sign-in with files left.
    if (Number(e?.code) !== 404) throw new HttpsError('internal', 'The uploaded files could not be deleted. Try again.');
  }
  await getAuth().deleteUser(uid);
  return { deleted: true, counts };
}
