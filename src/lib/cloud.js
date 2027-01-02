// The person's account: Firebase sign-in, their profile and role, and
// keeping their AI keys, projects and library in step across devices.
// The app needs an account: Firebase starts on every launch, and App.jsx
// shows the sign-in page until it knows who is here. Someone who signed in
// before gets straight in, even offline, from the account kept on the device.
//
// Where things live in Firestore:
//   users/{uid}                 profile: email, name, role, status, usage
//   users/{uid}/private/keys    the person's own AI keys (only they can read it)
//   users/{uid}/store/{key}     their projects, papers and library: a note { at, parts }
//   users/{uid}/store/{key}~{at}~{i}  the pieces of the save made at `at`
//   config/permissions          the role × permission table (super users edit it)
//   config/limits               free vs paid limits: mode and numbers (super users edit it)
//   funnel/{uid}                the shape of each project's progress, for Admin > Drop-off
import { requireAiConsent, requestScope, assertNoPatientIdentifiers } from './aiconsent.js';
import { clearAllExcept, clearStore, getStore, onStoreChange, setStore, shareAcrossWindows } from './store.js';
import { projectsToDrop } from './projectdelete.js';
import { mergeRecords } from './shared.js';
import { readGeneration, readPreviousGeneration, publishGeneration, detachProjectGeneration } from './cloudgeneration.js';
import { ensureCloudProtocol, protocolIO } from './cloudprotocol.js';
import { firebaseApp } from './firebase.js';
import { Capacitor } from '@capacitor/core';
import { SocialLogin } from '@capgo/capacitor-social-login';
import { KEY_FIELDS, applyGone, cloudMessage, deletedIds, hasData, idsOf, keyFields, lostIds, mergeById, removedIds, sigOf, syncPlan, unionGone } from './syncmerge.js';
import { permissionsFor } from './permissions.js';
import { funnelSummary } from './funnel.js';
import { METERS } from './limits.js';
import { clearLibraryBackup } from './idb.js';
import { clearProjectFiles } from './projectfiles.js';
import { clearOriginals } from './originalfile.js';
import { isFileKeyDoc, syncableKeys } from './filehome.js';
import { clearAnswers } from './steady.js';
import { THESIS_SYNCED } from './thesisStore.js';

// Everything a person would miss on their other device: projects, the paper's
// editable copy and its first upload, proposals, figures, the thesis builder,
// the library, reading lists and data files.
export const SYNCED = [
  'projects', 'library', 'manuscripts', 'reading', 'pipelines', 'reviewWork',
  'datasets', 'proposals', 'figures', 'watches',
  // The thesis written before each project had its own.
  ...THESIS_SYNCED, 'thesisEarlier',
  // Every tool's saved results (toolwork.js), so they follow the account and can be deleted anywhere.
  'toolWork',
  // Alerts follow the account like watched searches, so a saved alert is not lost on another device
  // or after signing in again (testers on 1.0.68: "Save the alert saves nothing").
  'alerts',
  // The text of each PDF read in the app (every page), so a paper uploaded on the phone can be read,
  // asked about and guided-read on the computer too (round 19: "PDFs not readable on another device").
  // The PDF file itself is not needed: the app reads only its text.
  'readingDocs',
  // The reference verdicts, keyed by the reference's own text and dated: the check a phone
  // made is the verdict the computer shows, and no device has a private copy
  // (developer review, 17 Dec 2026).
  'refChecks',
];
// Values that change many times in a row (a literature search downloading PDFs one by one)
// wait longer before going to the account, so a run of changes is saved once.
// Everything is on the device the moment it changes (store.js). What changed goes up together, at
// most once in this time, and at once when the app is left (phone test, 25 Dec 2026).
const UPLOAD_EVERY = 30_000;
// One value per project, named <prefix><project id>. The readings of a paper are one of
// them, so a deleted project's readings go with it, here and in the account.
// So is each project's thesis (thesisStore.js).
export const PER_PROJECT = ['projectMemory:', 'projectSuggestions:', 'manuscriptText:', 'inserted:', 'readings:', 'figures:', 'checkLeft:', 'handled:', 'writingLayers:', ...THESIS_SYNCED.map((part) => `${part}:`)];
export const isSynced = (key) => SYNCED.includes(key) || PER_PROJECT.some((p) => key.startsWith(p));
const projectKeys = () => (getStore('projects', []) || []).filter((p) => p && p.id != null).flatMap((p) => PER_PROJECT.map((x) => `${x}${p.id}`));
// The person's own file content follows the home they chose (lib/filehome.js):
// on "this device only" or Drive, none of it goes to the account.
const allKeys = () => syncableKeys([...SYNCED, ...projectKeys()]);

// The same work is kept level between two windows of one browser (store.js).
shareAcrossWindows((key) => isSynced(key) || ['syncState', 'syncGone', 'droppedProjects', 'droppedProjectsDone'].includes(key));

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
  const db = F.getFirestore(app);
  // For testing sync on a computer: VITE_FIREBASE_EMULATOR=1 npm run dev, with the Firebase emulators running.
  if (import.meta.env?.VITE_FIREBASE_EMULATOR && !fb.emulated) {
    fb.emulated = true;
    A.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    F.connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }
  ctx = { A, F, auth, db };
  return ctx;
}

// errorAt is when the trouble began, so a failure that passes by itself is never shown as one.
const status = (change) => {
  const was = getStore('cloud', {});
  setStore('cloud', { ...was, ...change, ...('error' in change ? { errorAt: change.error ? was.errorAt || Date.now() : 0 } : {}) });
};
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

let ready = false;

async function onUser(user) {
  protocolUid = null;
  stopWatching();
  ready = false;
  if (!user) {
    setStore('account', null);
    status({ state: 'signed-out', rulesOpen: null, lastSync: null, busy: 0 });
    return;
  }
  // The projects, papers and library kept on this device belong to one account.
  // When another account signs in here, they are cleared before anything is
  // shown or saved, so nobody sees or takes over another person's work
  // (owner, 2026-12-16). A device with no recorded owner (from before this
  // check) keeps its data for the first account that signs in.
  const owner = getStore('dataOwner', null);
  if (owner && owner !== user.uid) clearDeviceData();
  if (owner !== user.uid) setStore('dataOwner', user.uid);
  const basic = { uid: user.uid, email: user.email || '', name: user.displayName || (user.email || '').split('@')[0] };
  setStore('account', { ...(getStore('account', null)?.uid===user.uid?getStore('account',{}):{}), ...basic });
  status({ state: 'signed-in', error: '', note: '' });
  // Note every change from now on, even before the account answers (a phone
  // that starts offline): it is sent as soon as the account can be reached.
  if (!unwatch) unwatch = onStoreChange(localChange);
  await connect();
}

