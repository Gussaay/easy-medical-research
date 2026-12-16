// The first-run score and the assistant's nudges, worked out on the device:
// no AI and no key needed.
//  - paperScore: one number for an uploaded paper, for the welcome screen.
//  - firstFix: the one thing to fix first, and the panel that holds its tools.
//  - progressNudge: "60% done, next: Back each claim".
//  - stall: how long a project has waited on the same step.
import { PANEL_TOOLS } from './panels.js';

const DAY = 24 * 3600 * 1000;
/** Days on one step before the app reminds the researcher. */
export const STALL_DAYS = 3;

const clamp = (n) => Math.max(0, Math.min(100, Math.round(n)));

/**
 * One overall score out of 100 for an analysed paper. It blends the
 * submission checklist (sections and statements found) with the content
 * gaps the reading found, so a paper with every heading but no sample-size
 * justification does not read as ready.
 */
export function paperScore(analysis) {
  if (!analysis) return null;
  const ready = Number(analysis.readiness?.score) || 0;
  // Checklist gaps are already in the readiness score; count the rest here.
  const content = (analysis.gaps || []).filter((g) => !String(g.id).startsWith('ready-') && g.id !== 'originality');
  const penalty = content.reduce((s, g) => s + (g.severity === 'high' ? 18 : g.severity === 'medium' ? 7 : 2), 0);
  const score = clamp(0.55 * ready + 0.45 * clamp(100 - penalty));
  const band = score >= 80 ? 'good' : score >= 55 ? 'fair' : 'low';
  const label = {
    good: ['Nearly ready', 'قريبة من الجاهزية'],
    fair: ['On the way', 'في الطريق'],
    low: ['Needs work', 'تحتاج عملًا'],
  }[band];
  return { score, band, en: label[0], ar: label[1] };
}

/** The panel on the project page that holds a gap's tools. */
export function panelForGap(gap) {
  const to = gap?.to?.to || '';
  if (!to) return 'readiness';
  const base = to.split('?')[0];
  for (const [panel, tools] of Object.entries(PANEL_TOOLS)) {
    if (tools.includes(to)) return panel;
  }
  for (const [panel, tools] of Object.entries(PANEL_TOOLS)) {
    if (tools.some((t) => t.split('?')[0] === base)) return panel;
  }
  return 'readiness';
}

/** The single most important thing to fix in the paper, or null. */
export function firstFix(gaps = []) {
  const order = { high: 0, medium: 1, low: 2 };
  const top = [...gaps].filter((g) => g.id !== 'originality')
    .sort((a, b) => (order[a.severity] ?? 3) - (order[b.severity] ?? 3))[0];
  if (!top) return null;
  // Checklist gaps read as "Ethics approval statement: missing." in Arabic; say what to do instead.
  const ar = String(top.id).startsWith('ready-') && /: غير موجود\.?$/.test(top.ar || '')
    ? `أضف ${top.ar.replace(/: غير موجود\.?$/, '')} إلى ورقتك.`
    : top.ar || top.en;
  return { ...top, ar, panel: panelForGap(top) };
}

/** Progress on a route and the step that comes next. */
export function progressNudge({ route = [], index = 0, pct: overall = null } = {}) {
  if (!route.length) return null;
  const step = route[index] || null;
  // overall: the project's one progress number (overallProgress), when the caller has it
  const pct = step ? (overall ?? Math.round((index / route.length) * 100)) : 100;
  return {
    pct,
    step,
    en: !step ? 'All steps done' : pct ? `${pct}% done, next: ${step.en}` : `First: ${step.en}`,
    ar: !step ? 'اكتملت كل الخطوات' : pct ? `أنجزت ${pct}٪، التالي: ${step.ar}` : `البداية: ${step.ar}`,
  };
}

/**
 * Where each project's current step started: { [projectId]: { step, since } }.
 * Returns the record to keep when the step shown now is stepId.
 */
export function seenStep(record, stepId, now = Date.now()) {
  if (!stepId) return null;
  if (record && record.step === stepId && record.since) return record;
  return { step: stepId, since: now };
}

/** Whole days spent on the current step, or 0. */
export function daysOn(record, stepId, now = Date.now()) {
  if (!record || !stepId || record.step !== stepId || !record.since) return 0;
  return Math.max(0, Math.floor((now - record.since) / DAY));
}

/** True when the project has waited long enough on one step to remind. */
export function isStalled(record, stepId, now = Date.now(), snoozedUntil = 0) {
  return daysOn(record, stepId, now) >= STALL_DAYS && now >= (snoozedUntil || 0);
}

/** A whole-number id for a project's reminder (native notifications need one). */
export function reminderId(projectId) {
  let h = 7;
  for (const c of String(projectId)) h = (h * 31 + c.charCodeAt(0)) % 2000000000;
  return h + 1;
}
