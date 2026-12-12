// The person's account: Firebase sign-in, their profile and role, and
// keeping their AI keys, projects and library in step across devices.
// The app needs an account: Firebase starts on every launch, and App.jsx
// shows the sign-in page until it knows who is here. Someone who signed in
// before gets straight in, even offline, from the account kept on the device.
//
// Where things live in Firestore:
//   users/{uid}                 profile: email, name, role, status, usage
//   users/{uid}/private/keys    the person's own AI keys (only they can read it)
//   users/{uid}/store/{key}     their projects and library, in pieces
//   config/permissions          the role × permission table (super users edit it)
//   config/limits               free vs paid limits: mode and numbers (super users edit it)
//   funnel/{uid}                the shape of each project's progress, for Admin > Drop-off
import { clearStore, getStore, onStoreChange, setStore } from './store.js';
import { firebaseApp } from './firebase.js';
import { KEY_FIELDS, chunk, cloudMessage, keyFields, mergeById, syncPlan } from './syncmerge.js';
import { permissionsFor } from './permissions.js';
import { funnelSummary } from './funnel.js';
import { METERS } from './limits.js';

export const SYNCED = ['projects', 'library', 'manuscripts', 'reading', 'pipelines'];

let ctx = null;
let started = null;
let unwatch = null;
const timers = {};

async function fb() {
  if (ctx) return ctx;
  const [A, F] = await Promise.all([import('firebase/auth'), import('firebase/firestore')]);
  const app = firebaseApp();
  let auth;
  try {
    auth = A.initializeAuth(app, { persistence: [A.indexedDBLocalPersistence, A.browserLocalPersistence] });
  } catch {
    auth = A.getAuth(app);
  }
  ctx = { A, F, auth, db: F.getFirestore(app) };
  return ctx;
}

const status = (change) => setStore('cloud', { ...getStore('cloud', {}), ...change });
const can = (perm) => permissionsFor(getStore('account', null), getStore('permTable', null))[perm];

/** Start listening for the signed-in person. Safe to call many times. */
export function startCloud() {
  if (!started) {
    started = (async () => {
      status({ state: 'loading', error: '', authChecked: false });
      try {
        const { A, auth } = await fb();
        A.onAuthStateChanged(auth, (user) => {
          if (!user) setStore('account', null);
          status({ authChecked: true });
          onUser(user).catch((e) => status({ error: cloudMessage(e) }));
        });
      } catch (e) {
        status({ state: 'off', error: cloudMessage(e), authChecked: true });
      }
    })();
  }
  return started;
}

/** Called once on start-up: the app cannot be used without an account. */
export function resumeCloud() {
  startCloud();
}

async function onUser(user) {
  if (unwatch) { unwatch(); unwatch = null; }
  if (!user) {
    setStore('account', null);
    status({ state: 'signed-out', rulesOpen: null, lastSync: null });
    return;
  }
  const basic = { uid: user.uid, email: user.email || '', name: user.displayName || (user.email || '').split('@')[0] };
  setStore('account', { ...(getStore('account', null) || {}), ...basic });
  status({ state: 'signed-in', error: '' });
  try {
    await loadProfile(user);
    await loadPermissionTable();
    await loadLimits();
    lastMeters = getStore('meters', {});
    pushFunnel();
    if (!can('cloudSync')) { status({ note: 'Saving to the account is off for this account.' }); return; }
    const open = await rulesLookOpen();
    status({ rulesOpen: open });
    if (open !== false) {
      status({ error: open ? 'Your keys and projects were not saved to the account, because its database is open to anyone. Apply the security rules first.' : 'Could not check the account’s security, so nothing was saved there yet.' });
      return;
    }
    await syncKeys();
    for (const key of SYNCED) await syncValue(key);
    status({ lastSync: Date.now(), error: '' });
    unwatch = onStoreChange(localChange);
  } catch (e) {
    status({ error: cloudMessage(e) });
  }
}

/** Where this copy of the app runs, so the admin page can see who is on an old phone build. */
export function deviceInfo() {
  const native = typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.();
  const v = import.meta.env?.VITE_APP_VERSION || '';
  const build = import.meta.env?.VITE_BUILD || '';
  return { platform: native ? 'android' : 'web', appVersion: build ? `${v || '0'} (${build})` : v };
}

