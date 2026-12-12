// Where people drop off along a project's steps. Each signed-in account keeps
// one small record in Firestore (funnel/{uid}) with only the shape of its
// projects: which pathway and start, which steps were done or skipped, and
// when. No titles, text or papers. Admin > Drop-off adds them up.
import { pathwayById, positionIn, routeFor } from './pathways.js';

export const MAX_PROJECTS = 40;
export const STALL_DAYS = 7;

/** The record for one account, from its projects. */
export function funnelSummary(projects = []) {
  const list = [...projects]
    .filter((p) => p && p.id)
    .sort((a, b) => (b.updated || 0) - (a.updated || 0))
    .slice(0, MAX_PROJECTS);
  return Object.fromEntries(list.map((p) => [p.id, {
    p: String(p.pathway || ''),
    s: p.guide?.start ? String(p.guide.start) : '',
    // "references:done", "claims:skip" (Firestore cannot keep arrays inside arrays).
    log: (p.guide?.log || []).map((l) => `${String(l.step || '')}:${l.kind === 'skip' ? 'skip' : 'done'}`),
    c: p.createdAt || 0,
    u: p.updated || p.createdAt || 0,
  }]));
}

/** A route's name for the table: "Enhance my research · A manuscript or thesis draft". */
export function routeName(pathway, startId, arabic = false) {
  const path = pathwayById(pathway);
  const start = path?.starts.find((s) => s.id === startId);
  if (!path) return pathway || '?';
  const title = arabic ? path.ar || path.title : path.title;
  return start ? `${title} · ${arabic ? start.ar : start.en}` : title;
}

/**
 * Adds up every account's record.
 * records: [{ uid, projects: { id: summary } }]
 * Returns { projects, noStart, finished, byPathway, routes: [{ key, pathway, start, total, finished, steps: [...] }] }
 * Each step: { id, en, ar, stage, reached, done, skipped, here, stalled }.
 *   reached: projects that got to this step (it was their current step at some point)
 *   here:    projects whose current step is this one and were active in the last STALL_DAYS
 *   stalled: projects whose current step is this one and have not moved for STALL_DAYS
 */
export function dropOff(records = [], now = Date.now()) {
  const stallBefore = now - STALL_DAYS * 864e5;
  const out = { accounts: 0, projects: 0, noStart: 0, noStartStalled: 0, finished: 0, byPathway: {}, routes: [] };
  const routes = new Map();
  for (const rec of records) {
    const projects = Object.values(rec?.projects || {});
    if (projects.length) out.accounts += 1;
    for (const x of projects) {
      out.projects += 1;
      const path = pathwayById(x.p);
      const bp = out.byPathway[x.p] || (out.byPathway[x.p] = { projects: 0, noStart: 0, finished: 0 });
      bp.projects += 1;
      if (!path || !x.s) {
        out.noStart += 1; bp.noStart += 1;
        if ((x.u || 0) < stallBefore) out.noStartStalled += 1;
        continue;
      }
      const route = routeFor(path, x.s);
      if (!route.length) { out.noStart += 1; bp.noStart += 1; continue; }
      const key = `${x.p}:${x.s}`;
      let r = routes.get(key);
      if (!r) {
        r = { key, pathway: x.p, start: x.s, total: 0, finished: 0,
          steps: route.map((s) => ({ id: s.id, en: s.en, ar: s.ar, stage: s.stage, reached: 0, done: 0, skipped: 0, here: 0, stalled: 0 })) };
        routes.set(key, r);
      }
      r.total += 1;
      const log = (x.log || []).map((e) => {
        const [step, kind] = Array.isArray(e) ? e : String(e).split(':');
        return { step, kind };
      });
      const at = positionIn(route, log);
      const kinds = new Map(log.map((l) => [l.step, l.kind]));
      route.forEach((s, i) => {
        const row = r.steps[i];
        if (!row) return;
        if (i <= at) row.reached += 1;
        if (kinds.get(s.id) === 'done') row.done += 1;
        if (kinds.get(s.id) === 'skip') row.skipped += 1;
        if (i === at) { if ((x.u || 0) < stallBefore) row.stalled += 1; else row.here += 1; }
      });
      if (at >= route.length) { r.finished += 1; out.finished += 1; bp.finished += 1; }
    }
  }
  out.routes = [...routes.values()].sort((a, b) => b.total - a.total);
  return out;
}

/** The step that loses the most projects on a route: the biggest fall from one step to the next. */
export function worstStep(route) {
  let worst = null;
  route.steps.forEach((s, i) => {
    const next = i + 1 < route.steps.length ? route.steps[i + 1].reached : route.finished;
    const lost = s.reached - next;
    if (s.reached > 0 && lost > 0 && (!worst || lost > worst.lost)) worst = { step: s, index: i, lost, share: lost / s.reached };
  });
  return worst;
}

/** The table as CSV, for a spreadsheet. */
export function dropOffCsv(result, arabic = false) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['Route', 'Step', 'Step name', 'Reached', 'Done', 'Skipped', 'On it now', 'Stuck 7+ days']];
  for (const r of result.routes) {
    r.steps.forEach((s, i) => rows.push([routeName(r.pathway, r.start, arabic), i + 1, arabic ? s.ar : s.en, s.reached, s.done, s.skipped, s.here, s.stalled]));
    rows.push([routeName(r.pathway, r.start, arabic), 'end', 'Finished', r.finished, '', '', '', '']);
  }
  return rows.map((row) => row.map(esc).join(',')).join('\n');
}

