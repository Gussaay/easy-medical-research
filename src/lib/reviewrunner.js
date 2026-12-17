// Runs the full review in the background, one section after another. It is
// not tied to any screen, so the person can use the rest of the app while it
// works. Every finished section is saved at once (on the device, and in the
// account when signed in), so a closed app or a switched-off phone loses at
// most the section that was being read; the review carries on from there
// the next time the app opens. When the AI's limit is reached it waits and
// tries again by itself, a little longer each time.
import { useSyncExternalStore } from 'react';
import { ask, hasKey, pinnedPlan } from './ai.js';
import { ensureDoc, getEntry, getReview, setReview } from './manudoc.js';
import { getStore, setStore } from './store.js';
import { spend } from './limits.js';
import { flatten, outline } from './outline.js';
import { withDataFacts } from './projectdata.js';
import { canRetry, checkReply, paperFacts, reviewUnits, unitPrompt, unitText, waitFor } from './fullreview.js';
import { docText } from './tracked.js';
import { figuresKey } from './figures.js';
import { keepAnswer, keptAnswer, readingKey } from './steady.js';

// 2: chapters read whole, with table cells and dates no longer taken for headings.
export const REVIEW_VERSION = 2;
const TRIES = 8;
const ROUNDS = 3;
const GAP = 4000;

// ---------- what is happening now (not saved: only while the app is open) ----------

const live = new Map();
const subs = new Set();
const setLive = (id, value) => { if (value) live.set(id, value); else live.delete(id); subs.forEach((fn) => fn()); };
const subscribe = (fn) => { subs.add(fn); return () => subs.delete(fn); };

/** { unit, wait: { until, reason, attempt } } while the review of this project runs, else null. */
export function useReviewLive(projectId) {
  const snap = () => live.get(projectId) || null;
  return useSyncExternalStore(subscribe, snap, snap);
}

const sleepers = new Map();
function sleep(projectId, ms) {
  return new Promise((resolve) => {
    const t = setTimeout(done, ms);
    function done() { clearTimeout(t); sleepers.delete(projectId); resolve(); }
    sleepers.set(projectId, done);
  });
}
const wake = (projectId) => sleepers.get(projectId)?.();

// ---------- the saved review ----------

export function factsOf(projectId) {
  const project = (getStore('projects', []) || []).find((p) => p.id === projectId);
  const a = project?.manuscript?.analysis || {};
  const arabic = /[؀-ۿ]/.test(String(a.facts?.title || '')) && !/[A-Za-z]{4}/.test(String(a.facts?.title || ''));
  return {
    title: a.facts?.title || project?.name || '',
    design: a.design ? `${a.design.en}${a.design.guideline ? ` (reporting guideline ${a.design.guideline})` : ''}` : '',
    kind: a.kind === 'proposal' ? 'research proposal' : 'manuscript or thesis',
    sample: a.facts?.sample || null,
    places: a.facts?.places || [],
    period: a.facts?.period || '',
    language: arabic ? 'Arabic' : 'English',
  };
}

const patchUnit = (projectId, key, change) => setReview(projectId, (r) => (r ? {
  ...r, units: r.units.map((u) => (u.key === key ? { ...u, ...(typeof change === 'function' ? change(u) : change) } : u)),
} : r));

/** A fresh plan of the review, from the document as it reads now. */
function freshReview(doc) {
  const units = reviewUnits(doc).map((u) => ({
    key: u.key, top: u.top, title: u.title, kind: u.kind, part: u.part, parts: u.parts, ids: u.ids,
    state: u.skip ? 'skipped' : 'waiting', skip: u.skip || '', summary: '', items: [], error: '', rounds: 0,
  }));
  return { v: REVIEW_VERSION, at: Date.now(), status: 'running', units };
}

// Each uploaded paper counts once against the free full reviews, however many
// times its review is started again. Returns false when the limit stops it.
function countPaper(projectId) {
  const at = (getStore('projects', []) || []).find((p) => p.id === projectId)?.manuscript?.at || 0;
  const key = `${projectId}:${at}`;
  const counted = getStore('reviewsCounted', []) || [];
  if (counted.includes(key)) return true;
  if (!spend('fullReview')) return false;
  setStore('reviewsCounted', [...counted, key].slice(-200));
  return true;
}

/** Start the review, or carry on with it. fresh: start again from the first section. */
export function startReview(projectId, { fresh = false, name = '' } = {}) {
  const doc = ensureDoc(projectId, name);
  if (!doc) return null;
  const old = getReview(projectId);
  const starting = fresh || !old || old.v !== REVIEW_VERSION;
  if (starting && !countPaper(projectId)) return null;
  if (starting) setReview(projectId, () => freshReview(doc));
  else setReview(projectId, (r) => ({ ...r, status: 'running', units: r.units.map((u) => (u.state === 'failed' ? { ...u, state: 'waiting', rounds: 0 } : u)) }));
  run(projectId);
  return getReview(projectId);
}

export function pauseReview(projectId) {
  setReview(projectId, (r) => (r ? { ...r, status: 'paused' } : r));
  wake(projectId);
}

/** Skip the wait and try now. */
export function tryNow(projectId) { wake(projectId); }

/** Read one section again. */
export function againUnit(projectId, key) {
  // A deliberate fresh reading is a new round with its own fingerprint; earlier rounds stay kept.
  patchUnit(projectId, key, (u) => ({ state: 'waiting', rounds: 0, error: '', round: (u.round || 0) + 1 }));
  setReview(projectId, (r) => ({ ...r, status: 'running' }));
  run(projectId);
}

