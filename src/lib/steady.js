// Same input, same answer (Dr Qusay, 17 Dec 2026: "why does the same app give
// different analysis for the same research paper or data? Try to solve it").
// Three parts, the same rule the research agent follows (agent-functions/core/llm.js):
//   1. every AI call runs at temperature 0 with one fixed seed (ai.js, functions/index.js);
//   2. an answer is kept under a fingerprint of the exact question, so the same
//      chapter text gives back the same suggestions, also after a delete and a
//      re-upload on this device; "Read it again" is the one way to ask afresh;
//   3. a long text is read by one model, not a different model per part.
// The kept answers live in the browser's database on this device only, and are
// cleared with the rest of the device's work when another account signs in.

export const AI_SEED = 20261217;
export const AI_TEMPERATURE = 0;

/** A short, stable fingerprint of a text (FNV-1a, 52 bits), the same on every device. */
export function fingerprint(text = '') {
  const s = String(text);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return `${s.length.toString(36)}-${h1.toString(36)}${(h2 & 0xfffff).toString(36)}`;
}

/** The key an answer is kept under: the question, and the kind of work it is for. */
export const answerKey = (prompt, kind = 'ai') => `${kind}:${fingerprint(prompt)}`;

/**
 * The fingerprint of one reading: the question, the review version, the pinned AI and model,
 * its settings, and the round (Read it again is round 1, 2…; earlier rounds stay kept).
 */
export const readingKey = (prompt, { version = 0, round = 0, plan = {} } = {}) =>
  `review${version}.r${round}:${fingerprint(`${prompt}\n§${plan.provider || ''}|${plan.model || ''}|t${plan.temperature ?? ''}|s${plan.seed ?? ''}`)}`;

const DB = 'era-steady';
const STORE = 'answers';
const KEEP = 600;
let opened = null;
const memory = new Map();

function db() {
  if (!opened) {
    opened = new Promise((resolve, reject) => {
      const idb = globalThis.indexedDB;
      if (!idb) { reject(new Error('no database')); return; }
      const req = idb.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    opened.catch(() => { opened = null; });
  }
  return opened;
}

/** The kept answer for this key: { text, by, at }, or null. */
export async function keptAnswer(key) {
  if (memory.has(key)) return memory.get(key);
  try {
    const d = await db();
    const hit = await new Promise((resolve) => {
      const req = d.transaction(STORE, 'readonly').objectStore(STORE).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
    if (hit) memory.set(key, hit);
    return hit;
  } catch {
    return null;
  }
}

/** Keep an answer. Past KEEP answers, the oldest go first. */
export async function keepAnswer(key, text, by = '') {
  const value = { text, by, at: Date.now() };
  memory.set(key, value);
  try {
    const d = await db();
    const store = d.transaction(STORE, 'readwrite').objectStore(STORE);
    store.put(value, key);
    const count = store.count();
    count.onsuccess = () => {
      if (count.result <= KEEP) return;
      const all = d.transaction(STORE, 'readwrite').objectStore(STORE);
      const keys = all.getAllKeys();
      const vals = all.getAll();
      vals.onsuccess = () => {
        const order = vals.result.map((v, i) => [keys.result?.[i], v?.at || 0]).sort((a, b) => a[1] - b[1]);
        order.slice(0, order.length - KEEP).forEach(([k]) => { if (k != null) all.delete(k); });
      };
    };
  } catch { /* kept in memory for this visit */ }
}

/** Forget every kept answer on this device (another account signs in, or the person asks). */
export async function clearAnswers() {
  memory.clear();
  try {
    const d = await db();
    d.transaction(STORE, 'readwrite').objectStore(STORE).clear();
  } catch { /* nothing kept */ }
}
