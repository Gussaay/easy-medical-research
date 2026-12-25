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
function idbPut(key, value) {
  idb().then((db) => { db.transaction('kv', 'readwrite').objectStore('kv').put(value, key); }).catch(() => {});
}
const isBig = (key) => { try { return Boolean(localStorage.getItem(BIG(key))); } catch { return false; } };
const idbGet = (key) => idb().then((db) => new Promise((resolve, reject) => {
  const req = db.transaction('kv', 'readonly').objectStore('kv').get(key);
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
}));
function idbDelete(key) {
  idb().then((db) => { db.transaction('kv', 'readwrite').objectStore('kv').delete(key); }).catch(() => {});
}

/** Read back the values that were too big for the small store. Call once before the app starts. */
export async function preloadStore() {
  let keys = [];
  try { keys = Object.keys(localStorage).filter((k) => k.startsWith('era:@big:')).map((k) => k.slice(9)); } catch { return; }
  if (!keys.length) return;
  try {
    const db = await idb();
    await Promise.all(keys.map((key) => new Promise((resolve) => {
      const req = db.transaction('kv', 'readonly').objectStore('kv').get(key);
      req.onsuccess = () => { if (req.result !== undefined && !cache.has(key)) cache.set(key, req.result); resolve(); };
      req.onerror = () => resolve();
    })));
  } catch { /* the small store's copy, if any, is used */ }
}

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
  } catch {
    // Full: keep it in the larger database and mark where it is.
    try { localStorage.removeItem(`era:${key}`); localStorage.setItem(BIG(key), '1'); } catch { /* blocked */ }
    idbPut(key, value);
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
  let big = false;
  try { localStorage.removeItem(`era:${key}`); big = Boolean(localStorage.getItem(BIG(key))); localStorage.removeItem(BIG(key)); } catch { /* blocked */ }
  if (big) idbDelete(key);
  (listeners.get(key) || []).forEach((fn) => fn(undefined));
}

/** Every key this device holds, in the small store and the larger one. */
export function storedKeys() {
  const out = new Set(cache.keys());
  try {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith('era:@v:')) continue;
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