/** Check the account is safe to save to, then bring both sides level and keep listening. */
async function connect() {
  if (!online()) { status({ offline: true }); return; }
  try {
    status({ busy: 1, offline: false });
    const user = (await fb()).auth.currentUser;
    if (!user) return;
    // Deletes made on another device are applied first, before the slower account checks below,
    // so a deleted project does not show again for the first seconds after opening (review 1.0.55, 19:00 round).
    await applyAccountDeletes().catch(() => {});
    await loadProfile(user);
    await loadPermissionTable();
    await loadLimits();
    lastMeters = getStore('meters', {});
    // Without account sync the device's projects are all there is, so they go to the drop-off record now.
    if (!can('cloudSync')) { status({ note: 'Saving to the account is off for this account.' }); pushFunnel(); return; }
    const open = await rulesLookOpen();
    status({ rulesOpen: open });
    if (open !== false) {
      status({ error: open ? 'Your keys and projects were not saved to the account, because its database is open to anyone. Apply the security rules first.' : 'Could not check the account’s security, so nothing was saved there yet.' });
      return;
    }
    await syncKeys();
    await generationIO(user.uid); // fence legacy writers before store writes
    ready = true;
    await syncAll();
    // After the projects came down from the account, so a new device never sends an empty record.
    pushFunnel();
    status({ lastSync: Date.now(), error: '' });
    watchAccount();
  } catch (e) {
    failed(e);
  } finally {
    status({ busy: 0 });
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
    setStore('account', { ...getStore('account', {}), role: 'user', status: 'active', permissions: null, plan: 'free', aiTrialStartedAt: 0 });
    return;
  }
  const d = snap.data();
  setStore('account', {
    ...getStore('account', {}), role: d.role || 'user', status: d.status || 'active',
    name: d.name || getStore('account', {}).name, permissions: d.permissions || null,
    // free (limited) or paid (unlimited): set by the super user, read by limits.js
    plan: d.plan || 'free', aiTrialStartedAt: d.aiTrialStartedAt?.toMillis?.() || 0, subscriptionUntil: d.subscriptionUntil?.toMillis?.() || 0,
  });
  F.updateDoc(ref, { lastSeen: F.serverTimestamp(), ...deviceInfo() }).catch(() => {});
}

/** Re-read the account rather than trusting local preview licences. */
export async function refreshAssistantProfile(start=false) {
  const {F,db,auth}=await fb();
  await auth.authStateReady();
  const uid=auth.currentUser?.uid;
  if(!uid)throw new Error('Sign in first.');
  const ref=F.doc(db,'users',uid);
  if(start)await F.runTransaction(db,async tx=>{
    const snap=await tx.get(ref),p=snap.data();
    if(!p||p.status==='blocked')throw new Error('Account unavailable.');
    if(!p.aiTrialStartedAt)tx.update(ref,{aiTrialStartedAt:F.serverTimestamp()});
  });
  const p=(await F.getDocFromServer(ref)).data();
  if(!p)throw new Error('Your account is still being set up. Try again.');
  const profile={uid,status:p.status||'active',role:p.role||'user',plan:p.plan||'free',aiTrialStartedAt:p.aiTrialStartedAt?.toMillis?.()||0,subscriptionUntil:p.subscriptionUntil?.toMillis?.()||0};
  if(getStore('account',{})?.uid===uid)setStore('account',{...getStore('account',{}),...profile});
  return profile;
}
export async function companionCall(action,data={}) {
  return callFunction('aiShared',{task:'companionAccess',action,...data},30000);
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

/**
 * The rolled-up AI usage the admin page shows: the daily documents, and the key,
 * model and task counters. Four small reads, never a log scan. Written only by
 * the scheduled aiUsageRollup function; the rules let the super user read them.
 */
export async function readAiUsage({ days = 14 } = {}) {
  const { F, db } = await fb();
  const [daily, keys, models, tasks, taskModels, alerts, releases] = await Promise.all([
    F.getDocs(F.collection(db, 'aiUsageDaily')),
    F.getDocs(F.collection(db, 'aiUsageKeys')),
    F.getDocs(F.collection(db, 'aiUsageModels')),
    F.getDocs(F.collection(db, 'aiUsageTasks')),
    F.getDocs(F.collection(db, 'aiUsageTaskModels')),
    F.getDocs(F.collection(db, 'aiUsageAlerts')),
    F.getDocs(F.collection(db, 'aiUsageReleases')),
  ]);
  const asRows = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.id < b.id ? -1 : 1));
  const dayRows = asRows(daily);
  return {
    days: dayRows.slice(-days),
    keys: asRows(keys),
    models: asRows(models),
    tasks: asRows(tasks),
    taskModels: asRows(taskModels),
    alerts: asRows(alerts).slice(-10),
    releases: asRows(releases),
  };
}

/**
 * The capped AI call log, one document per person (aiCalls/{uid}): the last
 * hundred entries, nothing else. One small write per call, and a failure here
 * never breaks the call that produced it.
 */
export async function saveAiCalls(entries) {
  const uid = getStore('account', null)?.uid;
  if (!uid) return false;
  const { F, db } = await fb();
  const capped = Array.isArray(entries) ? entries.slice(-100) : [];
  try {
    await F.setDoc(F.doc(db, 'aiCalls', uid), { entries: capped, at: F.serverTimestamp() });
    return true;
  } catch { return false; }
}

/**
 * The shared-key AI cap (config/ai): what one researcher may make a day and what
 * everyone together may make. The server reads the same document in
 * functions/index.js; anything missing there falls back to AI_DEFAULTS in
 * functions/aiCore.js. Anyone signed in may read it, only the super user may
 * write it (firestore.rules, config/{doc}).
 */
export async function readAiCaps() {
  const { F, db } = await fb();
  const snap = await F.getDoc(F.doc(db, 'config', 'ai'));
  return snap.exists() ? snap.data() : {};
}

