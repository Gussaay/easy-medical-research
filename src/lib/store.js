// Tiny localStorage store, same pattern as The Disciplined: every
// value persists immediately under era:<key> and components subscribe
// through a hook. cloud.js listens through onStoreChange to keep the
// person's keys, projects and library in their account when signed in.
import { useEffect, useState } from 'react';

const cache = new Map();
const listeners = new Map();
const watchers = new Set();

/** Hear every change: fn(key, value, meta). meta.fromCloud marks a change that came from the account. */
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

function read(key, fallback) {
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
  const value = english(key, given);
  cache.set(key, value);
  try {
    localStorage.setItem(`era:${key}`, JSON.stringify(value));
    if (localStorage.getItem(BIG(key))) localStorage.removeItem(BIG(key));
  } catch {
    // Full: keep it in the larger database and mark where it is.
    try { localStorage.removeItem(`era:${key}`); localStorage.setItem(BIG(key), '1'); } catch { /* blocked */ }
    idbPut(key, value);
  }
  (listeners.get(key) || []).forEach((fn) => fn(value));
  watchers.forEach((fn) => { try { fn(key, value, meta); } catch { /* a watcher never breaks a save */ } });
}

/** Remove a value completely. */
export function clearStore(key) {
  cache.delete(key);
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
