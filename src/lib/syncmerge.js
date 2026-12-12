// Pure helpers for keeping a device and the account in step. No Firebase here,
// so they can be tested on their own.

/** Split a long JSON string into pieces small enough for one Firestore document each. */
export function chunk(text, size = 300_000) {
  const parts = [];
  let i = 0;
  while (i < text.length) {
    let end = Math.min(i + size, text.length);
    // Never cut an emoji or other two-part character in half: the account would store a broken one.
    const code = text.charCodeAt(end - 1);
    if (end < text.length && code >= 0xd800 && code <= 0xdbff) end -= 1;
    parts.push(text.slice(i, end));
    i = end;
  }
  return parts.length ? parts : [''];
}

const stamp = (item) => Number(item?.updatedAt || item?.updated || item?.savedAt || item?.createdAt || 0)
  || Date.parse(item?.updatedAt || item?.createdAt || '') || 0;

/** A short fingerprint of a value, to tell whether an item changed since both sides last agreed. */
export function hashOf(value) {
  const text = JSON.stringify(value ?? null);
  let h = 5381;
  for (let i = 0; i < text.length; i += 1) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** Fingerprints of a list's items by id, as both sides last agreed on them. */
export function sigOf(value) {
  return Array.isArray(value)
    ? Object.fromEntries(value.filter((x) => x && x.id != null).map((x) => [String(x.id), hashOf(x)]))
    : null;
}

/** The ids in a synced list, as strings (used to tell a delete from a new item). */
export function idsOf(value) {
  return Array.isArray(value) ? value.filter((x) => x && x.id != null).map((x) => String(x.id)) : [];
}

/**
 * Keep the work of two devices that both changed the same list. Items are
 * matched by id and the newer copy wins. With `baseIds` (the ids both sides
 * last agreed on) a delete on either side carries over: an item that was there
 * before but is now missing on one side was deleted, not added. Without it
 * (the first time a device links to the account) nothing is dropped. With
 * `baseSig` (each item's fingerprint at that moment) an item changed on only
 * one side keeps that change even when neither copy carries an edit time.
 * A value that is not a list (a text, a settings object) keeps this device's copy.
 */
export function mergeById(local = [], cloud = [], baseIds = null, baseSig = null) {
  if (!Array.isArray(local) || !Array.isArray(cloud)) {
    if (local == null || local === '') return cloud;
    return Array.isArray(cloud) && !Array.isArray(local) ? cloud : local;
  }
  const base = Array.isArray(baseIds) ? new Set(baseIds.map(String)) : null;
  const localIds = new Set(idsOf(local));
  const cloudIds = new Set(idsOf(cloud));
  const out = new Map();
  for (const item of cloud) {
    if (!item || item.id == null) continue;
    const id = String(item.id);
    if (base && base.has(id) && !localIds.has(id)) continue; // deleted on this device
    out.set(id, item);
  }
  for (const item of local) {
    if (!item || item.id == null) continue;
    const id = String(item.id);
    if (base && base.has(id) && !cloudIds.has(id)) continue; // deleted on the other device
    const had = out.get(id);
    if (!had) { out.set(id, item); continue; }
    // Both sides have it. If only one side changed it since they last agreed, that side wins;
    // otherwise the newer stamp does (this device on a tie).
    const was = baseSig && baseSig[id];
    const mineChanged = was ? hashOf(item) !== was : true;
    const theirsChanged = was ? hashOf(had) !== was : true;
    if (mineChanged && !theirsChanged) out.set(id, item);
    else if (theirsChanged && !mineChanged) { /* keep theirs */ } else if (stamp(item) >= stamp(had)) out.set(id, item);
  }
  const order = [...local, ...cloud].map((x) => x && x.id != null && String(x.id)).filter(Boolean);
  return [...new Set(order)].map((id) => out.get(id)).filter(Boolean);
}

/**
 * What to do with one synced value: 'push', 'pull', 'merge' or 'none'.
 * baseAt is the account copy's stamp this device last saw or wrote; dirty
 * means this device changed the value since. Stamps are only compared for
 * equality, so a phone with a wrong clock cannot make the other side lose work.
 */
export function syncPlan({ dirty = false, localHasData = false, cloudAt = null, baseAt = null }) {
  if (cloudAt == null) return localHasData || dirty ? 'push' : 'none';
  if (baseAt == null) return localHasData ? 'merge' : 'pull';
  if (cloudAt === baseAt) return dirty ? 'push' : 'none';
  return dirty ? 'merge' : 'pull';
}

/** Where piece i of a value saved at `at` lives. Each save uses new names, so a reader never mixes two saves. */
export const pieceId = (key, at, i) => `${key}~${at}~${i}`;

/** Whether a stored value has anything worth saving. */
export const hasData = (value) => (Array.isArray(value) ? value.length > 0
  : value && typeof value === 'object' ? Object.keys(value).length > 0 : Boolean(value));

export const KEY_FIELDS = ['geminiKey', 'groqKey', 'groqModel', 'aiProvider'];

/** Only the AI key fields of the settings, without empty ones. */
export function keyFields(settings = {}) {
  return Object.fromEntries(KEY_FIELDS.filter((k) => settings[k]).map((k) => [k, settings[k]]));
}

/** Short, kind words for the error codes Firebase sends back. */
export function cloudMessage(error) {
  const code = String(error?.code || '').replace(/^firestore\//, '');
  const text = String(error?.message || '');
  const map = {
    'auth/configuration-not-found': 'Sign-in is not switched on for this app yet.',
    'auth/operation-not-allowed': 'This way of signing in is not switched on for this app yet.',
    'auth/invalid-credential': 'That email and password do not match an account.',
    'auth/wrong-password': 'That email and password do not match an account.',
    'auth/user-not-found': 'That email and password do not match an account.',
    'auth/invalid-login-credentials': 'That email and password do not match an account.',
    'auth/email-already-in-use': 'There is already an account with this email. Sign in instead.',
    'auth/weak-password': 'Use a password of at least 6 characters.',
    'auth/invalid-email': 'Check the email address.',
    'auth/missing-password': 'Type your password.',
    'auth/network-request-failed': 'No connection. Try again when you are online.',
    'auth/too-many-requests': 'Too many tries. Wait a few minutes, then try again.',
    'auth/popup-blocked': 'The browser blocked the Google window. Allow pop-ups, or use email.',
    'auth/popup-closed-by-user': 'The Google window was closed before signing in.',
    'auth/cancelled-popup-request': 'The Google window was closed before signing in.',
    'auth/unauthorized-domain': 'Google sign-in works on the app’s own site, easy-medical-research.web.app. Use email here.',
    'auth/user-disabled': 'This account has been switched off.',
    'permission-denied': 'The account database refused this. Its security rules may not be set yet.',
    unavailable: 'No connection to your account right now. Your work is safe on this device.',
    'deadline-exceeded': 'No connection to your account right now. Your work is safe on this device.',
  };
  if (map[code]) return map[code];
  if (/database \(default\) does not exist|not-found/i.test(code + text)) return 'The account database has not been created yet.';
  return text.replace(/^Firebase:\s*/, '').replace(/\s*\(auth\/[^)]+\)\.?$/, '') || 'Something went wrong with your account. Try again.';
}