/** Save the AI cap. Only the fields given are written, so other AI settings stay. */
export async function saveAiCaps(caps) {
  const { F, db } = await fb();
  const patch = { at: F.serverTimestamp(), by: getStore('account', {}).email || '' };
  for (const k of ['perUserDaily', 'dailyPool']) {
    const n = Number(caps?.[k]);
    if (Number.isFinite(n) && n >= 0) patch[k] = Math.floor(n);
  }
  try {
    await F.setDoc(F.doc(db, 'config', 'ai'), patch, { merge: true });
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

/** The last days of library search counts, for Admin > Search (one read per day listed). */
export async function listSearchDays(days = 14) {
  const { F, db } = await fb();
  try {
    const snap = await F.getDocs(F.query(F.collection(db, 'agentUsage'), F.orderBy('day', 'desc'), F.limit(days)));
    return snap.docs.map((d) => ({ day: d.id, ...d.data() }));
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
  const snap = await F.getDocFromServer(ref);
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

// ---------- projects, papers and library ----------
//
// Each synced value keeps, on this device only, { base, dirty, ids } in
// 'syncState': the account copy's stamp this device last saw or wrote, whether
// this device has changed it since, and the list's ids at that moment. With
// those, a phone and a computer that both changed the projects list keep both
// changes (and both deletes) instead of the last one to save winning.

const online = () => typeof navigator === 'undefined' || navigator.onLine !== false;
const uidNow = () => getStore('account', {})?.uid;
const revs = {};
const queues = {};

function stateOf(key) {
  const all = getStore('syncState', {}) || {};
  if (all[key]) return all[key];
  // Devices that synced before this version kept only a stamp per value.
  const old = (getStore('syncAt', {}) || {})[key];
  return old ? { base: old, legacy: true } : {};
}
function setState(key, change) {
  const all = getStore('syncState', {}) || {};
  const next = { ...stateOf(key), ...change };
  delete next.legacy;
  setStore('syncState', { ...all, [key]: next }, { fromCloud: true });
}

function failed(e) {
  const code = String(e?.code || '');
  if (!online() || /unavailable|deadline-exceeded|network/.test(code) || /offline/i.test(String(e?.message || ''))) {
    status({ offline: !online(), error: online() ? cloudMessage(e) : '' });
  } else {
    status({ error: cloudMessage(e) });
  }
}

/** Run one save or read of a value at a time, so two saves never interleave their pieces. */
function serial(key, fn) {
  const run = (queues[key] || Promise.resolve()).catch(() => {}).then(fn);
  queues[key] = run;
  return run;
}

// A save or read that the account never answers must not leave "Saving…" up for
// good: after this long it counts as failed and is tried again later (owner's
// retest, 2026-12-16).
const WRITE_MS = 45_000;
const READ_MS = 30_000;
function timed(promise, ms) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('The account took too long to answer. It will be tried again shortly.'), { code: 'deadline-exceeded' })), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

async function busy(fn) {
  status({ busy: (getStore('cloud', {}).busy || 0) + 1 });
  try { return await fn(); } finally { status({ busy: Math.max(0, (getStore('cloud', {}).busy || 1) - 1) }); }
}

// Always ask the account itself, never the copy held in memory: right after a
// phone comes back online that copy can be stale, and saving over a stale copy
// would drop what the other device saved meanwhile.
// Bind each operation to its account, and never queue a publication while offline.
let protocolUid = null;
async function generationOptions(uid = uidNow()) {
  const { F, db, auth } = await fb();
  const active = () => {
    if (!uid || uidNow() !== uid || auth.currentUser?.uid !== uid || !online()) {
      throw Object.assign(new Error('Account changed or offline; local work will be retried.'), { code: 'unavailable' });
    }
  };
  return { F, db, uid, active, timed, readMs: READ_MS, writeMs: WRITE_MS };
}

async function generationIO(uid = uidNow()) {
  const options = await generationOptions(uid);
  // Cache only a confirmed marker for this signed-in session.
  if (protocolUid !== uid) {
    await ensureCloudProtocol(options);
    options.active();
    protocolUid = uid;
  }
  return protocolIO(options);
}

// Recovery previews use an authoritative read-only adapter. They never enroll
// the account in a protocol, write a pointer, or read device-only file keys.
async function recoveryIO(uid) {
  const options = await generationOptions(uid);
  const { F, db, active } = options;
  active();
  if (getStore('dataOwner', null) !== uid || !can('cloudSync')) throw Error('Sign in to the account that owns this work first.');
  return { active, read: async id => {
    active();
    const snap = await timed(F.getDocFromServer(F.doc(db, 'users', uid, 'store', id)), READ_MS);
    active();
    return snap.exists() ? snap.data() : null;
  } };
}
export async function listRecoveryVersions() {
  const uid = uidNow();
  const io = await recoveryIO(uid);
  const keys = allKeys();
  const result = [];
  for (let i=0;i<keys.length;i+=8) result.push(...await Promise.all(keys.slice(i,i+8).map(async key => {
    const backup = await io.read(`${key}~backup`);
    return backup ? { key, at: backup.at, parts: backup.parts || 1 } : null;
  })));
  io.active();
  return result.filter(x => x && allKeys().includes(x.key));
}
export async function recoverPreviousVersion(key, expectedAt) {
  const uid = uidNow();
  const io = await recoveryIO(uid);
  if (!allKeys().includes(key)) throw Error('This data is not available for account recovery.');
  const previous = await readPreviousGeneration(io, key);
  io.active();
  if (!allKeys().includes(key) || previous.at == null || previous.at !== expectedAt) throw Error('The previous version changed. Refresh recovery and try again.');
  return { ownerId: uid, key, value: previous.value, generation: previous.at };
}

/** Say which projects another device deleted, so nobody wonders where they went. */
function sayGone(key, before, after) {
  if (key !== 'projects') return;
  const left = new Set(idsOf(after));
  const gone = (Array.isArray(before) ? before : []).filter((p) => p?.id != null && !left.has(String(p.id)));
  if (gone.length) setStore('projectGone', { id: gone[0].id, name: gone.map((p) => p.name || '').filter(Boolean).join(', '), at: Date.now(), elsewhere: true });
}

/** Before an item missing from one side is taken as deleted or as lost, the account's delete notes are read. */
async function learnDeletes(key, ids, value, uid = uidNow()) {
  if (!lostIds(key, ids, value, goneFor(key)).length) return;
  const io = await generationIO(uid);
  const doc = await io.read(GONE_DOC);
  io.active();
  setStore('syncGone', unionGone(doc ? JSON.parse(doc.data || '{}') : {}, getStore('syncGone', {}) || {}), { fromCloud: true });
}

/** Take the account's copy, unless this device changed the value meanwhile. */
function pull(key, cloud) {
  if (stateOf(key).dirty) return false;
  // An item this device has and the account lost, with no delete noted: join the two instead.
  if (lostIds(key, idsOf(getStore(key, null)), cloud.value, goneFor(key)).length) { setState(key, { dirty: true }); return false; }
  // Items deleted on another device are left out, even when an older copy of
  // the app saved them back; the account copy is then saved again without them.
  const kept = applyGone(cloud.value, goneFor(key));
  if (kept.value != null) { const had = getStore(key, null); setStore(key, kept.value, { fromCloud: true }); sayGone(key, had, kept.value); }
  setState(key, { base: cloud.at, ids: idsOf(cloud.value), sig: sigOf(cloud.value), dirty: kept.dropped > 0 });
  if (kept.dropped) later(key, () => push(key));
  if (key === 'projects') scheduleProjectCleanup();
  return true;
}

/**
 * Two copies of one value as one. A list is merged item by item (mergeById). A map of
 * records — the reference verdicts, a paper's readings — is merged record by record, the
 * newer copy of a record winning, so neither device loses a check or a reading. Any other
 * value keeps this device's copy.
 */
function mergeValue(local, cloud, st = {}, key = '') {
  const isMap = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
  if (isMap(local) && isMap(cloud)) return mergeRecords(local, cloud);
  return mergeById(local, cloud, st.legacy ? null : deletedIds(key, st.ids, goneFor(key)), st.legacy ? null : st.sig);
}

/** Save this device's value, first folding in anything another device saved since we last looked. */
function push(key) {
  if (!syncableKeys([key]).length) return Promise.resolve();
  const uid = uidNow();
  const prefix = PER_PROJECT.find(p => key.startsWith(p));
  const projectId = prefix ? key.slice(prefix.length) : null;
  return serial(key, () => busy(async () => {
    if (!syncableKeys([key]).length) return;
    const raw = await generationIO(uid);
    const allowed = () => {
      raw.active();
      if (!syncableKeys([key]).length) throw Error('Your file storage choice changed. Nothing further will be uploaded.');
    };
    const io = { ...raw, active: allowed, write: async (id, value) => { allowed(); await raw.write(id, value); } };
    io.active();
    if (projectId && (getStore('droppedProjects', []) || []).map(String).includes(projectId)
      && !idsOf(getStore('projects', [])).includes(projectId)) return;
    // Mark dirty before attempting any network work; a failed transaction,
    // timeout, or offline transition must not turn a local edit into a clean save.
    setState(key, { dirty: true });
    for (let attempt = 0; attempt < 4; attempt++) {
      const cloud = await readGeneration(io, key);
      const st = stateOf(key);
      await learnDeletes(key, st.ids, cloud.value, uid);
      await learnDeletes(key, st.ids, getStore(key, null), uid);
      io.active();
      const now = stateOf(key);
      const rev = revs[key] || 0;
      const local = getStore(key, null);
      const merged = cloud.at != null && (cloud.at !== now.base || lostIds(key, now.ids, local, goneFor(key)).length)
        ? mergeValue(local, cloud.value, now, key) : local;
      const value = applyGone(merged, goneFor(key)).value;
      // A queued save must not recreate the files of a deleted project.
      // Require a live project with a timestamp newer than its tombstone.
      const guard = async tx => {
        allowed();
        if (!projectId) return true;
        const doc = await tx.get(GONE_DOC);
        const note = doc ? JSON.parse(doc.data || '{}')?.projects?.[projectId] : null;
        const deleted = note || goneFor('projects')[projectId];
        if (!deleted) return true;
        const live = (getStore('projects', []) || []).filter(x => String(x?.id) === projectId);
        return applyGone(live, { [projectId]: deleted }).value.length > 0;
      };
      const at = await publishGeneration(io, key, cloud.meta, value, guard);
      if (at == null) continue; // Another writer committed: reread and merge with the winner.
      io.active();
      if ((revs[key] || 0) !== rev || getStore(key, null) !== local) {
        // A local edit made while uploading must not be overwritten, nor marked
        // as based on the merged upload it has not actually incorporated.
        setState(key, { dirty: true });
        later(key, () => push(key));
      } else {
        setStore(key, value, { fromCloud: true });
        sayGone(key, local, value);
        if (JSON.stringify(getStore(key, null)) !== JSON.stringify(value)) {
          setState(key, { dirty: true });
          later(key, () => push(key));
        } else {
          setState(key, { base: at, ids: idsOf(value), sig: sigOf(value), dirty: false });
          // A cleanup that ran before the project-list commit may have found
          // the deleted project still on the server. Retry after confirmation.
          if (key === 'projects') scheduleProjectCleanup();
        }
      }
      return;
    }
    throw Object.assign(new Error('Another device is saving. Your work remains on this device for retry.'), { code: 'unavailable' });
  }));
}

/** Bring one value level with the account. */
async function syncValue(key) {
  if (!syncableKeys([key]).length) return;
  const uid = uidNow();
  const io = await generationIO(uid);
  const meta = await io.read(key);
  io.active();
  const cloudAt = meta ? meta.at : null;
  const st = stateOf(key);
  const local = getStore(key, null);
  // An old device with a newer stamp than the account had a save that never arrived.
  const dirty = Boolean(st.dirty) || Boolean(st.legacy && cloudAt != null && st.base > cloudAt);
  // A clean stamp does not prove local content is present: IndexedDB recovery
  // or a prior partial list may leave the same stamp with missing items.
  // Fetch the committed generation instead of sending a short local list.
  const lostLocal = !dirty && cloudAt != null && cloudAt === st.base &&
    (local == null || lostIds(key, st.ids, local, goneFor(key)).length > 0);
  const plan = lostLocal ? 'pull' : syncPlan({ dirty, localHasData: hasData(local), cloudAt, baseAt: st.base ?? null });
  if (plan === 'push' || plan === 'merge') {
    if (dirty && !st.dirty) setState(key, { dirty: true });
    await push(key);
  } else if (plan === 'pull') {
    const cloud = await serial(key, () => readGeneration(io, key));
    await learnDeletes(key, idsOf(local), cloud.value, uid);
    io.active();
    if (!syncableKeys([key]).length) return;
    if (!pull(key, cloud)) await push(key);
  }
}

async function syncAll() {
  await syncGone();
  for (const key of allKeys()) await syncValue(key);
  // Projects are level now, so a deleted project's own paper can go from here and from the account.
  await dropDeletedPapers().catch(() => { /* tried again on the next sync */ });
}

// ---------- a deleted project's own paper ----------
//
// The paper's text and its inserted-text list are kept per project
// (PER_PROJECT), each in its own account document. When a project is deleted,
// on this device or another, they are removed from the device and from the
// account too, so nothing of the paper is left behind (owner, 2026-12-17).

const DROPPED = 'droppedProjects';
const DROPPED_DONE = 'droppedProjectsDone';

/** Stop syncing one deleted project's per-project values and remove them from this device. */
function dropLocal(id) {
  const all = { ...(getStore('syncState', {}) || {}) };
  let changed = false;
  for (const prefix of PER_PROJECT) {
    const key = `${prefix}${id}`;
    try { clearStore(key); } catch { /* storage blocked */ }
    if (all[key]) { delete all[key]; changed = true; }
    if (watching[key]) { watching[key](); delete watching[key]; }
    clearTimeout(timers[key]);
    delete pending[key];
  }
  if (changed) setStore('syncState', all, { fromCloud: true });
}

/** Called when a project is deleted on this device: its paper goes now here, and from the account when it can be reached. */
export function forgetProjectData(id) {
  if (id == null) return;
  const list = (getStore(DROPPED, []) || []).map(String);
  if (!list.includes(String(id))) setStore(DROPPED, [...list, String(id)], { fromCloud: true });
  dropLocal(String(id));
  scheduleProjectCleanup();
}

// Schedule after both explicit deletion and authoritative project-list commits.
// An early cleanup can legitimately refuse to detach while the project is
// still present in the account. The next confirmed push/pull must wake it again.
function scheduleProjectCleanup() {
  if (!ready) return;
  const live = idsOf(getStore('projects', []));
  if (projectsToDrop({ dropped: getStore(DROPPED, []) || [], gone: goneFor('projects'), live, done: getStore(DROPPED_DONE, {}) || {} }).length) {
    later('drop', dropDeletedPapers, 1500);
  }
}

function dropDeletedPapers() {
  const uid = uidNow();
  return serial('project-cleanup', () => uid && uid === uidNow() ? runProjectCleanup() : undefined);
}

async function runProjectCleanup() {
  const live = (getStore('projects', []) || []).filter((p) => p && p.id != null).map((p) => String(p.id));
  // A missing entry in a local list is NOT proof of deletion. Preserve
  // per-project working data unless there is an explicit delete note.
  const done = { ...(getStore(DROPPED_DONE, {}) || {}) };
  const ids = projectsToDrop({ dropped: getStore(DROPPED, []) || [], gone: goneFor('projects'), live, done });
  if (!ids.length || !ready) return;
  const io = await generationIO();
  const projects = await readGeneration(io, 'projects');
  const authoritative = new Set(idsOf(projects.value));
  for (const id of ids) {
    // Wait until the server confirms the project is gone; refuse to detach
    // papers if another device restored or edited the project list meanwhile.
    if (!projects.meta || authoritative.has(String(id))) continue;
    let detached = true;
    for (const prefix of PER_PROJECT) {
      if (!await detachProjectGeneration(io, `${prefix}${id}`, projects.meta)) { detached = false; break; }
    }
    if (!detached) { scheduleProjectCleanup(); continue; }
    io.active();
    if (idsOf(getStore('projects', [])).includes(String(id))) continue;
    dropLocal(id);
    done[id] = Date.now();
    setStore(DROPPED_DONE, done, { fromCloud: true });
    setStore(DROPPED, (getStore(DROPPED, []) || []).filter((x) => String(x) !== id), { fromCloud: true });
  }
}

// ---------- deletes that stay deleted ----------
//
// Each item deleted on this device is noted, with the time, in 'syncGone' and
// in the account document store/~gone (its own document, which copies of the
// app from before this version never write). Every device leaves noted items
// out of what it reads and saves, so a phone still running an older build
// cannot bring a deleted project or its papers back. An item saved again after
// its delete stays. Notes are forgotten after 120 days.

const GONE_DOC = '~gone';
const goneFor = (key) => (getStore('syncGone', {}) || {})[key] || {};

function noteGone(key, ids) {
  if (!ids.length) return;
  const at = Date.now();
  setStore('syncGone', unionGone(getStore('syncGone', {}) || {}, { [key]: Object.fromEntries(ids.map((id) => [id, at])) }), { fromCloud: true });
  if (ready) later('gone', syncGone, 1500);
}

/** Leave this device's noted deletes out of one value. Returns how many were left out. */
function dropGone(key) {
  const had = getStore(key, null);
  const kept = applyGone(had, goneFor(key));
  if (kept.dropped) { setStore(key, kept.value, { fromCloud: true }); sayGone(key, had, kept.value); }
  return kept.dropped;
}

async function readGone() {
  const { F, db } = await fb();
  const snap = await timed(F.getDocFromServer(F.doc(db, 'users', uidNow(), 'store', GONE_DOC)), READ_MS);
  if (!snap.exists()) return {};
  try { return JSON.parse(snap.data().data || '{}') || {}; } catch { return {}; }
}

/** Read the account's delete notes and apply them here, saving nothing; syncAll saves the result later. */
async function applyAccountDeletes() {
  const cloud = await readGone();
  if (!Object.keys(cloud).length) return;
  setStore('syncGone', unionGone(cloud, getStore('syncGone', {}) || {}), { fromCloud: true });
  for (const key of allKeys()) {
    if (dropGone(key) && !stateOf(key).dirty) setState(key, { dirty: true });
  }
}

/** Join this device's delete notes with the account's, save the join, and apply it here. */
function syncGone() {
  return serial(GONE_DOC, async () => {
    const io = await generationIO();
    const local = getStore('syncGone', {}) || {};
    const both = await io.transact(async tx => {
      const doc = await tx.get(GONE_DOC);
      // Invalid cloud data is not permission to replace every delete note.
      const cloud = doc ? JSON.parse(doc.data || '{}') : {};
      const joined = unionGone(cloud, local);
      if (JSON.stringify(joined) !== JSON.stringify(unionGone(cloud, {}))) {
        tx.set(GONE_DOC, { data: JSON.stringify(joined), at: Date.now() });
      }
      return joined;
    });
    io.active();
    const latest = unionGone(both, getStore('syncGone', {}) || {});
    setStore('syncGone', latest, { fromCloud: true });
    if (JSON.stringify(latest) !== JSON.stringify(both)) later('gone', syncGone, 1500);
    for (const key of allKeys()) {
      if (dropGone(key)) {
        if (!stateOf(key).dirty) setState(key, { dirty: true });
        later(key, () => push(key));
      }
    }
    scheduleProjectCleanup();
  });
}

// ---------- keeping up with the other device ----------

const watching = {};

/** Listen to each value's small note in the account, so a save on the phone shows up on the computer within seconds. */
function watchAccount() {
  fb().then(({ F, db }) => {
    const uid = uidNow();
    const want = new Set(allKeys());
    for (const key of Object.keys(watching)) if (key !== GONE_DOC && !want.has(key)) { watching[key](); delete watching[key]; }
    for (const key of want) {
      if (watching[key]) continue;
      watching[key] = F.onSnapshot(F.doc(db, 'users', uid, 'store', key), { includeMetadataChanges: true }, (snap) => {
        if (!ready || snap.metadata.fromCache || snap.metadata.hasPendingWrites || !snap.exists()) return;
        if (snap.data().at === stateOf(key).base) return;
        later(`in:${key}`, () => syncValue(key), 400);
      }, () => { /* the next resume or start catches up */ });
    }
    if (!watching[GONE_DOC]) {
      watching[GONE_DOC] = F.onSnapshot(F.doc(db, 'users', uid, 'store', GONE_DOC), { includeMetadataChanges: true }, (snap) => {
        if (!ready || snap.metadata.fromCache || snap.metadata.hasPendingWrites || !snap.exists()) return;
        later('gone', syncGone, 400);
      }, () => {});
    }
  }).catch(() => {});
}

function stopWatching() {
  for (const key of Object.keys(watching)) { watching[key](); delete watching[key]; }
  if (unwatch) { unwatch(); unwatch = null; }
  Object.values(timers).forEach(clearTimeout);
}

/** Send every value this device changed that has not reached the account yet. */
async function sendWaiting() {
  if (!ready || !online()) return;
  const all = getStore('syncState', {}) || {};
  const keys = syncableKeys(Object.keys(all).filter((k) => all[k]?.dirty));
  if (!keys.length) return;
  try {
    for (const key of keys) await push(key);
    status({ lastSync: Date.now(), error: '', offline: false });
  } catch (e) { failed(e); }
}

const pending = {};
const tries = {};
function later(name, fn, wait = 2000) {
  clearTimeout(timers[name]);
  pending[name] = fn;
  timers[name] = setTimeout(() => run(name), wait);
}
function run(name) {
  const fn = pending[name];
  if (!fn) return;
  delete pending[name];
  if (!online()) { status({ offline: true }); return; } // sent when the connection is back
  fn().then(() => {
    tries[name] = 0;
    status({ lastSync: Date.now(), error: '', offline: false });
  }).catch((e) => {
    failed(e);
    // Try again later, waiting longer each time (up to 5 minutes).
    tries[name] = (tries[name] || 0) + 1;
    if (online()) later(name, fn, Math.min(300_000, 5000 * 2 ** tries[name]));
  });
}

/**
 * Send whatever is waiting at once. Called when the app goes to the background
 * or the page is closed, so a save made seconds before reaches the account too.
 * Everything is already on the device; if this cannot finish, it goes up on the next start.
 */
export function flushNow() {
  for (const name of Object.keys(pending)) {
    clearTimeout(timers[name]);
    run(name);
  }
}

let lastLook = 0;
/** Coming back to the app: send what is waiting, then fetch what the other device saved. */
function comeBack() {
  if (!getStore('account', null) || !started) return;
  if (Date.now() - lastLook < 15_000) return;
  lastLook = Date.now();
  if (!ready) { connect(); return; }
  catchUp();
}

/** Send what is waiting and fetch what changed; if the connection is not back yet, try again a little later. */
function catchUp(attempt = 0) {
  // AI keys too: a key changed while offline was not sent then.
  busy(async () => { await syncKeys(); await sendWaiting(); await syncAll(); })
    .then(() => status({ lastSync: Date.now(), error: '', offline: false }))
    .catch((e) => {
      failed(e);
      clearTimeout(timers.catchUp);
      if (online() && attempt < 6) timers.catchUp = setTimeout(() => catchUp(attempt + 1), Math.min(120_000, 3000 * 2 ** attempt));
    });
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushNow(); else comeBack();
  });
  window.addEventListener('pagehide', flushNow);
  window.addEventListener('focus', comeBack);
  window.addEventListener('online', () => { status({ offline: false }); lastLook = 0; comeBack(); });
  window.addEventListener('offline', () => status({ offline: true }));
}