async function loadProfile(user) {
  const { F, db } = await fb();
  const ref = F.doc(db, 'users', user.uid);
  const snap = await F.getDoc(ref);
  if (!snap.exists()) {
    const profile = {
      email: user.email || '', name: user.displayName || '', role: 'user', status: 'active',
      createdAt: F.serverTimestamp(), lastSeen: F.serverTimestamp(), usage: { aiCalls: 0 }, ...deviceInfo(),
    };
    await F.setDoc(ref, profile);
    setStore('account', { ...getStore('account', {}), role: 'user', status: 'active', permissions: null });
    return;
  }
  const d = snap.data();
  setStore('account', {
    ...getStore('account', {}), role: d.role || 'user', status: d.status || 'active',
    name: d.name || getStore('account', {}).name, permissions: d.permissions || null,
  });
  F.updateDoc(ref, { lastSeen: F.serverTimestamp(), ...deviceInfo() }).catch(() => {});
}

async function loadPermissionTable() {
  const { F, db } = await fb();
  try {
    const snap = await F.getDoc(F.doc(db, 'config', 'permissions'));
    setStore('permTable', snap.exists() ? snap.data().roles || null : null);
  } catch { /* the defaults in permissions.js stand */ }
}

async function loadLimits() {
  const { F, db } = await fb();
  try {
    const snap = await F.getDoc(F.doc(db, 'config', 'limits'));
    setStore('limitsConfig', snap.exists() ? { mode: snap.data().mode, free: snap.data().free || {} } : null);
  } catch { /* the defaults in limits.js stand */ }
}

/** The owner's limits: mode (off, preview, on) and the free numbers. */
export async function saveLimits(config) {
  const { F, db } = await fb();
  try {
    await F.setDoc(F.doc(db, 'config', 'limits'), { mode: config.mode, free: config.free, at: F.serverTimestamp(), by: getStore('account', {}).email || '' });
    setStore('limitsConfig', { mode: config.mode, free: config.free });
  } catch (e) { throw new Error(cloudMessage(e)); }
}

/** Keeps the shape of this account's project progress (no titles or text) for the drop-off table. */
async function pushFunnel() {
  if (getStore('analyticsOff', false)) return;
  const uid = getStore('account', null)?.uid;
  if (!uid) return;
  const { F, db } = await fb();
  try {
    await F.setDoc(F.doc(db, 'funnel', uid), { projects: funnelSummary(getStore('projects', []) || []), at: F.serverTimestamp() });
  } catch { /* the drop-off table is a nice-to-have */ }
}

/** Every account's progress record, for Admin > Drop-off. */
export async function listFunnels() {
  const { F, db } = await fb();
  try {
    const snap = await F.getDocs(F.collection(db, 'funnel'));
    return snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
  } catch (e) { throw new Error(cloudMessage(e)); }
}

let lastMeters = null;
/** Adds each new use of a free check to the profile's usage, for the Usage tab. */
async function countMeters(value) {
  const before = lastMeters || {};
  lastMeters = value || {};
  const bumps = {};
  for (const m of METERS) {
    const now = value?.[m.id];
    const old = before[m.id];
    if (!now) continue;
    const added = old && old.period === now.period ? (now.count || 0) - (old.count || 0) : now.count || 0;
    if (added > 0) bumps[m.id] = added;
  }
  if (!Object.keys(bumps).length) return;
  try {
    const { F, db } = await fb();
    await F.updateDoc(F.doc(db, 'users', getStore('account', {}).uid),
      Object.fromEntries(Object.entries(bumps).map(([id, n]) => [`usage.${id}`, F.increment(n)])));
  } catch { /* usage counts are a nice-to-have */ }
}

/**
 * A safety check before anything private is written: try to read a place no
 * one should be able to read. If the read works, the database is open to
 * everyone (for example still in "test mode"), so nothing is saved there.
 * true = open, false = closed as it should be, null = could not tell.
 */
export async function rulesLookOpen() {
  const { F, db } = await fb();
  try {
    await F.getDoc(F.doc(db, 'users', 'zz-safety-check', 'private', 'keys'));
    return true;
  } catch (e) {
    return String(e?.code || '').includes('permission-denied') ? false : null;
  }
}

// ---------- keys ----------

