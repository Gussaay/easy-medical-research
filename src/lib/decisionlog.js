// What answered each task, with which model, and why.
//
// The owner asked to open the admin page and see what the app spent and what it
// spent it on (18 Dec 2026). Every call records one line: the task, whether
// rules or a model answered, the provider and model, the reason the router
// gave, and how long it took. Rules answers are recorded too - a task that
// stopped calling a model is exactly what the log is for.
//
// Kept on the device for now (bounded), so the panel can show this device's
// spend without a server write; a server-side roll-up comes with the router.

const KEY = 'era:aiDecisions';
const KEEP = 500;

const memory = [];

const store = () => {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
};

/** One line per answered task. Never throws: a log must not break a call. */
export function record(entry) {
  entry = entry || {};
  const row = {
    at: Date.now(),
    task: String(entry.task || 'unknown'),
    answeredBy: entry.answeredBy === 'rules' ? 'rules' : 'model',
    provider: entry.provider || '',
    model: entry.model || '',
    why: String(entry.why || '').slice(0, 200),
    ms: Number(entry.ms) || 0,
    chars: Number(entry.chars) || 0,
  };
  memory.push(row);
  const s = store();
  if (s) {
    try {
      const kept = read().concat([row]).slice(-KEEP);
      s.setItem(KEY, JSON.stringify(kept));
    } catch { /* full or blocked: the memory copy still serves this session */ }
  }
  return row;
}

/** The log, newest last. */
export function read() {
  const s = store();
  if (!s) return memory.slice();
  try {
    const parsed = JSON.parse(s.getItem(KEY) || '[]');
    return Array.isArray(parsed) ? parsed : memory.slice();
  } catch { return memory.slice(); }
}

export function clear() {
  memory.length = 0;
  const s = store();
  if (s) { try { s.removeItem(KEY); } catch { /* nothing to clear */ } }
}

/**
 * What was spent, and on what: totals by task and by model, and how much of the
 * work rules answered without a model at all.
 */
export function summary(rows = read()) {
  const byTask = {};
  const byModel = {};
  let rules = 0;
  for (const r of rows) {
    const t = byTask[r.task] || { task: r.task, calls: 0, rules: 0, ms: 0, chars: 0 };
    t.calls += 1; t.ms += r.ms; t.chars += r.chars;
    if (r.answeredBy === 'rules') { t.rules += 1; rules += 1; }
    byTask[r.task] = t;
    if (r.answeredBy === 'model') {
      const key = `${r.provider || 'unknown'}:${r.model || 'unknown'}`;
      const m = byModel[key] || { key, provider: r.provider, model: r.model, calls: 0, ms: 0 };
      m.calls += 1; m.ms += r.ms;
      byModel[key] = m;
    }
  }
  return {
    total: rows.length,
    rules,
    model: rows.length - rules,
    rulesShare: rows.length ? Math.round((rules / rows.length) * 100) : 0,
    byTask: Object.values(byTask).sort((a, b) => b.calls - a.calls),
    byModel: Object.values(byModel).sort((a, b) => b.calls - a.calls),
  };
}
