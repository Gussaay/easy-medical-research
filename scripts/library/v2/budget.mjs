import { readFileSync } from 'node:fs';

// v2: no budget block, no run.
//
// agent/pipeline-run.json carries a `budget` object with one entry per phase.
// A phase with no entry refuses to start, and so does an entry that lacks the
// keys the phase must be capped on. The caps are read once by the plan job and
// passed to each phase as BUDGET=<json>; the phase re-checks them itself, so a
// job started by hand without a budget also refuses.
//
// A budget entry is numbers only. Nothing here decides what a run may spend;
// it only refuses a run that never said.

/** What each phase must declare. */
export const PHASES = {
  harvest: ['shards', 'jobMinutes'],
  merge: ['maxPapers'],
  embed: ['maxPassages', 'maxSpendUsd'],
  load: ['maxWrites'],
  // loadbatch writes what is already embedded, batch by batch; it can run on its own
  // with no embed step, which is how a library already built in an artifact reaches
  // Firestore without spending a request.
  loadbatch: ['maxWrites'],
  backfill: ['maxWrites'],
  probe: ['maxQuestions'],
  smoke: ['maxQuestions'],
  evaluate: ['maxJudgeCalls'],
  calibrate: ['maxJudgeCalls'],
  floor: ['maxQuestions'],
  classify: ['maxPapers'],
  authors: ['maxPapers'],
  journals: ['maxPapers'],
  status: ['maxPapers'],
  index: ['maxMinutes'],
  register: ['maxCalls'],
  add: ['maxPapers'],
  thesis: ['maxJudgeCalls'],
  compare: ['maxJudgeCalls'],
  honesty: ['maxJudgeCalls'],
};

export class BudgetMissing extends Error {}

const num = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** One phase's budget, or a problem saying what is missing. */
export function budgetFor(run, phase) {
  const keys = PHASES[phase];
  if (!keys) return { ok: false, problem: `unknown phase "${phase}" (known: ${Object.keys(PHASES).join(', ')})` };
  const entry = run?.budget?.[phase];
  if (!entry || typeof entry !== 'object') {
    return { ok: false, problem: `phase "${phase}" has no budget entry; add budget.${phase} with ${keys.join(' and ')}` };
  }
  const missing = keys.filter((k) => !num(entry[k]));
  if (missing.length) return { ok: false, problem: `phase "${phase}" budget is missing ${missing.join(' and ')} (a number, 0 or more)` };
  return { ok: true, budget: entry };
}

/** The phase's budget, or throw. Call this before the first batch, never after. */
export function requireBudget(run, phase) {
  const r = budgetFor(run, phase);
  if (!r.ok) throw new BudgetMissing(`${phase}: ${r.problem}`);
  return r.budget;
}

/**
 * A step that always runs another phase. `harvest` is followed by `merge` in the
 * build job, so a run that harvests without a merge budget would pass the plan
 * check and then stop in the build job with the parts already downloaded.
 */
export const IMPLIED = { harvest: ['merge'] };

/**
 * Which job runs each phase. The workflow matches step names exactly (a comma
 * wrapped list), but that only tells the reader which job *should* run a step: if
 * a step name is misspelt or renamed, no job matches it and the run quietly does
 * less than it says. Run 65 lost its load that way - the file listed `loadbatch`,
 * the load job's condition was a substring test that also matched it, and the step
 * died at the last moment for a budget that was never written for that name.
 * plan.mjs refuses a step that is not in this map, so a rename fails before the
 * build spends anything.
 */
export const JOBS = {
  harvest: 'build', merge: 'build', embed: 'build and embed2-12', loadbatch: 'build',
  smoke: 'build', load: 'load', floor: 'load', evaluate: 'load', compare: 'load',
  honesty: 'load', register: 'load', classify: 'load', index: 'load', authors: 'load',
  status: 'load', backfill: 'load', probe: 'load', calibrate: 'load',
};

/** Every step the run file lists, and every phase those steps imply, must have a budget. */
export function validateRun(run) {
  const steps = Array.isArray(run?.steps) ? run.steps : [];
  if (!steps.length) return { ok: false, steps, problems: ['the run file lists no steps'] };
  const implied = [...new Set(steps.flatMap((s) => IMPLIED[s] || []))].filter((s) => !steps.includes(s));
  const problems = [];
  for (const s of steps) {
    const r = budgetFor(run, s);
    if (!r.ok) problems.push(r.problem);
  }
  for (const s of implied) {
    const r = budgetFor(run, s);
    if (!r.ok) problems.push(`${r.problem} (implied by a listed step)`);
  }
  return { ok: problems.length === 0, steps, implied, problems };
}

/** Has a cap been reached? Reaching a cap is a normal stop, not a failure. */
export function withinCap(used, cap) {
  if (!num(cap)) return false;
  return used < cap;
}

/**
 * The budget of a phase, with the same checks as requireBudget. BUDGET carries it
 * as JSON when the workflow passes the plan job's output; otherwise the phase
 * reads the run file from its own checkout, which is the same commit that started
 * the run. Either way the phase re-checks it before its first batch, so a job
 * started by hand without a budget also refuses.
 */
export function budgetFromEnv(phase, env = process.env) {
  let run = null;
  try { run = JSON.parse(env.BUDGET || 'null'); } catch { run = null; }
  if (!run) {
    try { run = JSON.parse(readFileSync(env.RUN_FILE || 'agent/pipeline-run.json', 'utf8')); } catch { run = null; }
  }
  if (!run) throw new BudgetMissing(`${phase}: no budget; BUDGET is not set and ${env.RUN_FILE || 'agent/pipeline-run.json'} could not be read`);
  return requireBudget(run, phase);
}
