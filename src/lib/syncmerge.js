// Pure helpers for keeping a device and the account in step. No Firebase here,
// so they can be tested on their own.

/** Split a long JSON string into pieces small enough for one Firestore document each. */
export function chunk(text, size = 300_000) {
  const parts = [];
  for (let i = 0; i < text.length; i += size) parts.push(text.slice(i, i + size));
  return parts.length ? parts : [''];
}

const stamp = (item) => Number(item?.updatedAt || item?.savedAt || item?.createdAt || 0) || Date.parse(item?.updatedAt || item?.createdAt || '') || 0;

/**
 * The first time a device with its own work links to an account that also
 * has work, keep both: items are matched by id and the newer copy wins.
 * After that first link, the newer whole list wins (so a delete carries over).
 */
export function mergeById(local = [], cloud = []) {
  if (!Array.isArray(local) || !Array.isArray(cloud)) return Array.isArray(cloud) ? cloud : local;
  const out = new Map();
  for (const item of cloud) if (item && item.id != null) out.set(String(item.id), item);
  for (const item of local) {
    if (!item || item.id == null) continue;
    const had = out.get(String(item.id));
    if (!had || stamp(item) >= stamp(had)) out.set(String(item.id), item);
  }
  const order = [...local, ...cloud].map((x) => x && String(x.id)).filter(Boolean);
  return [...new Set(order)].map((id) => out.get(id)).filter(Boolean);
}

/** What to do with one synced value: 'push', 'pull', 'merge' or 'none'. */
export function syncPlan({ localAt = 0, localHasData = false, cloudAt = null }) {
  if (cloudAt == null) return localHasData ? 'push' : 'none';
  if (!localAt) return localHasData ? 'merge' : 'pull';
  if (cloudAt > localAt) return 'pull';
  if (localAt > cloudAt) return 'push';
  return 'none';
}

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
  };
  if (map[code]) return map[code];
  if (/database \(default\) does not exist|not-found/i.test(code + text)) return 'The account database has not been created yet.';
  return text.replace(/^Firebase:\s*/, '').replace(/\s*\(auth\/[^)]+\)\.?$/, '') || 'Something went wrong with your account. Try again.';
}