async function syncKeys() {
  const { F, db } = await fb();
  const uid = getStore('account', {}).uid;
  const ref = F.doc(db, 'users', uid, 'private', 'keys');
  const snap = await F.getDoc(ref);
  const local = keyFields(getStore('settings', {}));
  const localAt = getStore('keysAt', 0);
  const cloud = snap.exists() ? snap.data() : null;
  if (cloud && ((cloud.at || 0) > localAt || !Object.keys(local).length)) {
    const settings = { ...getStore('settings', {}) };
    for (const k of KEY_FIELDS) { if (cloud[k]) settings[k] = cloud[k]; else delete settings[k]; }
    setStore('settings', settings, { fromCloud: true });
    setStore('keysAt', cloud.at || Date.now(), { fromCloud: true });
  } else if (Object.keys(local).length && (!cloud || localAt > (cloud.at || 0))) {
    await pushKeys();
  }
}

async function pushKeys() {
  const { F, db } = await fb();
  const uid = getStore('account', {}).uid;
  const at = getStore('keysAt', 0) || Date.now();
  const fields = keyFields(getStore('settings', {}));
  await F.setDoc(F.doc(db, 'users', uid, 'private', 'keys'), { ...Object.fromEntries(KEY_FIELDS.map((k) => [k, fields[k] || ''])), at });
}

// ---------- projects and library ----------

async function readValue(key) {
  const { F, db } = await fb();
  const uid = getStore('account', {}).uid;
  const meta = await F.getDoc(F.doc(db, 'users', uid, 'store', key));
  if (!meta.exists()) return { at: null };
  const { at, parts = 1 } = meta.data();
  const pieces = await Promise.all(Array.from({ length: parts }, (_, i) => F.getDoc(F.doc(db, 'users', uid, 'store', `${key}~${i}`))));
  const text = pieces.map((p) => (p.exists() ? p.data().data : '')).join('');
  return { at, value: text ? JSON.parse(text) : null };
}

async function writeValue(key) {
  const { F, db } = await fb();
  const uid = getStore('account', {}).uid;
  const at = getStore('syncAt', {})[key] || Date.now();
  const parts = chunk(JSON.stringify(getStore(key, []) ?? []));
  const metaRef = F.doc(db, 'users', uid, 'store', key);
  const old = await F.getDoc(metaRef);
  const oldParts = old.exists() ? old.data().parts || 1 : 0;
  // Pieces first, then the note that says how many there are: a half-done
  // save never leaves the account pointing at pieces that are not there.
  for (let i = 0; i < parts.length; i += 1) {
    await F.setDoc(F.doc(db, 'users', uid, 'store', `${key}~${i}`), { data: parts[i] });
  }
  await F.setDoc(metaRef, { at, parts: parts.length });
  for (let i = parts.length; i < oldParts; i += 1) {
    F.deleteDoc(F.doc(db, 'users', uid, 'store', `${key}~${i}`)).catch(() => {});
  }
}

const stampLocal = (key, at = Date.now()) => setStore('syncAt', { ...getStore('syncAt', {}), [key]: at }, { fromCloud: true });

async function syncValue(key) {
  const local = getStore(key, []);
  const localHasData = Array.isArray(local) ? local.length > 0 : Boolean(local);
  const cloud = await readValue(key);
  const plan = syncPlan({ localAt: getStore('syncAt', {})[key] || 0, localHasData, cloudAt: cloud.at });
  if (plan === 'pull') {
    setStore(key, cloud.value ?? [], { fromCloud: true });
    stampLocal(key, cloud.at);
  } else if (plan === 'merge') {
    setStore(key, mergeById(local, cloud.value || []), { fromCloud: true });
    stampLocal(key);
    await writeValue(key);
  } else if (plan === 'push') {
    if (!getStore('syncAt', {})[key]) stampLocal(key);
    await writeValue(key);
  }
}

const pending = {};
function later(name, fn, wait = 3000) {
  clearTimeout(timers[name]);
  pending[name] = fn;
  timers[name] = setTimeout(() => {
    delete pending[name];
    fn().then(() => status({ lastSync: Date.now(), error: '' })).catch((e) => status({ error: cloudMessage(e) }));
  }, wait);
}

