// Finds the sentences that cite a paper and labels each one supporting,
// contrasting or mentioning, in batches, saved after each batch. Kept on
// this device ('citeStances', by DOI); the researcher's own labels are kept
// with them and are never overwritten by a new run.
import { hasKey } from './ai.js';
import { getStore, setStore } from './store.js';
import { citingSentences } from './sources.js';
import { askJson, clearStop, isStopped, pauseItem, setReadingLive, useReadingLive } from './readingrunner.js';
import { contextRows, stanceFromReply, stancePrompt } from './stance.js';

export { useReadingLive as useStanceLive };
const language = () => ((getStore('settings', {}) || {}).lang === 'ar' ? 'Arabic' : 'English');
const KEY = 'citeStances';
const BATCH = 20;

export const normDoi = (doi) => String(doi || '').trim().toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, '').replace(/^doi:\s*/, '');
export const liveIdOf = (doi) => `stance:${normDoi(doi)}`;
export const stanceEntry = (doi) => (getStore(KEY, {}) || {})[normDoi(doi)] || null;

function patch(doi, fn) {
  const all = getStore(KEY, {}) || {};
  const k = normDoi(doi);
  const next = fn(all[k] || null);
  setStore(KEY, { ...all, [k]: { ...next, updatedAt: Date.now() } });
  return next;
}

/** The researcher's own label for one citing sentence ('' takes it back to the AI's). */
export function setStance(doi, rowId, stance) {
  patch(doi, (e) => ({ ...e, rows: (e?.rows || []).map((r) => (r.id === rowId ? { ...r, user: stance || undefined } : r)) }));
}

const running = new Set();

/**
 * Fetches the citing sentences (fresh each time, keeping the labels already
 * given), then asks the AI to label those still without one. labelOnly skips
 * the AI step. Returns the entry.
 */
export async function runStance(doi, { title = '', year = null, max = 300, labelOnly = false, labelMax = Infinity } = {}) {
  const k = normDoi(doi);
  const id = liveIdOf(k);
  if (!k || running.has(id)) return stanceEntry(k);
  running.add(id);
  clearStop(id);
  try {
    patch(k, (e) => ({ ...(e || {}), doi: k, title: title || e?.title || '', year: year || e?.year || null, state: 'fetching', error: '' }));
    setReadingLive(id, { step: 'fetch:0:0', wait: null });
    const got = await citingSentences(k, max, (papers, sentences) => setReadingLive(id, { step: `fetch:${papers}:${sentences}`, wait: null }));
    const old = new Map((stanceEntry(k)?.rows || []).map((r) => [r.id, r]));
    const rows = contextRows(got.entries).map((r) => {
      const was = old.get(r.id);
      return was ? { ...r, ai: was.ai, reason: was.reason, user: was.user } : r;
    });
    patch(k, (e) => ({ ...e, rows, citing: got.total, fetchError: got.error || '', fetchedAt: Date.now(), state: labelOnly || !hasKey() ? 'done' : 'labelling' }));
    if (labelOnly || !hasKey()) return stanceEntry(k);
    const todo = rows.filter((r) => !r.ai).slice(0, labelMax);
    for (let i = 0; i < todo.length; i += BATCH) {
      if (isStopped(id)) throw new Error('stopped');
      const batch = todo.slice(i, i + BATCH);
      const reply = await askJson(id, () => stancePrompt({ cited: { title, year }, rows: batch, language: language() }), `label:${i + 1}:${todo.length}`);
      const labels = stanceFromReply(reply, batch);
      patch(k, (e) => ({ ...e, rows: e.rows.map((r) => (labels[r.id] ? { ...r, ...labels[r.id] } : r)) }));
    }
    return patch(k, (e) => ({ ...e, state: 'done' }));
  } catch (e) {
    const stopped = e.message === 'stopped';
    return patch(k, (x) => ({ ...x, state: stopped ? 'paused' : 'error', error: stopped ? '' : (e?.message || String(e)) }));
  } finally {
    running.delete(id);
    setReadingLive(id, null);
  }
}

export const stopStance = (doi) => pauseItem(liveIdOf(doi));