/** Change one suggestion: its status ('open', 'in', 'skipped', 'gone'), its edited words, where it went. */
export function markItem(projectId, key, itemId, change) {
  patchUnit(projectId, key, (u) => ({ items: u.items.map((it) => (it.id === itemId ? { ...it, ...change } : it)) }));
}

/** Carry on with every review that was running when the app closed. */
export function resumeReviews() {
  for (const entry of getStore('manuscripts', []) || []) {
    if (entry?.review?.status === 'running') run(entry.id);
  }
}

// ---------- the work ----------

async function readUnit(projectId, unit) {
  const doc = getEntry(projectId)?.doc;
  if (!doc) return 'stop';
  const text = unitText(doc, unit, getStore(figuresKey(projectId), null));
  if ((text.match(/\S+/g) || []).length < 25) { patchUnit(projectId, unit.key, { state: 'skipped', skip: 'short' }); return 'next'; }
  const tree = outline(doc);
  const inside = flatten(tree).filter((n) => n.key !== unit.top && unit.ids.includes(n.key)).map((n) => n.title);
  const path = inside.length && unit.parts > 1 ? [`covering ${inside[0]}${inside.length > 1 ? ` to ${inside[inside.length - 1]}` : ''}`] : [];
  const facts = factsOf(projectId);
  const project = (getStore('projects', []) || []).find((p) => p.id === projectId);
  const known = withDataFacts(paperFacts(docText(doc), facts), project);
  const prompt = unitPrompt({ text, unit: { ...unit, title: unit.title || 'The opening pages' }, path: [], facts, known }) + (path.length ? `\n(This part is ${path[0]}.)` : '');
  patchUnit(projectId, unit.key, { state: 'working', error: '' });
  for (let n = 1; n <= TRIES; n += 1) {
    if (getReview(projectId)?.status !== 'running') { patchUnit(projectId, unit.key, { state: 'waiting' }); return 'stop'; }
    setLive(projectId, { unit: unit.key, wait: null });
    try {
      // Same text, same review (steady.js): the answer kept for this exact question is
      // used again, unless the person pressed Read it again (unit.fresh).
      // The kept answer is the source of truth (developer review, 17 Dec 2026): temperature 0 and a
      // seed only narrow the spread, providers may change a model under the same name.
      const plan = pinnedPlan();
      const round = unit.round || 0;
      const key = readingKey(prompt, { version: REVIEW_VERSION, round, plan });
      const kept = await keptAnswer(key);
      let meta = null;
      try { meta = kept?.by ? JSON.parse(kept.by) : null; } catch { meta = { provider: kept?.by || '' }; }
      let out = kept?.text ? checkReply(kept.text, text, unit.key, known) : null;
      if (!out) {
        const reply = await ask(n > 1 ? `${prompt}\n\nReply with valid JSON only.` : prompt);
        out = checkReply(reply, text, unit.key, known);
        if (!out) throw new Error('The AI answer could not be read.');
        const usage = getStore('aiUsage', {}) || {};
        meta = { provider: usage.last || '', model: usage.lastModel || '', pinned: plan.provider, pinnedModel: plan.model, fallback: Boolean(usage.fallback), temperature: plan.temperature, seed: plan.seed, version: REVIEW_VERSION, round, at: Date.now() };
        // A fallback answer is shown but not kept, so the next reading asks the pinned AI again.
        if (!meta.fallback) keepAnswer(key, reply, JSON.stringify(meta));
      }
      patchUnit(projectId, unit.key, { state: 'done', summary: out.summary, items: out.items, dropped: out.dropped, error: '', at: Date.now(), fresh: false, by: meta?.provider || '', run: meta, reused: Boolean(kept?.text) });
      return 'next';
    } catch (e) {
      const reason = e?.message || String(e);
      if (!canRetry(e)) {
        patchUnit(projectId, unit.key, { state: 'waiting', error: reason });
        setReview(projectId, (r) => ({ ...r, status: 'needs-key', error: reason }));
        return 'stop';
      }
      if (n === TRIES) break;
      const secs = waitFor(n);
      setLive(projectId, { unit: unit.key, wait: { until: Date.now() + secs * 1000, reason, attempt: n } });
      await sleep(projectId, secs * 1000);
    }
  }
  patchUnit(projectId, unit.key, (u) => ({ state: 'failed', error: 'The AI stayed busy. I will try this part again by itself.', rounds: (u.rounds || 0) + 1 }));
  return 'next';
}

const running = new Set();

async function run(projectId) {
  if (running.has(projectId)) return;
  running.add(projectId);
  try {
    for (;;) {
      const review = getReview(projectId);
      if (!review || review.status !== 'running') break;
      if (!hasKey()) { setReview(projectId, (r) => ({ ...r, status: 'needs-key' })); break; }
      let unit = review.units.find((u) => u.state === 'waiting' || u.state === 'working');
      if (!unit) {
        // Parts that failed while the AI stayed busy get another round after a pause.
        const again = review.units.filter((u) => u.state === 'failed' && (u.rounds || 0) < ROUNDS);
        if (!again.length) { setReview(projectId, (r) => ({ ...r, status: 'done', doneAt: Date.now() })); break; }
        setLive(projectId, { unit: again[0].key, wait: { until: Date.now() + 120000, reason: 'The AI was busy', attempt: 0 } });
        await sleep(projectId, 120000);
        if (getReview(projectId)?.status !== 'running') break;
        again.forEach((u) => patchUnit(projectId, u.key, { state: 'waiting' }));
        unit = getReview(projectId).units.find((u) => u.key === again[0].key);
      }
      const out = await readUnit(projectId, unit);
      if (out === 'stop') break;
      await sleep(projectId, GAP);
    }
  } finally {
    running.delete(projectId);
    setLive(projectId, null);
  }
}