/**
 * Send whatever is waiting at once. Called when the app goes to the background
 * or the page is closed, so a save made seconds before reaches the account too.
 * Everything is already on the device; if this cannot finish, it goes up on the next start.
 */
export function flushNow() {
  for (const name of Object.keys(pending)) {
    clearTimeout(timers[name]);
    const fn = pending[name];
    delete pending[name];
    fn().then(() => status({ lastSync: Date.now(), error: '' })).catch((e) => status({ error: cloudMessage(e) }));
  }
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushNow(); });
  window.addEventListener('pagehide', flushNow);
}

function localChange(key, value, meta) {
  if (meta?.fromCloud || !getStore('account', null)) return;
  if (key === 'settings') {
    const sig = JSON.stringify(keyFields(value || {}));
    if (sig === localChange.lastKeys) return;
    localChange.lastKeys = sig;
    setStore('keysAt', Date.now(), { fromCloud: true });
    later('keys', pushKeys, 800);
  } else if (SYNCED.includes(key)) {
    stampLocal(key);
    later(key, () => writeValue(key));
  } else if (key === 'aiUsage') {
    countAiUse(value?.last);
  } else if (key === 'meters') {
    countMeters(value);
  }
  if (key === 'projects') later('funnel', pushFunnel, 5000);
}

async function countAiUse(provider) {
  try {
    const { F, db } = await fb();
    await F.updateDoc(F.doc(db, 'users', getStore('account', {}).uid), {
      'usage.aiCalls': F.increment(1), 'usage.lastAi': F.serverTimestamp(), 'usage.lastProvider': provider || '',
    });
  } catch { /* usage counts are a nice-to-have */ }
}

/** Save everything now (the "Sync now" button). */
export async function syncNow() {
  status({ error: '' });
  const user = (await fb()).auth.currentUser;
  if (!user) throw new Error('Sign in first.');
  await onUser(user);
}

// ---------- signing in and out ----------

export async function signIn(email, password) {
  const { A, auth } = await fb();
  try { await A.signInWithEmailAndPassword(auth, email.trim(), password); } catch (e) { throw new Error(cloudMessage(e)); }
}

export async function signUp(email, password, name) {
  const { A, auth } = await fb();
  try {
    const cred = await A.createUserWithEmailAndPassword(auth, email.trim(), password);
    if (name?.trim()) await A.updateProfile(cred.user, { displayName: name.trim() });
  } catch (e) { throw new Error(cloudMessage(e)); }
}

export async function resetPassword(email) {
  const { A, auth } = await fb();
  try { await A.sendPasswordResetEmail(auth, email.trim()); } catch (e) { throw new Error(cloudMessage(e)); }
}

export async function signInWithGoogle() {
  const { A, auth } = await fb();
  try { await A.signInWithPopup(auth, new A.GoogleAuthProvider(), A.browserPopupRedirectResolver); } catch (e) { throw new Error(cloudMessage(e)); }
}

/** Sign out. The AI keys leave this device too, so a shared phone keeps nothing of yours. */
export async function signOutHere({ keepKeys = false } = {}) {
  const { A, auth } = await fb();
  Object.values(timers).forEach(clearTimeout);
  if (unwatch) { unwatch(); unwatch = null; }
  await A.signOut(auth);
  if (!keepKeys) {
    const settings = { ...getStore('settings', {}) };
    for (const k of KEY_FIELDS) delete settings[k];
    setStore('settings', settings, { fromCloud: true });
    clearStore('keysAt');
  }
  clearStore('syncAt');
  setStore('account', null);
  setStore('permTable', null);
}

/** Remove the copy of keys, projects and library from the account. This device keeps its own. */
export async function deleteCloudCopy() {
  const { F, db } = await fb();
  const uid = getStore('account', {}).uid;
  const list = await F.getDocs(F.collection(db, 'users', uid, 'store'));
  await Promise.all(list.docs.map((d) => F.deleteDoc(d.ref)));
  await F.deleteDoc(F.doc(db, 'users', uid, 'private', 'keys'));
  clearStore('syncAt');
  if (unwatch) { unwatch(); unwatch = null; }
  status({ lastSync: null, note: 'The account copy is deleted. Sync now saves it again.' });
}

// ---------- admin ----------

