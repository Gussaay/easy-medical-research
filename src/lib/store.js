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

function read(key, fallback) {
  if (cache.has(key)) return cache.get(key);
  try {
    const raw = localStorage.getItem(`era:${key}`);
    const value = raw == null ? fallback : JSON.parse(raw);
    cache.set(key, value);
    return value;
  } catch {
    return fallback;
  }
}

export function getStore(key, fallback) {
  return read(key, fallback);
}

export function setStore(key, value, meta = {}) {
  cache.set(key, value);
  try { localStorage.setItem(`era:${key}`, JSON.stringify(value)); } catch { /* full/blocked */ }
  (listeners.get(key) || []).forEach((fn) => fn(value));
  watchers.forEach((fn) => { try { fn(key, value, meta); } catch { /* a watcher never breaks a save */ } });
}

/** Remove a value completely. */
export function clearStore(key) {
  cache.delete(key);
  try { localStorage.removeItem(`era:${key}`); } catch { /* blocked */ }
  (listeners.get(key) || []).forEach((fn) => fn(undefined));
}

export function useStore(key, fallback) {
  const [value, setValue] = useState(() => read(key, fallback));
  useEffect(() => {
    const fn = (v) => setValue(v === undefined ? fallback : v);
    if (!listeners.has(key)) listeners.set(key, []);
    listeners.get(key).push(fn);
    return () => listeners.set(key, listeners.get(key).filter((f) => f !== fn));
  }, [key]);
  const update = (next) => setStore(key, typeof next === 'function' ? next(read(key, fallback)) : next);
  return [value, update];
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
