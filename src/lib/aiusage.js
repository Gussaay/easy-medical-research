// What the AI use log says about the app, not what it cost.
//
// The owner asked to track key use in detail "to capture any need for
// improvement" (18 Dec 2026). A spend report tells him what he paid; this has to
// tell him what to change. So the analysis answers four questions and then says,
// in one line, whether the app is behaving worse than it was:
//   1. where calls are wasted - rules answered vs a model called because the
//      rules were unsure (a to-do list for the deterministic layer);
//   2. where the app fails - refusals, timeouts, parse failures and retries,
//      grouped by reason, because a model that cannot hold a format is a
//      routing problem;
//   3. which model does what, per task, so a router choosing badly is visible;
//   4. how long each task takes, so forty seconds sits next to two.
//
// Two rules about honesty, both the owner's:
//   - every number is measured, never inferred: a metric the log cannot supply
//     comes back as null with the reason in `missing`, not as a zero;
//   - the panel must make a regression obvious, so `alerts` compares the recent
//     window with the one before it and says nothing at all when there is not
//     enough data to compare.

const pct = (n, d) => (d ? Math.round((n / d) * 100) : null);

const quantile = (values, q) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const at = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * q)));
  return sorted[at];
};

/** Calls per task, with how many the rules answered and how many fell back. */
export function byTask(rows = []) {
  const map = new Map();
  for (const r of rows) {
    const cur = map.get(r.task) || { task: r.task, rules: 0, model: 0, fellBack: 0, failures: 0, ms: [] };
    if (r.answeredBy === 'rules') cur.rules += 1; else cur.model += 1;
    if (r.fellBack) cur.fellBack += 1;
    if (r.outcome && r.outcome !== 'ok') cur.failures += 1;
    if (Number(r.ms) > 0) cur.ms.push(Number(r.ms));
    map.set(r.task, cur);
  }
  return [...map.values()]
    .map((t) => ({
      task: t.task,
      rules: t.rules,
      model: t.model,
      fellBack: t.fellBack,
      failures: t.failures,
      calls: t.rules + t.model,
      medianMs: quantile(t.ms, 0.5),
      p90Ms: quantile(t.ms, 0.9),
      durationsMeasured: t.ms.length,
    }))
    .sort((a, b) => b.calls - a.calls);
}

/** Failures grouped by reason, newest last. */
export function failures(rows = []) {
  const map = new Map();
  for (const r of rows) {
    if (!r.outcome || r.outcome === 'ok') continue;
    const key = `${r.outcome}${r.reason ? `: ${r.reason}` : ''}`;
    const cur = map.get(key) || { reason: key, count: 0, lastAt: 0, tasks: new Set() };
    cur.count += 1;
    cur.lastAt = Math.max(cur.lastAt, Number(r.at) || 0);
    if (r.task) cur.tasks.add(r.task);
    map.set(key, cur);
  }
  return [...map.values()]
    .map((f) => ({ reason: f.reason, count: f.count, lastAt: f.lastAt, tasks: [...f.tasks] }))
    .sort((a, b) => b.count - a.count);
}

/** Which model does what, per task. */
export function byModel(rows = []) {
  const map = new Map();
  const modelRows = rows.filter((r) => r.answeredBy !== 'rules');
  for (const r of modelRows) {
    const key = `${r.provider || 'unknown'}:${r.model || 'unknown'}`;
    const cur = map.get(key) || { key, provider: r.provider || '', model: r.model || '', calls: 0, tasks: {}, ms: [] };
    cur.calls += 1;
    cur.tasks[r.task] = (cur.tasks[r.task] || 0) + 1;
    if (Number(r.ms) > 0) cur.ms.push(Number(r.ms));
    map.set(key, cur);
  }
  const total = modelRows.length;
  return [...map.values()]
    .map((m) => ({ ...m, share: pct(m.calls, total), medianMs: quantile(m.ms, 0.5) }))
    .sort((a, b) => b.calls - a.calls);
}

/** Does the recent window look worse than the one before it? */
export function alerts(rows = [], window = 20) {
  const out = [];
  const modelRows = rows.filter((r) => r.answeredBy !== 'rules');
  if (modelRows.length < window * 2) {
    return { alerts: out, basis: `Needs ${window * 2} model calls to compare two windows; the log has ${modelRows.length}.` };
  }
  const recent = modelRows.slice(-window);
  const before = modelRows.slice(-window * 2, -window);
  const rate = (list, test) => (list.length ? (list.filter(test).length / list.length) * 100 : 0);

  const failNow = rate(recent, (r) => r.outcome && r.outcome !== 'ok');
  const failBefore = rate(before, (r) => r.outcome && r.outcome !== 'ok');
  if (failNow - failBefore >= 10) {
    out.push({ kind: 'failures', text: `Failures rose from ${Math.round(failBefore)}% to ${Math.round(failNow)}% of the last ${window} model calls.`, measured: true });
  }
  const fallNow = rate(recent, (r) => r.fellBack);
  const fallBefore = rate(before, (r) => r.fellBack);
  if (fallNow - fallBefore >= 10) {
    out.push({ kind: 'fallbacks', text: `Model fallbacks rose from ${Math.round(fallBefore)}% to ${Math.round(fallNow)}%: the rules are less sure than they were.`, measured: true });
  }
  const top = (list) => {
    const counts = {};
    for (const r of list) { const k = `${r.provider || '?'}:${r.model || '?'}`; counts[k] = (counts[k] || 0) + 1; }
    const [key, n] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0] || ['', 0];
    return { key, share: list.length ? (n / list.length) * 100 : 0 };
  };
  const tNow = top(recent);
  const tBefore = top(before);
  if (tNow.key && tNow.share >= 80 && tNow.share - tBefore.share >= 20) {
    out.push({ kind: 'concentration', text: `${tNow.key} now answers ${Math.round(tNow.share)}% of calls, up from ${Math.round(tBefore.share)}%: the router may be sending everything to one model.`, measured: true });
  }
  const slow = quantile(recent.map((r) => Number(r.ms) || 0).filter((v) => v > 0), 0.9);
  if (slow && slow >= 30000) {
    out.push({ kind: 'slow', text: `The slowest 10% of recent calls take ${(slow / 1000).toFixed(1)} seconds or more.`, measured: true });
  }
  return { alerts: out, basis: `Compared the last ${window} model calls with the ${window} before them.` };
}

/** Everything the panel shows, with what could not be measured named. */
export function analyse(rows = [], { window = 20 } = {}) {
  const tasks = byTask(rows);
  const models = byModel(rows);
  const fails = failures(rows);
  const a = alerts(rows, window);
  const missing = [];
  if (!rows.length) missing.push('No calls have been logged on this device yet.');
  if (!rows.some((r) => Number(r.ms) > 0)) missing.push('No durations were recorded, so nothing is said about speed.');
  if (!rows.some((r) => r.fellBack)) missing.push('No fallbacks were recorded: either none happened or the caller does not report them yet.');
  if (!fails.length && rows.length) missing.push('No failures recorded in this log.');
  return {
    total: rows.length,
    rules: rows.filter((r) => r.answeredBy === 'rules').length,
    model: rows.filter((r) => r.answeredBy !== 'rules').length,
    tasks,
    models,
    failures: fails,
    alertList: a.alerts,
    alertBasis: a.basis,
    missing,
  };
}
