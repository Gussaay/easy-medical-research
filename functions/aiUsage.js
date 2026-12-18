// Folding the AI call log into small aggregate documents, and pruning them.
//
// The per-person log (aiCalls/{uid}, capped at a hundred entries) is for the
// router's ranking. The admin page never reads it: a scheduled function folds
// every new entry into a handful of aggregate documents, so opening the page
// costs a few small reads whatever the traffic was, and the aggregates are what
// the page shows.
//
// One call folds into four views, all keyed and all incremented:
//   day    aiUsageDaily/{YYYY-MM-DD}   totals, shared vs personal, failures
//   key    aiUsageKeys/{keyId}         calls, failures, latency, rate limits, quota walls
//   model  aiUsageModels/{modelId}     calls, ok rate, latency, accepted vs rejected
//   task   aiUsageTasks/{taskId}       the same, so the expensive task is obvious
//
// Retention: the daily documents are kept for RETENTION_DAYS and pruned by the
// same scheduled run. Key, model and task documents are counters, not history:
// they are kept, because they are the running picture, and they are bounded by
// the number of keys, models and tasks that exist.

export const RETENTION_DAYS = 30;

/** Which key answered: the app's shared pool, or a person's own key. */
export function keyIdOf(entry = {}) {
  const provider = String(entry.provider || 'unknown');
  const own = entry.key === 'personal' || entry.ownKey === true;
  return `${own ? 'personal' : 'shared'}:${provider}`;
}

/** The day of a call in Cairo time, the day the app counts in. */
export function dayOf(at) {
  const d = at ? new Date(at) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
}

const bump = (target, field, by = 1) => { target[field] = (Number(target[field]) || 0) + by; };

/**
 * One folded call, as four partial documents. The caller merges these into the
 * stored documents with increments, so two runs folding at once cannot lose a
 * count. Values are plain numbers, ready for FieldValue.increment.
 */
export function foldEntry(entry = {}) {
  const day = dayOf(entry.at);
  const keyId = keyIdOf(entry);
  const modelId = String(entry.model || entry.provider || 'unknown').replace(/[^\w.-]+/g, '_');
  const taskId = String(entry.task || entry.capability || 'unknown').replace(/[^\w.-]+/g, '_');
  const ms = Math.max(0, Math.round(Number(entry.ms) || 0));
  const ok = entry.ok !== false;
  const shared = keyId.startsWith('shared:');

  const dayDoc = { calls: 1, ms, ok: ok ? 1 : 0, failed: ok ? 0 : 1, shared: shared ? 1 : 0, personal: shared ? 0 : 1 };
  const keyDoc = { calls: 1, failures: ok ? 0 : 1, ms, rateLimited: entry.wall === 'rate' ? 1 : 0, quotaWall: entry.wall === 'quota' ? 1 : 0 };
  const modelDoc = { calls: 1, ok: ok ? 1 : 0, ms, accepted: entry.accepted === true ? 1 : 0, rejected: entry.accepted === false ? 1 : 0 };
  const taskDoc = { calls: 1, failures: ok ? 0 : 1, ms, accepted: entry.accepted === true ? 1 : 0, rejected: entry.accepted === false ? 1 : 0 };

  return { day, keyId, modelId, taskId, dayDoc, keyDoc, modelDoc, taskDoc };
}

/**
 * Fold a whole batch of calls into one plan: which documents to increment, and
 * by how much. A batch of a thousand calls becomes a handful of writes.
 */
export function foldBatch(entries = []) {
  const days = new Map();
  const keys = new Map();
  const models = new Map();
  const tasks = new Map();
  const runsByTask = new Map();
  const add = (map, id, patch) => {
    const cur = map.get(id) || {};
    for (const [k, v] of Object.entries(patch)) bump(cur, k, v);
    map.set(id, cur);
  };
  for (const entry of entries) {
    const f = foldEntry(entry);
    if (!f.day) continue;
    add(days, f.day, f.dayDoc);
    add(keys, f.keyId, f.keyDoc);
    add(models, f.modelId, f.modelDoc);
    add(tasks, f.taskId, f.taskDoc);
    // A review is many calls: count the distinct runs a task was asked for in
    // this batch, so the page can say what one review costs.
    if (entry.run) {
      const seen = runsByTask.get(f.taskId) || new Set();
      seen.add(String(entry.run));
      runsByTask.set(f.taskId, seen);
    }
  }
  return {
    days: [...days.entries()].map(([id, patch]) => ({ id, patch })),
    keys: [...keys.entries()].map(([id, patch]) => ({ id, patch })),
    models: [...models.entries()].map(([id, patch]) => ({ id, patch })),
    tasks: [...tasks.entries()].map(([id, patch]) => ({
      id,
      patch: { ...patch, runs: (runsByTask.get(id) || new Set()).size },
    })),
    count: entries.length,
  };
}

/** Daily documents older than the retention window, to delete. */
export function expiredDays(existingIds = [], { now = new Date(), days = RETENTION_DAYS } = {}) {
  const cutoff = new Date(now.getTime() - days * 86400000).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
  return existingIds.filter((id) => /^\d{4}-\d{2}-\d{2}$/.test(id) && id < cutoff);
}

/** The average latency of a stored document, for the page. */
export const averageMs = (doc) => {
  const calls = Number(doc?.calls) || 0;
  return calls ? Math.round((Number(doc?.ms) || 0) / calls) : 0;
};
