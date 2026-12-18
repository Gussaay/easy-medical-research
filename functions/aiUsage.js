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
/**
 * Why a call failed, in one word the page can add up: a provider refusal, a
 * timeout, an answer that could not be read, or a retry. Anything else is
 * 'other', so the totals always reconcile.
 */
export function causeOf(entry = {}) {
  if (entry.ok !== false) return '';
  const why = `${entry.wall || ''} ${entry.why || ''}`.toLowerCase();
  if (entry.wall === 'quota' || /refus|denied|rejected|403|401|allowance/.test(why)) return 'refusal';
  if (/timeout|timed out|too long|abort/.test(why)) return 'timeout';
  if (/parse|could not be read|empty|unintelligible|json/.test(why)) return 'unintelligible';
  if (/retry|again/.test(why)) return 'retry';
  return 'other';
}

/** Who answered: the rules, or a model. This is the number that must fall. */
export const answeredByOf = (entry = {}) => (entry.answeredBy === 'rules' || entry.provider === 'rules' ? 'rules' : 'model');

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
  const by = answeredByOf(entry);
  const cause = causeOf(entry);
  const taskDoc = {
    calls: 1, failures: ok ? 0 : 1, ms,
    accepted: entry.accepted === true ? 1 : 0, rejected: entry.accepted === false ? 1 : 0,
    // the most important pair on the page: what rules settled, and what had to
    // reach a model. The second must fall over time.
    rules: by === 'rules' ? 1 : 0,
    model: by === 'model' ? 1 : 0,
    fellBack: entry.fellBack ? 1 : 0,
  };
  if (cause) taskDoc[`cause_${cause}`] = 1;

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
  const taskModels = new Map();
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
    // who did what: calls per model per task, so a router parked on the most
    // expensive model is visible rather than inferred
    add(taskModels, `${f.modelId}__${f.taskId}`, { calls: 1, ok: entry.ok === false ? 0 : 1, ms: f.dayDoc.ms });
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
    taskModels: [...taskModels.entries()].map(([id, patch]) => ({ id, patch })),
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


/** The share of calls that reached a model rather than being settled by rules. */
export const modelShare = (doc) => {
  const calls = Number(doc?.calls) || 0;
  return calls ? (Number(doc?.model) || 0) / calls : 0;
};

/**
 * Whether the rollup should raise an alert. Two things matter: the share of
 * calls that had to reach a model (rules not settling what they should), and the
 * failure rate. A threshold crossed is a message to the owner, not a page he has
 * to remember to open (19 Dec 2026).
 */
export function alertFor(totals = {}, { modelShare: maxModelShare = 0.75, failureRate: maxFailureRate = 0.2 } = {}) {
  const calls = Number(totals.calls) || 0;
  if (calls < 20) return { alert: false, reasons: [], calls };   // too little to judge
  const model = Number(totals.model) || 0;
  const failed = Number(totals.failed) || 0;
  const reasons = [];
  if (model / calls > maxModelShare) reasons.push({ kind: 'model-share', value: Number((model / calls).toFixed(2)), threshold: maxModelShare });
  if (failed / calls > maxFailureRate) reasons.push({ kind: 'failure-rate', value: Number((failed / calls).toFixed(2)), threshold: maxFailureRate });
  return { alert: reasons.length > 0, reasons, calls };
}

/**
 * The baseline: one row per release, compared with the row before it. A number
 * with nothing to compare it to cannot show a regression, which is the whole
 * point of watching it (19 Dec 2026).
 */
export function compareToBaseline(current = {}, previous = null) {
  const keys = ['calls', 'model', 'failed', 'ms'];
  const out = { changed: {}, rose: [], fell: [] };
  if (!previous) return { ...out, first: true };
  for (const key of keys) {
    const now = Number(current[key]) || 0;
    const before = Number(previous[key]) || 0;
    if (now === before) continue;
    out.changed[key] = now - before;
    if (now > before) out.rose.push(key); else out.fell.push(key);
  }
  const shareNow = modelShare(current);
  const shareBefore = modelShare(previous);
  out.modelShare = { now: Number(shareNow.toFixed(3)), before: Number(shareBefore.toFixed(3)), rose: shareNow > shareBefore };
  return out;
}