/** Whether the app has an owner yet (config/owner). null = could not tell. */
export async function ownerExists() {
  const { F, db } = await fb();
  try { return (await F.getDoc(F.doc(db, 'config', 'owner'))).exists(); } catch { return null; }
}

/** The first signed-in person becomes the owner and super user, once. */
export async function claimOwner() {
  const { F, db, auth } = await fb();
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in first.');
  const batch = F.writeBatch(db);
  batch.set(F.doc(db, 'config', 'owner'), { uid: user.uid, email: user.email || '', at: F.serverTimestamp() });
  batch.update(F.doc(db, 'users', user.uid), { role: 'super_user' });
  try { await batch.commit(); } catch (e) { throw new Error(cloudMessage(e)); }
  setStore('account', { ...getStore('account', {}), role: 'super_user' });
}

export async function listUsers() {
  const { F, db } = await fb();
  const snap = await F.getDocs(F.collection(db, 'users'));
  return snap.docs.map((d) => {
    const x = d.data();
    const time = (t) => (t?.toMillis ? t.toMillis() : null);
    return { uid: d.id, ...x, createdAt: time(x.createdAt), lastSeen: time(x.lastSeen), usage: { ...(x.usage || {}), lastAi: time(x.usage?.lastAi) } };
  });
}

export async function updateUser(uid, change) {
  const { F, db } = await fb();
  const allowed = Object.fromEntries(Object.entries(change).filter(([k]) => ['role', 'status', 'permissions'].includes(k)));
  try { await F.updateDoc(F.doc(db, 'users', uid), allowed); } catch (e) { throw new Error(cloudMessage(e)); }
}

export async function savePermissionTable(roles) {
  const { F, db } = await fb();
  try {
    await F.setDoc(F.doc(db, 'config', 'permissions'), { roles, at: F.serverTimestamp(), by: getStore('account', {}).email || '' });
    setStore('permTable', roles);
  } catch (e) { throw new Error(cloudMessage(e)); }
}

export async function readConfig() {
  const { F, db } = await fb();
  const snap = await F.getDocs(F.collection(db, 'config'));
  return Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]));
}

// ---------- Claude review (owner only) ----------
// The owner's paper goes to claudeJobs/{id}; a GitHub Actions job with the
// owner's own Claude token picks it up, and writes the review and fixes back
// to the same document. Only the super user can add a job (firestore.rules),
// and the token stays in GitHub: the app never holds it.

/** Queue a Claude review of this paper. Returns the job id. */
export async function queueClaudeReview({ projectId, title, text, language }) {
  const { F, db, auth } = await fb();
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in first.');
  const ref = F.doc(F.collection(db, 'claudeJobs'));
  try {
    await F.setDoc(ref, {
      uid: user.uid, projectId, title: String(title || '').slice(0, 300),
      text: String(text || '').slice(0, 300000), language: language || 'English',
      status: 'queued', at: F.serverTimestamp(),
    });
  } catch (e) { throw new Error(cloudMessage(e)); }
  return ref.id;
}

/** Read a Claude review job: { status, report, fixes, error } or null. */
export async function readClaudeJob(id) {
  const { F, db } = await fb();
  try {
    const snap = await F.getDoc(F.doc(db, 'claudeJobs', id));
    if (!snap.exists()) return null;
    const x = snap.data();
    return { status: x.status, report: x.report || '', fixes: Array.isArray(x.fixes) ? x.fixes : [], error: x.error || '' };
  } catch (e) { throw new Error(cloudMessage(e)); }
}

/** Remove a finished job, so the paper does not stay in the queue. */
export async function dropClaudeJob(id) {
  const { F, db } = await fb();
  try { await F.deleteDoc(F.doc(db, 'claudeJobs', id)); } catch { /* already gone */ }
}

// ---------- The app's AI (functions/index.js) ----------

/** Calls one of the app's Cloud Functions as the signed-in person, and returns its data. */
export async function callFunction(name, data, timeout = 300000) {
  const { auth } = await fb();
  await auth.authStateReady();
  if (!auth.currentUser) throw Object.assign(new Error('Sign in to use the app AI.'), { code: 'functions/unauthenticated' });
  const { getFunctions, httpsCallable } = await import('firebase/functions');
  const call = httpsCallable(getFunctions(firebaseApp(), 'us-central1'), name, { timeout });
  return (await call(data)).data;
}