function localChange(key, value, meta, was) {
  // What this save took out is what the value held a moment before it, never what the account
  // once held: a list that came up short on opening is not a list of deletes.
  if (isSynced(key) && syncableKeys([key]).length && !meta?.fromCloud && !meta?.recovery && getStore('account', null)) {
    noteGone(key, key === 'projects' ? (meta?.removed != null ? [String(meta.removed)] : []) : removedIds(was, value));
  }
  if (meta?.fromCloud || !getStore('account', null)) return;
  if (key === 'settings') {
    const sig = JSON.stringify(keyFields(value || {}));
    if (sig === localChange.lastKeys) return;
    localChange.lastKeys = sig;
    setStore('keysAt', Date.now(), { fromCloud: true });
    if (ready) later('keys', pushKeys, 800);
  } else if (isSynced(key)) {
    revs[key] = (revs[key] || 0) + 1;
    if (!stateOf(key).dirty) setState(key, { dirty: true });
    if (ready && syncableKeys([key]).length && !pending[key]) later(key, () => push(key), UPLOAD_EVERY);
    if (key === 'projects' && ready) watchAccount(); // a new project's paper is watched too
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
  if (!online()) throw new Error('You are offline. Your work is safe on this device and goes to your account when you are back online.');
  if (!unwatch) unwatch = onStoreChange(localChange);
  await connect();
  const err = getStore('cloud', {}).error;
  if (err) throw new Error(err);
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

// The Web client of the easy-medical-research Firebase project (Firebase
// console > Authentication > Google > Web SDK configuration). Android's
// account picker returns an ID token for it, which Firebase then accepts.
// Android also needs the release key's SHA-1 on the project's Android app
// (com.easy.research), or the picker answers "developer console not set up".
const GOOGLE_WEB_CLIENT_ID = '897655893337-1vme7g2roe86uqq5bbbpro49reo6cbh0.apps.googleusercontent.com';
let socialReady = false;

export async function signInWithGoogle() {
  const { A, auth } = await fb();
  if (Capacitor.isNativePlatform()) {
    // Firebase's Google window cannot open inside the app, so the phone's own
    // Google account picker signs in and hands Firebase the ID token, as in
    // the course monitor app. SocialLogin is never awaited or returned as a
    // value (a plugin object answers .then, see nativePlugins.test.js).
    let idToken = null;
    try {
      if (!socialReady) {
        await SocialLogin.initialize({ google: { webClientId: GOOGLE_WEB_CLIENT_ID } });
        socialReady = true;
      }
      const res = await SocialLogin.login({ provider: 'google', options: {} });
      idToken = res?.result?.idToken || null;
    } catch (e) {
      const msg = String(e?.message || e || '');
      if (/cancel/i.test(msg)) throw new Error('Google sign-in was cancelled.');
      throw new Error(`Google sign-in did not finish on this phone (${msg || 'unknown error'}). Try again, or use email.`);
    }
    if (!idToken) throw new Error('Google did not return an account. Try again, or use email.');
    try { await A.signInWithCredential(auth, A.GoogleAuthProvider.credential(idToken)); } catch (e) { throw new Error(cloudMessage(e)); }
    return;
  }
  try { await A.signInWithPopup(auth, new A.GoogleAuthProvider(), A.browserPopupRedirectResolver); } catch (e) { throw new Error(cloudMessage(e)); }
}

/** Also signs out of the phone's Google account picker, so the next sign-in can pick another account. */
export async function signOutOfGoogleOnPhone() {
  if (!Capacitor.isNativePlatform() || !socialReady) return;
  try { await SocialLogin.logout({ provider: 'google' }); } catch { /* not signed in with Google */ }
}

// What stays on a device when the account changes: the device's own settings
// (language, look, with the AI keys taken out), sign-in state and app-wide
// lists. Everything else is one person's work and leaves with them.
export const DEVICE_KEYS = ['settings', 'cloud', 'account', 'permTable', 'limitsConfig', 'scopusDiscontinued',
  'pathwaysMigrated', 'aiNotice', 'analyticsOff', 'signInNudgeUntil', 'dataOwner', 'aiQuota', 'aiUsage', 'meters', 'companion-device-v1'];

/**
 * Clear this device's copy of one account's work (the account copy stays):
 * projects, papers, library, data files, and every tool's saved work and history,
 * so the next account on this device starts with only its own (owner, 2026-12-16:
 * "every account has its own project and files, no one else sees them").
 */
function clearDeviceData() {
  for (const key of allKeys()) clearStore(key);
  // The AI answers kept for this account's texts go too (steady.js).
  clearAnswers();
  clearAllExcept(DEVICE_KEYS);
  const settings = getStore('settings', null);
  if (settings && typeof settings === 'object' && KEY_FIELDS.some((k) => k in settings)) {
    const clean = { ...settings };
    for (const k of KEY_FIELDS) delete clean[k];
    setStore('settings', clean, { fromCloud: true });
  }
  clearLibraryBackup();
  clearOriginals();
  clearProjectFiles();
}

/** Sign out. The AI keys, projects and library leave this device too, so a shared phone keeps nothing of yours. */
export async function signOutHere({ keepKeys = false } = {}) {
  const { A, auth } = await fb();
  // Send what is waiting first. Only when everything has reached the account is
  // this device's copy cleared; otherwise it stays, and only this account gets it back.
  try { await Promise.race([sendWaiting(), new Promise((r) => setTimeout(r, 8000))]); } catch { /* kept below */ }
  const all = getStore('syncState', {}) || {};
  const saved = !Object.keys(all).some((k) => all[k]?.dirty);
  ready = false;
  stopWatching();
  await A.signOut(auth);
  await signOutOfGoogleOnPhone();
  if (saved) { clearDeviceData(); clearStore('dataOwner'); }
  if (!keepKeys) {
    const settings = { ...getStore('settings', {}) };
    for (const k of KEY_FIELDS) delete settings[k];
    setStore('settings', settings, { fromCloud: true });
    clearStore('keysAt');
  }
  clearStore('syncAt');
  clearStore('syncState');
  if (saved) clearStore('syncGone');
  setStore('account', null);
  setStore('permTable', null);
}

/**
 * Settings > Delete my account: deletes the account and everything stored in
 * it (functions/deleteAccount.js), then clears this device. Google Play asks
 * every app with accounts for this. Throws a plain-language Error when the
 * server refuses (sign in again first, or the owner account).
 */
export async function deleteMyAccount() {
  try {
    await callFunction('deleteAccount', { confirm: 'DELETE' }, 300000);
  } catch (e) {
    const code = String(e?.code || '').replace(/^functions\//, '');
    const msg = String(e?.message || '');
    if (msg === 'recent-sign-in') throw Object.assign(new Error('For your safety, sign out and sign in again, then delete the account within 30 minutes.'), { code: 'recent-sign-in' });
    if (msg === 'owner') throw new Error('This is the owner account of the app, so it cannot be deleted here. Hand the ownership to someone else first.');
    if (code === 'not-found' || code === 'unavailable' || code === 'internal') throw new Error('The account could not be deleted right now. Nothing was removed from your account. Try again in a few minutes.');
    throw new Error(msg || cloudMessage(e));
  }
  // The account is gone on the server: nothing is sent back, and this device forgets it.
  const { A, auth } = await fb();
  ready = false;
  stopWatching();
  try { await A.signOut(auth); } catch { /* the user no longer exists */ }
  await signOutOfGoogleOnPhone();
  clearDeviceData();
  clearStore('dataOwner');
  const settings = { ...getStore('settings', {}) };
  for (const k of KEY_FIELDS) delete settings[k];
  setStore('settings', settings, { fromCloud: true });
  for (const k of ['keysAt', 'syncAt', 'syncState', 'syncGone']) clearStore(k);
  setStore('account', null);
  setStore('permTable', null);
}

/**
 * Remove the copy of the person's own file content from the account: the paper's
 * text, its figures and its readings, and nothing else. Their settings, keys and
 * projects stay. This device keeps its own copy. Called only when the person asks
 * for it; switching where files live never deletes anything by itself.
 */
export async function deleteAccountFileCopy() {
  const { F, db } = await fb();
  const uid = getStore('account', {}).uid;
  const list = await F.getDocs(F.collection(db, 'users', uid, 'store'));
  const gone = list.docs.filter((d) => isFileKeyDoc(d.id));
  if (!gone.length) return { deleted: [], note: 'There was nothing of yours in the account.' };
  const io = await generationIO(uid);
  for (const d of gone) await io.remove(d.id);
  // The account's notes about them must not pull them back down on the next sync.
  clearStore('syncAt');
  clearStore('syncState');
  return { deleted: [...new Set(gone.map((d) => String(d.id).split('~')[0]))], note: '' };
}

/** Remove the copy of keys, projects and library from the account. This device keeps its own. */
export async function deleteCloudCopy() {
  const { F, db } = await fb();
  const uid = getStore('account', {}).uid;
  const list = await F.getDocs(F.collection(db, 'users', uid, 'store'));
  const io = await generationIO(uid);
  for (const d of list.docs) await io.remove(d.id);
  await F.deleteDoc(F.doc(db, 'users', uid, 'private', 'keys'));
  clearStore('syncAt');
  clearStore('syncState');
  clearStore('syncGone');
  ready = false;
  stopWatching();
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
    return { uid: d.id, ...x, createdAt: time(x.createdAt), lastSeen: time(x.lastSeen), aiTrialStartedAt:time(x.aiTrialStartedAt), subscriptionUntil:time(x.subscriptionUntil), usage: { ...(x.usage || {}), lastAi: time(x.usage?.lastAi) } };
  });
}

export async function updateUser(uid, change) {
  const { F, db } = await fb();
  const allowed = Object.fromEntries(Object.entries(change).filter(([k]) => ['role', 'status', 'permissions', 'plan', 'subscriptionUntil'].includes(k)));
  if(Object.hasOwn(allowed,'subscriptionUntil'))allowed.subscriptionUntil=allowed.subscriptionUntil?F.Timestamp.fromMillis(allowed.subscriptionUntil):null;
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
  const account = getStore('account', null);
  if (!account?.uid || account.role !== 'super_user' || account.status === 'blocked') throw new Error('Only the active owner can queue a Claude review.');
  assertNoPatientIdentifiers(String(title || '') + '\n' + String(text || ''));
  if (!String(text || '').trim() || String(text).length > 300000) throw new Error('The complete document must fit within 300,000 characters; no text was sent.');
  await requireAiConsent(requestScope(), { channel: 'claude-job' });
  const { F, db, auth } = await fb();
  const user = auth.currentUser;
  if (!user || user.uid !== account.uid) throw new Error('The signed-in account changed; nothing was sent.');
  const ref = F.doc(F.collection(db, 'claudeJobs'));
  try {
    await F.setDoc(ref, {
      uid: user.uid, projectId, title: String(title || '').slice(0, 300),
      text: String(text || ''), language: language || 'English', dataConsent: true,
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

/** Admin > AI keys (functions/index.js aiKeysAdmin): list, add, update, test or remove a pooled key. */
export async function aiKeys(action, data = {}) {
  try {
    return await callFunction('aiKeysAdmin', { action, ...data }, 120000);
  } catch (e) {
    const code = String(e?.code || '').replace(/^functions\//, '');
    if (code === 'internal' || code === 'not-found' || code === 'unavailable') throw new Error('The AI keys service could not be reached. Try again in a minute.');
    throw new Error(String(e?.message || '') || cloudMessage(e));
  }
}

// ---------- Error reports (admin dashboard > Errors) ----------
// bugReports/{id}: one per error, written by the person whose app hit it,
// readable and deletable only by the super user (firestore.rules).
// The report itself is built by bugs.js and holds no document text, keys or email.

/** Send one report. Quietly does nothing when signed out or offline. */
export async function sendBugReport(report) {
  if (!report || !getStore('account', null)?.uid) return false;
  try {
    const { F, db, auth } = await fb();
    if (!auth.currentUser) return false;
    await F.addDoc(F.collection(db, 'bugReports'), { ...report, uid: auth.currentUser.uid });
    return true;
  } catch { return false; }
}

/** Admin > Library: the one status document the library build writes (1 read). */
export async function readLibraryStats(library = 'child-core-v1') {
  const { F, db } = await fb();
  try {
    const snap = await F.getDoc(F.doc(db, 'libraryStats', library));
    return snap.exists() ? snap.data() : null;
  } catch (e) { throw new Error(cloudMessage(e)); }
}

/** The newest reports, for the super user. */
export async function listBugReports(max = 200) {
  const { F, db } = await fb();
  try {
    const snap = await F.getDocs(F.query(F.collection(db, 'bugReports'), F.orderBy('at', 'desc'), F.limit(max)));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (e) { throw new Error(cloudMessage(e)); }
}

/** Delete one report (super user). */
export async function deleteBugReport(id) {
  const { F, db } = await fb();
  try { await F.deleteDoc(F.doc(db, 'bugReports', id)); } catch (e) { throw new Error(cloudMessage(e)); }
}

// ---------- Research services (services.js) ----------
// serviceRequests/{id}: one per request, written by the person who asks. They read their own; managers read
// all and change only the status and the reply (firestore.rules).

/** Send one request. Returns its id; throws in plain words when it did not go. */
export async function sendServiceRequest(request) {
  if (!online()) throw new Error('You are offline. Your answers are kept here; send them when you are back online.');
  const { F, db } = await fb();
  try { return (await F.addDoc(F.collection(db, 'serviceRequests'), request)).id; } catch (e) { throw new Error(cloudMessage(e)); }
}

/** The signed-in person's own requests. */
export async function myServiceRequests() {
  const { F, db, auth } = await fb();
  await auth.authStateReady();
  if (!auth.currentUser) return [];
  try {
    const snap = await F.getDocs(F.query(F.collection(db, 'serviceRequests'), F.where('uid', '==', auth.currentUser.uid), F.limit(50)));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (e) { throw new Error(cloudMessage(e)); }
}

/** The newest requests of everyone, for managers. */
export async function listServiceRequests(max = 200) {
  const { F, db } = await fb();
  try {
    const snap = await F.getDocs(F.query(F.collection(db, 'serviceRequests'), F.orderBy('at', 'desc'), F.limit(max)));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (e) { throw new Error(cloudMessage(e)); }
}

/** Change where a request stands, or the reply to it. Returns what was changed. */
export async function updateServiceRequest(id, change) {
  const { F, db } = await fb();
  const patch = { ...change, updatedAt: Date.now() };
  try { await F.updateDoc(F.doc(db, 'serviceRequests', id), patch); } catch (e) { throw new Error(cloudMessage(e)); }
  newCount = null;
  return patch;
}

// Real-time service inbox and private message threads. No research project,
// library, patient record or AI key is read or attached to a message.
const serviceIdOk=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(id);
const checkThreadId=id=>{if(!serviceIdOk(id))throw new Error('Invalid conversation.');return id;};
async function serviceSession(){
  const c=await fb();await c.auth.authStateReady();
  if(!c.auth.currentUser)throw new Error('Sign in to continue.');
  return {...c,uid:c.auth.currentUser.uid};
}
const serviceRecord=d=>({id:d.id,...d.data()});
const serviceError=e=>new Error(cloudMessage(e));
export async function watchServiceInbox(team,onData,onError){
  const {F,db,uid}=await serviceSession();
  const root=F.collection(db,'serviceRequests');
  const q=team?F.query(root,F.orderBy('updatedAt','desc'),F.limit(200)):F.query(root,F.where('uid','==',uid));
  // Never display data from a previous account's unconfirmed local cache.
  return F.onSnapshot(q,{includeMetadataChanges:true},s=>{if(!s.metadata.fromCache)onData(s.docs.map(serviceRecord));},e=>onError(serviceError(e)));
}
export async function watchServiceReceipts(onData,onError){
  const {F,db,uid}=await serviceSession();
  return F.onSnapshot(F.collection(db,'users',uid,'serviceReads'),{includeMetadataChanges:true},s=>{if(!s.metadata.fromCache)onData(Object.fromEntries(s.docs.map(d=>[d.id,d.data()])));},e=>onError(serviceError(e)));
}
export async function watchServiceRequest(id,onData,onError){
  const {F,db}=await serviceSession();checkThreadId(id);
  return F.onSnapshot(F.doc(db,'serviceRequests',id),{includeMetadataChanges:true},s=>{if(!s.metadata.fromCache)onData(s.exists()?serviceRecord(s):null);},e=>onError(serviceError(e)));
}
const messagePage=s=>({messages:s.docs.map(serviceRecord).reverse(),cursor:s.docs.at(-1)||null,hasOlder:s.size===60});
export async function watchServiceMessages(id,onData,onError){
  const {F,db}=await serviceSession();checkThreadId(id);
  const q=F.query(F.collection(db,'serviceRequests',id,'messages'),F.orderBy('createdAt','desc'),F.limit(60));
  return F.onSnapshot(q,{includeMetadataChanges:true},s=>{
    if(!s.metadata.fromCache&&!s.metadata.hasPendingWrites)onData(messagePage(s));
  },e=>onError(serviceError(e)));
}
export async function olderServiceMessages(id,cursor){
  const {F,db}=await serviceSession();checkThreadId(id);
  if(!cursor)return {messages:[],cursor:null,hasOlder:false};
  try{return messagePage(await F.getDocsFromServer(F.query(F.collection(db,'serviceRequests',id,'messages'),F.orderBy('createdAt','desc'),F.startAfter(cursor),F.limit(60))));}catch(e){throw serviceError(e);}
}
export async function sendServiceMessage(id,messageId,text){
  checkThreadId(id);checkThreadId(messageId);
  if(!online())throw new Error('You are offline. Your message is still here; reconnect to send it.');
  const {validMessage,messageText,canMessage,messageRole}=await import('./serviceChat.js');
  const clean=messageText(text);
  if(!validMessage(clean))throw new Error('Write a message of 1–2000 characters.');
  const {F,db,uid}=await serviceSession();
  const rr=F.doc(db,'serviceRequests',id),mr=F.doc(db,'serviceRequests',id,'messages',messageId);
  try{
    return await F.runTransaction(db,async tx=>{
      const r=await tx.get(rr),old=await tx.get(mr);
      if(!r.exists())throw Error('Conversation not available.');
      // Repeating an indeterminate send with the same message ID cannot duplicate it.
      if(old.exists()){
        if(old.data().senderUid!==uid||old.data().text!==clean)throw Error('Message ID already used.');
        return messageId;
      }
      if(!canMessage(r.data()))throw Error('This conversation is closed.');
      const role=messageRole(r.data(),uid),at=F.serverTimestamp();
      tx.set(mr,{senderUid:uid,role,text:clean,createdAt:at});
      tx.update(rr,{lastMessage:{id:messageId,role,text:clean,at},updatedAt:Date.now(),
        ...(role==='team'&&r.data().status==='new'?{status:'talking'}:{})});
      return messageId;
    });
  }catch(e){throw serviceError(e);}
}
export async function markServiceRead(id,messageId){
  checkThreadId(id);checkThreadId(messageId);
  const {F,db,uid}=await serviceSession();
  await F.setDoc(F.doc(db,'users',uid,'serviceReads',id),{lastMessageId:messageId,readAt:F.serverTimestamp()});
}

let newCount = null;
/** How many requests wait for a first answer, for managers. One read, kept for ten minutes. */
export async function countNewRequests() {
  if (newCount && Date.now() - newCount.at < 600000) return newCount.n;
  const { F, db } = await fb();
  const snap = await F.getCountFromServer(F.query(F.collection(db, 'serviceRequests'), F.where('status', '==', 'new')));
  newCount = { n: snap.data().count, at: Date.now() };
  return newCount.n;
}
