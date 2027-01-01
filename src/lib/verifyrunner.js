// Checks a reference list in the background, so closing the Verify pop-up or
// moving to another page does not stop it. The progress and each result are
// saved as they come ('verifyJobs', one job per project).
//
// Every checked reference is kept in 'refChecks', keyed by its own text, with the
// date it was checked. That value is in the person's account (cloud.js), so the
// verdict a phone reached is the verdict the computer shows, and the date travels
// with it (developer review, 17 Dec 2026). A verdict is never shown as fresh:
// each one carries its date, and "check again" asks the indexes again now.
import { getStore, setStore } from './store.js';
import { citationAudit, parseReferenceList, verifyReference, VERIFIER_VERSION } from './verifier.js';
import { paperOf } from './paper.js';
import { LimitError, spend } from './limits.js';
import { verdictKey, verdictsToDrop, withoutRecords } from './shared.js';

const JOBS = 'verifyJobs';
const CACHE = 'refChecks';
// Kept verdicts are shared through the account as one value, so it stays small enough
// to save quickly: the newest few hundred references, which covers every list a paper
// holds and the reuse between papers. The oldest go first.
const CACHE_MAX = 600;
const AT_ONCE = 3;
// A result that could not reach the indexes is not kept, so it is tried again.
const KEEP = (r) => r && r.state !== 'could-not-check';

const running = new Set();
const stopped = new Set();

export const scopeOf = (paper) => (paper?.projectId ? `project:${paper.projectId}` : 'free');
const keyOf = (entry) => verdictKey(VERIFIER_VERSION, entry.raw);

export const jobOf = (scope) => (getStore(JOBS, {}) || {})[scope] || null;
export const isRunning = (scope) => running.has(scope);

function patchJob(scope, fn) {
  const all = getStore(JOBS, {}) || {};
  const next = fn(all[scope] || null);
  setStore(JOBS, { ...all, [scope]: next });
  return next;
}

function remember(entry, result) {
  if (!KEEP(result)) return;
  const all = getStore(CACHE, {}) || {};
  all[keyOf(entry)] = { ...result, number: undefined };
  const keys = Object.keys(all);
  if (keys.length > CACHE_MAX) {
    keys.sort((a, b) => String(all[a].checkedAt).localeCompare(String(all[b].checkedAt)));
    for (const k of keys.slice(0, keys.length - CACHE_MAX)) delete all[k];
  }
  setStore(CACHE, all);
}

/** The kept verdicts on this device, and through the account on every device. */
export const keptVerdicts = () => getStore(CACHE, {}) || {};

/** Forget the kept verdicts for these keys, so the next check asks the indexes again. */
export function forgetVerdicts(keys = []) {
  const map = keptVerdicts();
  const next = withoutRecords(map, keys);
  if (Object.keys(next).length !== Object.keys(map).length) setStore(CACHE, next);
  return Object.keys(map).length - Object.keys(next).length;
}

/**
 * A deleted project's reference verdicts go with it, except a reference another
 * project still lists (that verdict is still in use there).
 */
export function forgetProjectVerdicts(texts = [], liveTexts = []) {
  return forgetVerdicts(verdictsToDrop(texts, liveTexts, VERIFIER_VERSION));
}

/** Every new manual verification action uses the same allowance, before any
 * public index call. A batch is one use, never one use per bibliography entry.
 * A background job that has already been admitted can resume without spending.
 */
export async function verifyNewBatch(entries, { arabic = false, onProgress, check = () => {} } = {}) {
  const list = Array.isArray(entries) ? entries.filter(Boolean) : [];
  if (!list.length) return [];
  check();
  if (!spend('refChecks')) throw new LimitError('refChecks', arabic);
  const results = [];
  for (const entry of list) {
    check();
    onProgress?.(results.length, list.length, [...results]);
    const result = await verifyReference(entry);
    check();
    remember(entry, result);
    results.push(result);
  }
  onProgress?.(results.length, list.length, [...results]);
  return results;
}

/**
 * Check some references again now (all of them when numbers is empty), instead of
 * showing the kept verdicts: their kept copy is dropped first, so a stale verdict
 * cannot pass for a current one.
 */
export function recheck(scope, numbers = []) {
  const job = jobOf(scope);
  if (!job || running.has(scope)) return job;
  if (!spend('refChecks')) return patchJob(scope, (j) => ({ ...j, blockedRecheck: true }));
  const entries = parseReferenceList(job.references || '');
  const want = numbers.length ? new Set(numbers.map(Number)) : null;
  forgetVerdicts(entries.filter((e) => !want || want.has(e.number)).map(keyOf));
  patchJob(scope, (j) => {
    if (!j) return j;
    const results = (j.results || []).map((r, i) => (r && (!want || want.has(r.number)) ? null : r));
    return { ...j, results, done: results.filter(Boolean).length, counts: countsOf(results), state: 'running', finishedAt: null };
  });
  return startVerify(scope, job.references, { draft: job.draft || '', audit: job.audit || null, paperAt: job.paperAt ?? null, admitted: true });
}

const countsOf = (results) => {
  const counts = {};
  for (const r of results) if (r) counts[r.state] = (counts[r.state] || 0) + 1;
  return counts;
};

