// Every tool's work is kept automatically, so nothing has to be done twice
// (owner, 2026-12-16: "any work done in any tool saved automatically to avoid
// duplication of effort, with ability to delete").
//  - Results (an AI answer, a check's report) go to 'toolWork', which follows
//    the account like projects do. With a project picked, the entry carries it.
//    The same result twice is kept once, with its newer time.
//  - What is typed into a tool's main box is kept as a draft on this device,
//    so leaving the page and coming back finds it there.
// Each saved item can be deleted, after a confirm.
import { useEffect, useRef, useState } from 'react';
import { getStore, setStore, uid } from './store.js';

export const WORK_KEY = 'toolWork';
export const MAX_WORK = 300;
const MAX_TEXT = 60000;

/** A short fingerprint of a text, to tell the same result from a new one. */
export function fingerprint(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  let h = 2166136261;
  for (let i = 0; i < t.length; i += 1) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); }
  return `${t.length}:${(h >>> 0).toString(36)}`;
}

/** The list after keeping one more result: the same text for the same tool is kept once, newest first. */
export function withWork(list, { tool, title = '', text, projectId = null, label = '' }, now = Date.now()) {
  const body = String(text || '').trim();
  const all = Array.isArray(list) ? list.filter((x) => x && x.id) : [];
  if (!tool || body.length < 20) return all;
  const fp = fingerprint(body);
  const same = all.find((x) => x.tool === tool && x.fp === fp);
  if (same) {
    const kept = { ...same, updatedAt: now, projectId: same.projectId || projectId || null };
    return [kept, ...all.filter((x) => x !== same)];
  }
  const entry = { id: uid(), tool, title: String(title).slice(0, 120), label: String(label).slice(0, 120), text: body.slice(0, MAX_TEXT),
    fp, projectId: projectId || null, createdAt: now, updatedAt: now };
  return [entry, ...all].slice(0, MAX_WORK);
}

/** Keep a result. Returns the saved entry's id, or '' when nothing was kept. */
export function saveWork(item) {
  const before = getStore(WORK_KEY, []) || [];
  const next = withWork(before, item);
  if (next === before || next.length === 0) return '';
  setStore(WORK_KEY, next);
  return next[0]?.id || '';
}

/** Delete one saved result. */
export function deleteWork(id) {
  setStore(WORK_KEY, (getStore(WORK_KEY, []) || []).filter((x) => x && x.id !== id));
}

/** The saved results of one tool (its page path), newest first, optionally of one project. */
export function workFor(list, tool, projectId = undefined) {
  return (Array.isArray(list) ? list : []).filter((x) => x && x.tool === tool && (projectId === undefined || !projectId || x.projectId === projectId))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

// ---- Drafts: what was typed in a tool, kept on this device ----
const DRAFTS = 'toolDrafts';

/** Like useState for a tool's main box, but what is typed is kept until it is cleared. */
export function useDraft(key, initial = '') {
  const [value, setValue] = useState(() => {
    const d = (getStore(DRAFTS, {}) || {})[key];
    return typeof d === 'string' && d ? d : initial;
  });
  const timer = useRef(null);
  useEffect(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const all = { ...(getStore(DRAFTS, {}) || {}) };
      if (value && String(value).trim()) all[key] = String(value).slice(0, MAX_TEXT); else delete all[key];
      setStore(DRAFTS, all);
    }, 400);
    return () => clearTimeout(timer.current);
  }, [key, value]);
  return [value, setValue];
}
