// "Analysing your research": the one review of an uploaded paper. It checks
// every reference, reads every section with the AI, and checks originality,
// once, in the background. Each part saves as it goes, on the device and
// (for the paper, its review and its reference checks) in the account when
// signed in, so the work is never done twice and carries on after the app
// is closed. The enhance page only reads what this saves.
import { autoVerify, jobOf } from './verifyrunner.js';
import { getReview, useEntry } from './manudoc.js';
import { startReview } from './reviewrunner.js';
import { hasKey } from './ai.js';
import { getStore, onStoreChange, useStore } from './store.js';
import { updateProject } from './projects.js';
import { analysisCounts, checkedCount, checksFromJob } from './enhance.js';
import { reviewCoverage } from './reviewcoverage.js';
import { LimitError, spend } from './limits.js';
import { originalityState } from './originalitystate.js';
import { checkOriginality, markOriginalityStopped, originalityKey, originalityRunning, savedOriginality, useOriginalityFailure, useOriginalityStep } from './originalityrunner.js';

const projectOf = (id) => (getStore('projects', []) || []).find((p) => p.id === id) || null;

/** The background reference check, copied into the paper once it finishes, so it is kept with the account. */
function keepChecks(projectId, job) {
  const project = projectOf(projectId);
  const ms = project?.manuscript;
  if (!ms?.analysis || !job || job.state !== 'done' || (job.paperAt && job.paperAt !== ms.at)) return;
  const fromJob = checksFromJob(ms.analysis.references || [], job.results || []);
  if (!fromJob) return;
  const merged = fromJob.map((c, i) => (ms.checks?.[i]?.state && ms.checks[i].state !== 'could-not-check' ? ms.checks[i] : c));
  if (ms.checks && checkedCount(ms.checks) >= checkedCount(merged)) return;
  updateProject(projectId, { manuscript: { ...ms, checks: merged } });
}

let watching = false;
function watchChecks() {
  if (watching) return;
  watching = true;
  onStoreChange((key, value) => {
    if (key !== 'verifyJobs' || !value) return;
    for (const [scope, job] of Object.entries(value)) {
      if (scope.startsWith('project:') && job?.state === 'done') keepChecks(scope.slice(8), job);
    }
  });
}

/**
 * Starts the analysis of a project's paper, or carries it on. Safe to call
 * often: each part starts only when it has not run for this upload.
 */
export function startAnalysis(project) {
  const ms = project?.manuscript;
  if (!ms?.analysis) return;
  watchChecks();
  autoVerify(project);
  keepChecks(project.id, jobOf(`project:${project.id}`));
  if (hasKey()) {
    const review = getReview(project.id);
    if (!review || review.status === 'running') startReview(project.id, { name: ms.name || '' });
  }
  if (!savedOriginality(project) && !originalityRunning(project.id)) {
    // A check the monthly limit stops says so, rather than waiting for ever (review 1.0.55).
    if (spend('originality')) checkOriginality(project.id).catch(() => {});
    else markOriginalityStopped(project.id, { en: new LimitError('originality', false).message, ar: new LimitError('originality', true).message, limit: true });
  }
}

/** Try the originality check of this project again, from its card. */
export function retryOriginality(projectId) {
  if (originalityRunning(projectId)) return;
  if (!spend('originality')) { markOriginalityStopped(projectId, { en: new LimitError('originality', false).message, ar: new LimitError('originality', true).message, limit: true }); return; }
  checkOriginality(projectId).catch(() => {});
}

/** When the app opens: carry on every analysis that was not finished. */
export function resumeAnalyses() {
  for (const project of getStore('projects', []) || []) {
    if (project?.manuscript?.analysis) startAnalysis(project);
  }
}

/** The analysis of this project as one counter, kept up to date. */
export function useAnalysis(project) {
  const ms = project?.manuscript;
  const entry = useEntry(project?.id);
  const [jobs] = useStore('verifyJobs', {});
  useStore(originalityKey(project?.id), null);
  const origStep = useOriginalityStep(project?.id);
  const origFailure = useOriginalityFailure(project?.id);
  const job = (jobs || {})[`project:${project?.id}`] || null;
  const refsTotal = ms?.analysis?.references?.length || 0;
  const jobDone = job && (!job.paperAt || job.paperAt === ms?.at) ? (job.state === 'done' ? refsTotal : Math.min(job.done || 0, refsTotal)) : 0;
  const refsDone = Math.max(checkedCount(ms?.checks), jobDone);
  const originality = originalityState({ saved: Boolean(savedOriginality(project)), running: Boolean(origStep), failure: Boolean(origFailure) });
  const units = entry?.review?.units || [];
  const counts = analysisCounts({ refsTotal, refsDone, units, hasKey: hasKey(), originality });
  // What the card may claim: every part read and every reference checked, not merely a counter at 100%.
  const coverage = reviewCoverage({ refsTotal, refsDone, units, hasKey: hasKey(), originality });
  return {
    ...counts,
    coverage,
    refsTotal,
    refsDone,
    refsChecked: refsTotal === 0 || refsDone >= refsTotal,
    units,
    review: entry?.review || null,
    originality,
    originalityStep: origStep,
    originalityFailure: origFailure,
    job,
  };
}
