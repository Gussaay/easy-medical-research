// Words being typed, kept on the device with every key press, so a phone that shuts down in the
// middle of a sentence loses none of it (phone test, 25 Dec 2026). They are dropped once saved.
import { getStore, setStore } from './store.js';

const KEY = 'typing';
const all = () => { const v = getStore(KEY, {}); return v && typeof v === 'object' ? v : {}; };

export const typedWords = (key) => all()[key]?.v;

/** Keep what is being typed; undefined drops it. The oldest go past 40. */
export function keepTyping(key, value) {
  const now = { ...all() };
  if (value === undefined) { if (!(key in now)) return; delete now[key]; } else now[key] = { v: value, at: Date.now() };
  const keys = Object.keys(now).sort((a, b) => now[b].at - now[a].at);
  for (const k of keys.slice(40)) delete now[k];
  setStore(KEY, now);
}

/** Paragraphs typed in a project's document and never saved: [{ id, base, text }]. */
export const typingInDoc = (projectId) => `doc:${projectId}`;
