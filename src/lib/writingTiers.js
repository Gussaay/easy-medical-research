// The paper-writing tasks and what each one needs (Dr Qusay's split, 22 Dec
// 2026, with the review's changes). Every task is one of three tiers:
//   code     no model at all: the app computes, checks or assembles it
//   small    a small model, for short, tightly checked jobs
//   capable  a capable paid model, for the writing that needs judgement
// and says whether its input is private (the researcher's unpublished results,
// data or manuscript, or a library's books). The gateway (functions/gateway.js)
// sends private tasks to paid keys only.
//
// The capability names are the AI router's (aiRouter.js), so a small task and a
// capable one are routed by the same ladder the rest of the app uses; the models
// named here are the ones that ladder already lists. Nothing new is invented.

import { CAPABILITIES } from './aiRouter.js';

import { TIERS, TIER_MODELS, WRITING_TASKS, writingRoute } from '../../functions/writingRoutes.js';

export { TIERS, TIER_MODELS, WRITING_TASKS };

export const taskOf = (id) => WRITING_TASKS.find((t) => t.id === id) || null;

/** What the gateway needs for a task: the provider, the model and whether it is private. */
export function routeOf(id) {
  const r = writingRoute(id);
  return r && { ...r, capability: CAPABILITIES.includes(r.capability) ? r.capability : 'write' };
}

/** Counts per tier, for the admin page and the report. */
export function tierCounts(tasks = WRITING_TASKS) {
  const out = { code: 0, small: 0, capable: 0 };
  for (const t of tasks) out[t.tier] += 1;
  return out;
}
