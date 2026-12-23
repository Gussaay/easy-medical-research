// The enhance flow, worked out from what is saved: how far the one-time
// analysis of the research has gone (references, every section's review,
// originality), which chapters are ready to open, how far each of the five
// stages is, and the reference checks kept with the paper so they travel
// with the account. Pure functions, tested.
import { STAGES } from './pathways.js';
import { reviewableParts } from './reviewcoverage.js';

/** Units of the full review that are read by the AI (not left out on purpose). */
const readUnits = (units = []) => reviewableParts(units);
/** A unit counts as finished once read, or once the AI gave up on it for good. */
const unitFinished = (u, rounds = 3) => u.state === 'done' || (u.state === 'failed' && (u.rounds || 0) >= rounds);

/**
 * The analysis as one counter. Each reference, each section of the review
 * and the originality check are one check each.
 * { done, total, pct, finished, parts: [{ id, done, total }], needsKey }
 */
export function analysisCounts({ refsTotal = 0, refsDone = 0, units = [], hasKey = true, originality = 'waiting' } = {}) {
  // The denominator is the paper, never what the app can do right now: dropping the
  // sections when no AI key is set made the remaining parts add up to 100% and the
  // card say "analysed" with nothing read (tester, 18 Dec 2026). A part that cannot be
  // read stays in the total as unread, and reviewCoverage() decides what may be claimed.
  const read = readUnits(units);
  const parts = [
    { id: 'references', done: Math.min(refsDone, refsTotal), total: refsTotal },
    { id: 'sections', done: read.filter((u) => unitFinished(u)).length, total: read.length },
    // A stopped check counts as finished, as a section the AI gave up on does, so the analysis can
    // reach 100%; the card says it stopped and offers Try again (review 1.0.55).
    // Running counts too, so the route does not step backwards while a check it already had runs again.
    { id: 'originality', done: originality === 'waiting' ? 0 : 1, total: 1, stopped: originality === 'stopped' },
  ].filter((p) => p.total > 0);
  const total = parts.reduce((n, p) => n + p.total, 0);
  const done = parts.reduce((n, p) => n + p.done, 0);
  return {
    done, total,
    pct: total ? Math.round((done / total) * 100) : 0,
    finished: total > 0 && done >= total,
    parts,
    needsKey: !hasKey,
  };
}

/**
 * Whether a chapter can be opened: its review is finished. The reference
 * list opens once every reference is checked; parts the review leaves out
 * (contents, appendices) open at once. Without an AI key the review cannot
 * run, so chapters open with the app's own checks.
 */
export function chapterReady(units = [], { refsChecked = false, hasKey = true, kind = '' } = {}) {
  if (kind === 'references') return refsChecked;
  if (!hasKey) return true;
  const read = readUnits(units);
  if (!read.length) return true;
  return read.every((u) => unitFinished(u));
}

/**
 * How far the enhancing is: half for the analysis, half for the suggestions
 * dealt with (put in or set aside). Suggestions that arrive while the analysis
 * runs no longer pull the share down: before, 69 of 82 checks read as 84%,
 * then 77 new suggestions made it 82 of 159, 52% (QA 2026-12-17).
 */
export function enhanceProgress(counts, items = []) {
  const total = counts?.total || 0;
  if (!total && !items.length) return 0;
  const analysed = total ? Math.min(1, (counts?.done || 0) / total) : 1;
  const handled = items.filter((i) => i.status && i.status !== 'open').length;
  const finished = total > 0 && (counts?.done || 0) >= total;
  const dealt = items.length ? handled / items.length : (finished ? 1 : 0);
  return Math.min(100, Math.round(analysed * 50 + dealt * 50));
}

/**
 * The five stages with how far each one is.
 * route and log come from the project's guide. research, when given, is the
 * enhance progress (0-100) and stands for the improving steps of the writing
 * stage until they are marked done.
 * [{ ...stage, steps, done, pct, state }] where state is
 * 'done', 'now', 'next' (on the route, not reached), or 'before' (the route starts after it).
 */
