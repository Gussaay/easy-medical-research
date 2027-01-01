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
    else if (theirsChanged && !mineChanged) { /* keep theirs */ } else {
      const [win, lose] = stamp(item) >= stamp(had) ? [item, had] : [had, item];
      out.set(id, keepNewerDoc(win, lose));
    }
  }
  const order = [...local, ...cloud].map((x) => x && x.id != null && String(x.id)).filter(Boolean);
  return [...new Set(order)].map((id) => out.get(id)).filter(Boolean);
}

/**
 * The ids both sides agreed on, for lists that hold a person's own work, are used as the sign of
 * a delete only where a delete was noted. A project that is missing from one side with no note
 * was lost by an older or a half save, and stays (developer report, 25 Dec 2026).
 */
export const KEPT_LISTS = ['projects', 'manuscripts', 'proposals', 'datasets', 'library', 'reading', 'pipelines', 'figures', 'watches', 'alerts', 'toolWork'];
const keptList = key => KEPT_LISTS.includes(key) || String(key).startsWith('projectMemory:');
export const deletedIds = (key, ids, gone = {}) => (keptList(key) && Array.isArray(ids) ? ids.filter((id) => gone[String(id)]) : ids);
/** Ids that should be in a list and are not, with no delete noted for them. */
export const lostIds = (key, ids, value, gone = {}) => (keptList(key) && Array.isArray(ids) && Array.isArray(value)
  ? ids.map(String).filter((id) => !gone[id] && !idsOf(value).includes(id)) : []);

/**
 * A paper's entry holds the document and things that change without it (the
 * review's progress). The newer entry wins, but the document, its history and
 * its step record come from the side whose document changed last, so a device
 * with an old copy that only saved review progress never puts that old copy
 * back over newer edits (owner's test on 1.0.65: 14 tracked changes became 61).
 */
export function keepNewerDoc(win, lose) {
  if (!win || !lose || !('doc' in win || 'doc' in lose)) return win;
  if (Number(lose.docAt || 0) > Number(win.docAt || 0)) {
    return { ...win, doc: lose.doc, history: lose.history, log: lose.log, docAt: lose.docAt };
  }
  return win;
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

// ---------- deletes that stay deleted ----------
// A device running an older build (or one that synced before deletes were
// tracked) can send back a list that still holds an item deleted elsewhere.
// Each delete is kept as a dated note, { key: { id: time } }, in its own
// account document that older builds never touch, so the item is dropped
// again wherever it reappears (owner's retest, 2026-12-16).

export const GONE_DAYS = 120;
const GONE_CAP = 1500;
const GONE_CHARS = 280_000; // the account keeps at most 300,000 characters per document

const someIds = (list) => (Array.isArray(list) ? list : [])
  .map((x) => (typeof x === 'string' ? x : x && x.id != null ? String(x.id) : null))
  .filter((x) => x != null);

/** The ids that were in `prev` and are missing from `next` (each a list of items or of ids). */
export function removedIds(prev = [], next = []) {
  const now = new Set(someIds(next));
  return [...new Set(someIds(prev))].filter((id) => !now.has(id));
}

/** Two sets of delete notes as one, keeping the later time; old notes and overflow are dropped. */
export function unionGone(a = {}, b = {}, now = Date.now()) {
  const out = {};
  const oldest = now - GONE_DAYS * 86_400_000;
  for (const src of [a || {}, b || {}]) {
    for (const [key, ids] of Object.entries(src)) {
      if (!ids || typeof ids !== 'object') continue;
      out[key] = out[key] || {};
      for (const [id, t] of Object.entries(ids)) {
        const at = Number(t) || 0;
        if (at >= oldest && at > (out[key][id] || 0)) out[key][id] = at;
      }
    }
  }
  for (const key of Object.keys(out)) {
    const list = Object.entries(out[key]).sort((x, y) => y[1] - x[1]).slice(0, GONE_CAP);
    out[key] = Object.fromEntries(list);
    if (!list.length) delete out[key];
  }
  // Too long for one document: forget the oldest quarter of each list until it fits.
  while (JSON.stringify(out).length > GONE_CHARS) {
    for (const key of Object.keys(out)) {
      const list = Object.entries(out[key]).sort((x, y) => y[1] - x[1]);
      out[key] = Object.fromEntries(list.slice(0, Math.floor(list.length * 0.75)));
    }
  }
  return out;
}

/**
 * A list without the items deleted elsewhere. An item kept or saved again after
 * its delete (a newer edit time) stays, and its delete note is no longer needed.
 * Returns { value, dropped, revived }.
 */
/** How far ahead of this device's clock an edit time may be and still count. */
const FUTURE_SLACK = 5 * 60_000;

export function applyGone(value, notes = {}, now = Date.now()) {
  if (!Array.isArray(value) || !notes || !Object.keys(notes).length) return { value, dropped: 0, revived: [] };
  const revived = [];
  let dropped = 0;
  const out = value.filter((item) => {
    if (!item || item.id == null) return true;
    const at = notes[String(item.id)];
    if (!at) return true;
    // An edit time in the future comes from a device whose clock runs ahead: it cannot show that
    // the item was saved again after the delete, so the delete holds (review 1.0.55, deletes coming back).
    const t = stamp(item);
    if (t > at && t <= now + FUTURE_SLACK) { revived.push(String(item.id)); return true; }
    dropped += 1;
    return false;
  });
  return { value: dropped ? out : value, dropped, revived };
}
