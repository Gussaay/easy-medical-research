// Tiny localStorage store, same pattern as The Disciplined: every
// value persists immediately under era:<key> and components subscribe
// through a hook. cloud.js listens through onStoreChange to keep the
// person's keys, projects and library in their account when signed in.
import { useEffect, useState } from 'react';
import { mergeById, idsOf, sigOf } from './syncmerge.js';

const cache = new Map();
const listeners = new Map();
const watchers = new Set();

/** Hear every change: fn(key, value, meta, before). meta.fromCloud marks a change that came from the account. */
export function onStoreChange(fn) {
  watchers.add(fn);
  return () => watchers.delete(fn);
}

// English only for now (owner, 2026-12-16: "English only at first, without any Arabic").
// Every screen and every AI answer is in English, and the language choices are hidden.
// Set to false to bring Arabic back; the Arabic text is still in the code.
export const ENGLISH_ONLY = true;
const english = (key, value) => (ENGLISH_ONLY && key === 'settings' && value && typeof value === 'object' && value.lang !== 'en' ? { ...value, lang: 'en' } : value);

/**
 * Keep a read value the shape its caller expects. A synced delete can leave a
 * value as null, and an older copy or the account can hand back an object
 * where a list is expected (live 1.0.56: "e is not iterable", "reading '0'",
 * "reading 'length'"). A list kept as an object with 0, 1, 2… keys is turned
 * back into the list; anything else that does not fit gives the fallback.
 */
export function shaped(value, fallback) {
  if (value === undefined || value === null) return fallback === undefined ? value : fallback;
  if (Array.isArray(fallback)) {
    // An empty slot in a list (a synced delete) is dropped, so no page reads a field of nothing.
    if (Array.isArray(value)) return value.includes(null) || value.includes(undefined) ? value.filter((x) => x != null) : value;
    if (value && typeof value === 'object') {
      const keys = Object.keys(value);
      if (keys.length && keys.every((k) => /^\d+$/.test(k))) return keys.sort((a, b) => a - b).map((k) => value[k]).filter((x) => x != null);
    }
    return fallback;
  }
  if (fallback && typeof fallback === 'object' && (typeof value !== 'object')) return fallback;
  return value;
}

// ---------- two windows of one browser ----------
//
// Two windows share the browser's storage but each keeps its own copy in memory. A window
// that saved its older list wrote over what the other had just added, and the next start
// took the missing project for a deleted one (developer report, 25 Dec 2026: a project
// vanished while a second window made another). Each save of the person's work now leaves a
// mark; a window that finds another window's mark takes that copy in before it reads or saves.

let shared = () => false;
/** Which values are kept level between the windows of this browser (cloud.js names them). */
export function shareAcrossWindows(test) { shared = test; }
const own = new Map();
const MARK = (key) => `era:@v:${key}`;
const markNow = (key) => { try { return localStorage.getItem(MARK(key)); } catch { return null; } };
const another = (key) => { const m = shared(key) ? markNow(key) : null; return m != null && m !== own.get(key) ? m : null; };
const onDisk = (key) => { try { const raw = localStorage.getItem(`era:${key}`); return raw == null ? undefined : JSON.parse(raw); } catch { return undefined; } };

/** Two windows' changes to one value since both held `was`: lists by id, records by name, anything else keeps this window's. */
export function mergeWindows(was, mine, theirs) {
  if (theirs === undefined || theirs === null) return mine;
  if (Array.isArray(mine) && Array.isArray(theirs)) {
    const all = [...mine, ...theirs];
    if (all.some((x) => !x || typeof x !== 'object' || x.id == null)) return mine;
    return mergeById(mine, theirs, idsOf(was), sigOf(was));
  }
  const isMap = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
  if (!isMap(mine) || !isMap(theirs)) return mine;
  const before = isMap(was) ? was : {};
  const out = { ...theirs };
  for (const k of new Set([...Object.keys(before), ...Object.keys(mine)])) {
    if (JSON.stringify(mine[k]) === JSON.stringify(before[k])) continue;
    if (k in mine) out[k] = mine[k]; else delete out[k];
  }
  return out;
}