// A check left running when the app was closed waits to be continued.
{
  const all = getStore(JOBS, {}) || {};
  let changed = false;
  for (const [scope, job] of Object.entries(all)) {
    if (job?.state === 'running') { all[scope] = { ...job, state: 'paused' }; changed = true; }
  }
  if (changed) setStore(JOBS, all);
}

/**
 * Starts (or continues) checking a reference list. audit is the citation check
 * to keep with it. Returns at once; the job is saved as it goes.
 */
export function startVerify(scope, references, { draft = '', audit = null, paperAt = null, admitted = false } = {}) {
  const text = String(references || '').trim();
  if (!text || running.has(scope)) return jobOf(scope);
  const entries = parseReferenceList(text);
  const old = jobOf(scope);
  const same = old && old.references === text;
  // A new list counts against the free allowance: a fresh upload in a project,
  // or a different list on the Verify page. Carrying on a check never counts.
  const newList = !old || old.state === 'limit' || !same || (scope.startsWith('project:') && paperAt != null && paperAt !== (old.paperAt ?? null));
  if (newList && !admitted && !spend('refChecks')) {
    return patchJob(scope, () => ({
      scope, references: text, draftLength: draft.length, audit, paperAt: paperAt ?? old?.paperAt ?? null, userPaused: false,
      total: 0, done: 0, results: [], counts: {}, state: 'limit', startedAt: null, finishedAt: null,
    }));
  }
  const cache = getStore(CACHE, {}) || {};
  const results = entries.map((entry, i) => {
    const prior = same ? old.results?.find((r) => KEEP(r) && keyOf(r) === keyOf(entry)) : null;
    const kept = prior || cache[keyOf(entry)];
    return KEEP(kept) ? { ...kept, ...entry, state: kept.state, fields: kept.fields } : null;
  });
  const job = patchJob(scope, () => ({
    scope, references: text, draftLength: draft.length, audit, paperAt: paperAt ?? old?.paperAt ?? null, userPaused: false, blockedRecheck: false,
    total: entries.length, done: results.filter(Boolean).length, results,
    counts: countsOf(results), state: 'running', startedAt: Date.now(), finishedAt: null,
  }));
  running.add(scope);
  stopped.delete(scope);
  run(scope, entries).finally(() => running.delete(scope));
  return job;
}

export function stopVerify(scope) {
  stopped.add(scope);
  patchJob(scope, (job) => (job ? { ...job, userPaused: true } : job));
}

/**
 * Part of reading an uploaded paper: checks its reference list in the
 * background. Starts once for each upload, and carries on a check that was
 * cut off when the app closed, unless the researcher paused it.
 */
export function autoVerify(project) {
  const paper = paperOf(project);
  if (!paper?.references) return;
  const scope = `project:${project.id}`;
  if (running.has(scope)) return;
  const at = project.manuscript?.at || null;
  const job = jobOf(scope);
  const fresh = !job || (at && job.paperAt !== at);
  const resume = job && !fresh && job.state === 'paused' && !job.userPaused && job.references === paper.references.trim();
  if (!fresh && !resume) return;
  const draft = paper.body || '';
  startVerify(scope, resume ? job.references : paper.references, {
    draft, audit: draft ? citationAudit(draft, paper.references) : null, paperAt: at,
  });
}

async function run(scope, entries) {
  const todo = entries.map((entry, i) => ({ entry, i })).filter(({ i }) => !jobOf(scope)?.results?.[i]);
  let next = 0;
  const worker = async () => {
    while (next < todo.length && !stopped.has(scope)) {
      const { entry, i } = todo[next];
      next += 1;
      let result;
      try { result = await verifyReference(entry); } catch (e) {
        result = { ...entry, state: 'could-not-check', fields: [], checkedAt: new Date().toISOString(), index: '', searched: [], error: e.message || 'no answer' };
      }
      remember(entry, result);
      patchJob(scope, (job) => {
        if (!job) return job;
        const results = [...job.results];
        results[i] = result;
        return { ...job, results, done: results.filter(Boolean).length, counts: countsOf(results) };
      });
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, todo.length) }, worker));
  const finished = patchJob(scope, (job) => (job ? {
    ...job,
    state: stopped.has(scope) ? 'paused' : 'done',
    finishedAt: stopped.has(scope) ? null : Date.now(),
  } : job));
  if (finished?.state === 'done') saveRun(finished);
}

// The append-only record of check runs, compared run to run on the Verify page.
function saveRun(job) {
  const labels = {
    verified: 'Verified', 'partially-verified': 'Partially verified', mismatch: 'Mismatch',
    'no-index-record': 'No index record', 'could-not-check': 'Could not check',
  };
  const findings = [
    ...(job.audit?.findings || []).map((f) => ({ key: `audit:${f.kind}:${f.detail}`, label: f.detail })),
    ...job.results.filter((r) => r && r.state !== 'verified')
      .map((r) => ({ key: `ref:${r.number}:${r.state}`, label: `Reference ${r.number}: ${labels[r.state] || r.state}` })),
  ];
  const runs = getStore('checkRuns', []) || [];
  setStore('checkRuns', [...runs, {
    id: Math.random().toString(36).slice(2, 10) + Date.now().toString(36),
    at: new Date().toISOString(), scope: job.scope, draftHash: job.draftLength, findings, counts: job.counts,
  }].slice(-20));
}
