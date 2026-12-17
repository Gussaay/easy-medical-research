// Same input, same answer (Dr Qusay, 17 Dec 2026: "why does the same app give
// different analysis for the same research paper or data? Try to solve it").
// Four parts, the same rule the research agent follows (agent-functions/core/llm.js):
//   1. every AI call runs at temperature 0 with one fixed seed (ai.js, functions/index.js);
//   2. an answer is kept under a fingerprint of the exact question, so the same
//      chapter text gives back the same suggestions; "Read it again" is the one
//      way to ask afresh;
//   3. a long text is read by one model, not a different model per part (pinned.js);
//   4. a reading is kept in the person's account, not only on the device that made
//      it (developer review, 17 Dec 2026): 'readings:<project id>', synced by
//      cloud.js and deleted with the project, holding one record per reading
//      keyed by the paper's text, the pinned AI and the round. Every device reads
//      the same record, and the record says which model answered and when.
// The device keeps a copy in its own database as a cache (it works offline and
// before the account answers); the account's copy is the source of truth.

import { getStore, setStore } from './store.js';
import {
  fingerprint, pickReading, pruneRecords, readingStoreKey, recordOf, withRecord,
} from './shared.js';

export { fingerprint } from './shared.js';

export const AI_SEED = 20261217;
export const AI_TEMPERATURE = 0;

/** The key an answer is kept under: the question, and the kind of work it is for. */
export const answerKey = (prompt, kind = 'ai') => `${kind}:${fingerprint(prompt)}`;

/**
 * The fingerprint of one reading: the question, the review version, the pinned AI and model,
 * its settings, and the round (Read it again is round 1, 2…; earlier rounds stay kept).
 */
export const readingKey = (prompt, { version = 0, round = 0, plan = {} } = {}) =>
  `review${version}.r${round}:${fingerprint(`${prompt}\n§${plan.provider || ''}|${plan.model || ''}|t${plan.temperature ?? ''}|s${plan.seed ?? ''}`)}`;

/** A reading key (kept in the account) rather than an ordinary kept answer (kept on the device only). */
export const isReadingKey = (key) => /^review\d+\.r\d+:/.test(String(key));

// ---------- the account's copy ----------

/** How many readings one project keeps in its account value; the oldest go first. */
const KEEP = 300;

/** The readings kept for one project, as the account holds them. */
export const readingsOf = (projectId) => (projectId ? getStore(readingStoreKey(projectId), {}) || {} : {});

/** The reading kept for this key in the project's account value, or null. */
export const sharedReading = (projectId, key) => recordOf(readingsOf(projectId), key);

/** Forget every reading of one project, here and (through cloud.js) in the account. */
export async function forgetReadings(projectId) {
  if (!projectId) return;
  const keys = Object.keys(readingsOf(projectId));
  setStore(readingStoreKey(projectId), {});
  for (const key of keys) { memory.delete(key); await deviceDelete(key); }
}

// ---------- the device's copy (a cache) ----------

const DB = 'era-steady';
const STORE = 'answers';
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

async function deviceRecord(key) {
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

function devicePut(key, value) {
  memory.set(key, value);
  try {
    db().then((d) => d.transaction(STORE, 'readwrite').objectStore(STORE).put(value, key)).catch(() => {});
  } catch { /* kept in memory for this visit */ }
}

async function deviceDelete(key) {
  try {
    const d = await db();
    d.transaction(STORE, 'readwrite').objectStore(STORE).delete(key);
  } catch { /* nothing kept */ }
}

// ---------- reading and keeping ----------

/**
 * The kept answer for this key: { text, at, provider, model, version, round, replay, from },
 * or null. The account's record comes first; the device's cached copy is the fallback,
 * and is sent to the account as soon as it is found there, so the next device sees it.
 */
export async function keptAnswer(key, { projectId = '' } = {}) {
  const shared = isReadingKey(key) && projectId ? readingsOf(projectId) : {};
  const hit = pickReading(shared, { [key]: await deviceRecord(key) }, key);
  if (!hit) return null;
  if (hit.from === 'device' && isReadingKey(key) && projectId) {
    // Read on this device before the reading reached the account: send it now.
    const map = readingsOf(projectId);
    if (!recordOf(map, key)?.text) {
      setStore(readingStoreKey(projectId), pruneRecords(withRecord(map, key, hit.record), KEEP));
    }
  }
  return { ...hit.record, replay: hit.replay, from: hit.from };
}

/**
 * Keep an answer. A reading (a review's section) also goes to the account under its project,
 * so every device gets the same reading; any other kept answer stays on this device.
 * record: { projectId, paper, provider, model, version, round, temperature, seed, at }.
 */
export async function keepAnswer(key, text, record = {}) {
  const meta = typeof record === 'string' ? { by: record } : (record && typeof record === 'object' ? record : {});
  const value = { ...meta, text, at: meta.at || Date.now() };
  devicePut(key, value);
  const projectId = meta.projectId || '';
  if (isReadingKey(key) && projectId) {
    const map = readingsOf(projectId);
    setStore(readingStoreKey(projectId), pruneRecords(withRecord(map, key, value), KEEP));
  }
}

/** Forget every kept answer on this device (another account signs in, or the person asks). */
export async function clearAnswers() {
  memory.clear();
  try {
    const d = await db();
    d.transaction(STORE, 'readwrite').objectStore(STORE).clear();
  } catch { /* nothing kept */ }
}