function tell(key, value, meta, before) {
  (listeners.get(key) || []).forEach((fn) => fn(value));
  watchers.forEach((fn) => { try { fn(key, value, meta, before); } catch { /* a watcher never breaks a save */ } });
}

/** Take in what another window saved. */
function takeIn(key) {
  const mark = another(key);
  if (!mark) return;
  if (!cache.has(key)) { own.set(key, mark); return; }
  const adopt = (value) => {
    if (value === undefined || own.get(key) === mark) return;
    own.set(key, mark);
    cache.set(key, value);
    queueMicrotask(() => tell(key, cache.get(key), { fromCloud: true, fromWindow: true }));
  };
  const value = onDisk(key);
  if (value !== undefined) adopt(value);
  else if (isBig(key)) idbGet(key).then((v) => { if (markNow(key) === mark) adopt(v); }).catch(() => {});
}
if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('storage', (e) => { if (e.key?.startsWith('era:@v:')) takeIn(e.key.slice(7)); });
}

function read(key, fallback) {
  takeIn(key);
  if (cache.has(key)) return shaped(cache.get(key), fallback);
  try {
    const raw = localStorage.getItem(`era:${key}`);
    const value = english(key, raw == null ? undefined : JSON.parse(raw));
    if (value !== undefined) cache.set(key, value);
    return shaped(value, fallback);
  } catch {
    return fallback;
  }
}

export function getStore(key, fallback) {
  return read(key, fallback);
}

// When the device's small store is full (a long thesis with its review and
// undo steps), the value goes to the browser's larger database instead, with
// a marker, and is read back before the app starts (preloadStore).
const BIG = (key) => `era:@big:${key}`;
let idbOpen = null;
function idb() {
  if (!idbOpen) {
    idbOpen = new Promise((resolve, reject) => {
      const db = globalThis.indexedDB;
      if (!db) { reject(new Error('no database')); return; }
      const req = db.open('era-store', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return idbOpen;
}

// ---------- safe when the phone goes off ----------
//
// The small store is written at once but reaches the phone's memory some seconds later, so a phone
// that shut down suddenly could lose the last steps (phone test, 25 Dec 2026). Every change is
// therefore also written to the larger database, asked to be on the phone before it answers, a
// moment after it is made. At the next start the newer of the two copies is used.
const TIME = (key) => `era:@t:${key}`;
const META = (key) => `@m:${key}`;
const NOT_KEPT = new Set(['cloud', 'checkCounts', 'saveTrouble']);
const GONE = Symbol('gone');
const owner = () => { const a = cache.has('account') ? cache.get('account') : onDisk('account'); return a?.uid || onDisk('dataOwner') || ''; };
// On a shared browser another tab may have changed accounts while an IDB
// request was pending. Check the on-disk owner too, not just this tab's cache.
const ownsDisk = uid => { const disk = onDisk('dataOwner'); return !disk || disk === uid; };
const toKeep = new Map(); // key -> { value, at, uid, big }
let keepTimer = null;
let writing = Promise.resolve();
let lastTime = 0;

function keepSafe(key, value, big = false) {
  if (NOT_KEPT.has(key)) return; // and saying that nothing can be saved is never itself a thing to save
  lastTime = Math.max(Date.now(), lastTime + 1);
  toKeep.set(key, { value, at: lastTime, uid: owner(), big });
  if (value !== GONE) try { localStorage.setItem(TIME(key), String(lastTime)); } catch { /* full: the database copy counts as the newer one */ }
  if (!keepTimer) keepTimer = setTimeout(writeSafe, 20);
}

/** Write what is waiting to the larger database now. Resolves when it is on the phone. */
export function writeSafe() {
  clearTimeout(keepTimer);
  keepTimer = null;
  if (!toKeep.size) return writing;
  const batch = [...toKeep];
  toKeep.clear();
  const bigOnes = batch.filter(([, x]) => x.big);
  writing = writing.catch(() => {}).then(idb).then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction('kv', 'readwrite', { durability: 'strict' });
    const kv = tx.objectStore('kv');
    for (const [key, x] of batch) {
      if (x.value === GONE) { kv.delete(key); kv.delete(META(key)); } else { kv.put(x.value, key); kv.put({ at: x.at, uid: x.uid }, META(key)); }
    }
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('not written'));
  })).then(() => {
    // Only now that the long value is safe does its older small copy make room.
    for (const [key, item] of bigOnes) if (item.uid === owner() && ownsDisk(item.uid) && cache.get(key) === item.value && (!toKeep.has(key) || toKeep.get(key).big)) try { localStorage.removeItem(`era:${key}`); localStorage.setItem(BIG(key), '1'); } catch { /* blocked */ }
    if (bigOnes.length && cache.get('saveTrouble')) setStore('saveTrouble', null);
  }).catch(() => {
    // A value the small store could not hold and the database refused is not on the phone: say so.
    if (bigOnes.length) setStore('saveTrouble', { at: Date.now() });
  });
  return writing;
}
if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') writeSafe(); });