export function stageProgress(route = [], log = [], { research = null } = {}) {
  const seen = new Set((log || []).map((l) => l.step));
  const first = route.findIndex((s) => !seen.has(s.id));
  const nowStage = first === -1 ? null : route[first].stage;
  const firstStageN = route.length ? Math.min(...route.map((s) => STAGES.find((x) => x.id === s.stage)?.n || 9)) : 9;
  return STAGES.map((stage) => {
    const steps = route.filter((s) => s.stage === stage.id);
    if (!steps.length) {
      return { ...stage, steps: [], done: 0, pct: null, state: stage.n < firstStageN ? 'before' : 'next' };
    }
    const done = steps.filter((s) => seen.has(s.id)).length;
    let pct = Math.round((done / steps.length) * 100);
    const improve = steps.filter((s) => s.improve);
    const improved = improve.filter((s) => seen.has(s.id)).length;
    if (research != null && improved < improve.length) {
      const worth = Math.max(improved, (Math.min(99, research) / 100) * improve.length);
      pct = Math.round(((done - improved + worth) / steps.length) * 100);
    }
    const state = done === steps.length ? 'done' : stage.id === nowStage ? 'now' : 'next';
    return { ...stage, steps, done, pct: state === 'done' ? 100 : pct, state };
  });
}

/**
 * How far along the whole route is, as one number: the share of the route's
 * steps that are done, each stage weighted by its steps, so 5 of 11 steps is
 * 45%, the same as the project's row on Home and the Projects page. The
 * project header, the assistant, Home and reminders all use this, so they
 * never show two different numbers (QA 2026-12-15, 2026-12-16).
 */
export function overallProgress(stages = []) {
  const counted = stages.filter((x) => x.pct != null && x.steps?.length);
  const total = counted.reduce((n, x) => n + x.steps.length, 0);
  if (!total) return 0;
  return Math.round(counted.reduce((n, x) => n + (x.pct / 100) * x.steps.length, 0) / total * 100);
}

/** One reference check, kept small enough to save with the paper. */
export function keepCheck(r) {
  if (!r) return null;
  return {
    state: r.state,
    record: r.record ? {
      title: r.record.title, authors: (r.record.authors || []).slice(0, 7), journal: r.record.journal, year: r.record.year,
      volume: r.record.volume, issue: r.record.issue, pages: r.record.pages, doi: r.record.doi, titleMatched: Boolean(r.record.titleMatched), index: r.record.index || '',
    } : null,
    fields: (r.fields || []).filter((f) => f.result !== 'match'),
    index: r.index || '', searched: r.searched || [], unanswered: r.unanswered || [], v: r.v || 1,
    // The day the check was made travels with the verdict, so the paper's own references
    // panel and the Library can say "checked 17 Dec · kept from that check"
    // (developer review, 17 Dec 2026: the date was dropped here and never reached them).
    checkedAt: r.checkedAt || '',
    ...(r.source ? { source: r.source } : {}), ...(r.link ? { link: r.link } : {}), ...(r.archivedYear ? { archivedYear: r.archivedYear } : {}),
    ...(r.note ? { note: r.note } : {}), ...(r.confirmedBy ? { confirmedBy: r.confirmedBy } : {}),
  };
}

const squash = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * The background check's results lined up with the paper's own reference
 * list, by number, else by the start of the reference. A reference with no
 * result gets null, so the list stays in step.
 */
export function checksFromJob(references = [], results = []) {
  const got = (results || []).filter(Boolean);
  if (!references.length || !got.length) return null;
  const out = references.map((ref, i) => {
    const byNumber = ref.number != null ? got.find((r) => r.number === ref.number) : null;
    const start = squash(ref.raw).slice(0, 60);
    const byText = byNumber || got.find((r) => start && squash(r.raw).startsWith(start));
    const same = results.length === references.length && results[i] && results[i].number == null ? results[i] : null;
    const hit = byText || same;
    return hit ? keepCheck(hit) : null;
  });
  return out.some(Boolean) ? out : null;
}

/** How many of the paper's references have a usable check. */
export function checkedCount(checks = []) {
  return (checks || []).filter((c) => c?.state && c.state !== 'could-not-check').length;
}

/**
 * The one progress record of a project, written by the project page from
 * overallProgress and read by the project list, Home and the assistant, so
 * every screen shows the same number. When steps are added to the route and
 * the share done goes down, the record keeps why, so the screen can say it.
 */
export function progressRecord(prev = null, { pct = 0, done = 0, total = 0 } = {}, now = Date.now()) {
  const next = { pct, done, total, at: now, drop: null };
  if (prev && total > (prev.total || 0) && pct < (prev.pct || 0)) {
    next.drop = { from: prev.pct, to: pct, added: total - (prev.total || 0) };
  } else if (prev?.drop && total === prev.total && pct <= prev.pct) {
    next.drop = prev.drop;
  }
  return next;
}

export const sameProgress = (a, b) => Boolean(a && b) && a.pct === b.pct && a.done === b.done && a.total === b.total;