const isBig = (key) => { try { return Boolean(localStorage.getItem(BIG(key))); } catch { return false; } };
const idbGet = (key) => {
  const uid = owner();
  return idb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction('kv', 'readonly');
    const kv = tx.objectStore('kv');
    const meta = kv.get(META(key)), value = kv.get(key);
    tx.oncomplete = () => resolve(uid === owner() && ownsDisk(uid) && meta.result && (meta.result.uid || '') === uid ? value.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
};

/**
 * Read back, before the app starts, the values too big for the small store, and any change that
 * reached the larger database but not the small store before the phone went off.
 */
export async function preloadStore() {
  let big = [];
  try { big = Object.keys(localStorage).filter((k) => k.startsWith('era:@big:')).map((k) => k.slice(9)); } catch { return; }
  try {
    const db = await idb();
    const ask = (make) => new Promise((resolve) => { try { const req = make(db.transaction('kv', 'readonly').objectStore('kv')); req.onsuccess = () => resolve(req.result); req.onerror = () => resolve(undefined); } catch { resolve(undefined); } });
    const metas = (await ask((kv) => kv.getAllKeys()) || []).filter((k) => String(k).startsWith('@m:')).map((k) => String(k).slice(3));
    const uid = owner();
    if (!ownsDisk(uid)) return;
    const newer = [];
    await Promise.all(metas.filter((key) => !big.includes(key)).map(async (key) => {
      const m = await ask((kv) => kv.get(META(key)));
      if (!m || (m.uid || '') !== uid) return; // another account's copy is never brought back
      let at = 0;
      try { at = Number(localStorage.getItem(TIME(key))) || 0; } catch { /* blocked */ }
      if (m.at > at) newer.push(key);
    }));
    await Promise.all([...big, ...newer].map(async (key) => {
      // The big-store marker alone is not proof that these bytes belong to
      // the current account. Recheck ownership in a single IDB transaction.
      const value = await idbGet(key);
      if (uid !== owner() || !ownsDisk(uid) || value === undefined || (toKeep.has(key) || (cache.has(key) && !newer.includes(key)))) return;
      cache.set(key, value);
      if (newer.includes(key)) { try { localStorage.setItem(`era:${key}`, JSON.stringify(value)); localStorage.setItem(TIME(key), String(Date.now())); } catch { /* the database keeps it */ } }
      (listeners.get(key) || []).forEach((fn) => fn(value)); // read late: whatever is on the screen takes it
    }));
  } catch { /* the small store's copy, if any, is used */ }
}

/** Whether some saved work is only in the larger database, so the app waits for it before it opens. */
export const hasBig = () => { try { return Object.keys(localStorage).some((k) => k.startsWith('era:@big:')); } catch { return false; } };

export function setStore(key, given, meta = {}) {
  let value = english(key, given);
  const mark = another(key);
  const before = cache.has(key) ? cache.get(key) : onDisk(key);
  if (mark && cache.has(key)) {
    const theirs = onDisk(key);
    if (theirs !== undefined) value = mergeWindows(before, value, theirs);
    // Too long for the small store: read it before this window's copy is written, and join them after.
    else if (isBig(key)) idbGet(key).then((v) => { if (v != null) setStore(key, mergeWindows(before, cache.get(key), v), meta); }).catch(() => {});
  }
  // A decision version is withdrawn by an appended event, never by omitting it.
  // Whole-project deletion still clears its per-project key via clearStore.
  if (key.startsWith('projectMemory:') && Array.isArray(before) && Array.isArray(value) && !meta.fromCloud) {
    const now = new Set(idsOf(value));
    const lost = before.filter(x => x?.id != null && !now.has(String(x.id)));
    if (lost.length) value = [...value, ...lost];
  }
  // A project leaves the list only when the person deletes it, never because a page saved an older list.
  if (key === 'projects' && Array.isArray(before) && Array.isArray(value) && !meta.fromCloud) {
    const now = new Set(idsOf(value));
    const lost = before.filter((x) => x?.id != null && !now.has(String(x.id)) && String(x.id) !== String(meta.removed));
    if (lost.length) value = [...value, ...lost];
  }
  cache.set(key, value);
  try {
    localStorage.setItem(`era:${key}`, JSON.stringify(value));
    if (localStorage.getItem(BIG(key))) localStorage.removeItem(BIG(key));
    keepSafe(key, value);
  } catch {
    // Full: it goes to the larger database, and only then does the older copy leave the small store.
    keepSafe(key, value, true);
  }
  if (shared(key)) { const m = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`; own.set(key, m); try { localStorage.setItem(MARK(key), m); } catch { /* full or blocked */ } }
  tell(key, value, meta, before);
}

/** Remove a value completely. */
export function clearStore(key) {
  cache.delete(key);
  own.delete(key);
  try { localStorage.removeItem(MARK(key)); } catch { /* blocked */ }
  // A value too big for the small store sits in the larger database: remove it there too,
  // or it is read back on the next start (a long thesis left for the next account).
  try { localStorage.removeItem(`era:${key}`); localStorage.removeItem(BIG(key)); localStorage.removeItem(TIME(key)); } catch { /* blocked */ }
  keepSafe(key, GONE);
  (listeners.get(key) || []).forEach((fn) => fn(undefined));
}

/** Every key this device holds, in the small store and the larger one. */
export function storedKeys() {
  const out = new Set(cache.keys());
  try {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith('era:@v:') || k.startsWith('era:@t:')) continue;
      if (k.startsWith('era:@big:')) out.add(k.slice(9));
      else if (k.startsWith('era:')) out.add(k.slice(4));
    }
  } catch { /* blocked */ }
  return [...out];
}

/**
 * Remove everything on this device except the keys kept for the device itself
 * (its settings, sign-in state). Used when another account signs in or the
 * person signs out, so each account sees only its own projects and files.
 */
export function clearAllExcept(keep = []) {
  const kept = new Set(keep);
  for (const key of storedKeys()) if (!kept.has(key)) clearStore(key);
  // And whatever only the larger database still holds.
  writing = writeSafe().then(idb).then((db) => new Promise((resolve) => {
    const kv = db.transaction('kv', 'readwrite').objectStore('kv');
    const req = kv.getAllKeys();
    req.onsuccess = () => { for (const k of req.result || []) if (!kept.has(String(k).replace(/^@m:/, '')) && !cache.has(String(k).replace(/^@m:/, ''))) kv.delete(k); resolve(); };
    req.onerror = () => resolve();
  })).catch(() => {});
}

export function useStore(key, fallback) {
  const [value, setValue] = useState(() => read(key, fallback));
  useEffect(() => {
    const fn = (v) => setValue(shaped(v, fallback));
    if (!listeners.has(key)) listeners.set(key, []);
    listeners.get(key).push(fn);
    return () => listeners.set(key, listeners.get(key).filter((f) => f !== fn));
  }, [key]);
  const update = (next) => setStore(key, typeof next === 'function' ? next(read(key, fallback)) : next);
  return [value, update];
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
