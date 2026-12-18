// Runs the full review in the background, one section after another. It is
// not tied to any screen, so the person can use the rest of the app while it
// works. Every finished section is saved at once (on the device, and in the
// account when signed in), so a closed app or a switched-off phone loses at
// most the section that was being read; the review carries on from there
// the next time the app opens. When the AI's limit is reached it waits and
// tries again by itself, a little longer each time.
import { useSyncExternalStore } from 'react';
import { askPinnedOnce, hasKey, pinnedPlan } from './ai.js';
import { ensureDoc, getEntry, getReview, setReview } from './manudoc.js';
import { getStore, setStore } from './store.js';
import { spend } from './limits.js';
import { flatten, outline } from './outline.js';
import { withDataFacts } from './projectdata.js';
import { canRetry, checkReply, paperFacts, replayStillWhole, reviewUnits, reuseKept, sameModelAsReview, unitPrompt, unitText, waitFor } from './fullreview.js';
import { nextPlan } from './ai.js';
import { docText } from './tracked.js';
import { figuresKey } from './figures.js';
import { fingerprint, keepAnswer, keptAnswer, readingKey } from './steady.js';

// 2: chapters read whole, with table cells and dates no longer taken for headings.
export const REVIEW_VERSION = 2;
const TRIES = 8;
// The longest a running review waits for an AI that is not there yet.
const PATIENCE_MS = 10 * 60 * 1000;
const ROUNDS = 3;
const GAP = 4000;
/** What a section says when the pinned AI could not answer: the person tries again later. */
const BUSY_READING = 'The AI is busy. Try again later.';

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
function freshReview(doc, { fresh = false, previous = null } = {}) {
  // Reading again must not cost him the review he already has. The parts keep their
  // suggestions until the new reading of that part is written over them, so the screen
  // never goes to zero and a read that fails leaves him where he was (round 3, 1.0.144:
  // 63 suggestions became none, and 0 of 10 parts, and nothing was ever written).
  const was = new Map(((previous && previous.units) || []).map((u) => [u.key, u]));
  const units = reviewUnits(doc).map((u) => {
    const kept = was.get(u.key);
    return {
      key: u.key, top: u.top, title: u.title, kind: u.kind, part: u.part, parts: u.parts, ids: u.ids,
      state: u.skip ? 'skipped' : 'waiting', skip: u.skip || '', error: '', rounds: 0,
      summary: kept ? kept.summary || '' : '', items: kept ? kept.items || [] : [],
      at: kept ? kept.at || null : null, by: kept ? kept.by || null : null,
      run: kept ? kept.run || null : null, fresh: false, reused: false, replacing: Boolean(kept && (kept.items || []).length),
    };
  });
  // The one AI this whole review is pinned to, kept with the review so every section is
  // read by the same model even if Settings change while it runs (developer review, 17 Dec 2026).
  // `fresh` is the person's instruction to read the document again rather than show the
  // reading the account already holds. It is kept with the review so a resumed run obeys it too.
  return { v: REVIEW_VERSION, at: Date.now(), status: 'running', units, plan: pinnedPlan(), fresh: Boolean(fresh) };
}

/** The AI this review is pinned to; saved with the review the first time it is needed. */
function planOf(projectId) {
  const review = getReview(projectId);
  if (review?.plan?.provider && review.plan.provider !== 'none') return review.plan;
  const plan = pinnedPlan();
  setReview(projectId, (r) => (r ? { ...r, plan } : r));
  return plan;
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
  if (starting) setReview(projectId, () => freshReview(doc, { fresh, previous: old }));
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

async function readUnit(projectId, unit, { fresh = false } = {}) {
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
  const paper = fingerprint(text);
  const plan = planOf(projectId);
  const round = unit.round || 0;
  const key = readingKey(prompt, { version: REVIEW_VERSION, round, plan });
  for (let n = 1; n <= TRIES; n += 1) {
    if (getReview(projectId)?.status !== 'running') { patchUnit(projectId, unit.key, { state: 'waiting' }); return 'stop'; }
    setLive(projectId, { unit: unit.key, wait: null });
    try {
      // Same text, same review (steady.js): the reading kept for this exact question is shown
      // again, from the account so every device shows the same one, and it says which model
      // made it and when. It is a replay, and is labelled as one (developer review, 17 Dec 2026).
      // Only "Read it again" (a new round) asks afresh.
      // A fresh review asks again: the account's kept reading for this exact question is
      // not what he asked for. Without this, "Read the whole document again" rebuilt the
      // review and then replayed every part, which the panel then said honestly but which
      // is not what the control promised (round 2, 1.0.143, 18 Dec 2026).
      const kept = reuseKept(fresh) ? await keptAnswer(key, { projectId }) : null;
      let out = kept?.text ? checkReply(kept.text, text, unit.key, known) : null;
      // A kept reading that now yields fewer suggestions than it was kept with is not that
      // reading: its quotes no longer match the text as this device holds it. Ask again
      // rather than showing a part as read with nothing in it (tester, 18 Dec 2026: a replay
      // in a fresh profile came back with 0 suggestions from 1 AI call and read as analysed).
      if (out && !replayStillWhole(kept?.items, out.items.length)) out = null;
      if (out) {
        const run = {
          provider: kept.provider || '', model: kept.model || '', pinned: plan.provider, pinnedModel: plan.model,
          temperature: plan.temperature, seed: plan.seed, version: REVIEW_VERSION, round,
          at: kept.at || null, paper, replay: true, from: kept.from || 'account', rotated: Boolean(kept.rotated),
        };
        patchUnit(projectId, unit.key, { state: 'done', summary: out.summary, items: out.items, dropped: out.dropped, error: '', at: kept.at || Date.now(), fresh: false, by: run.model || run.provider, run, reused: true });
        return 'next';
      }
      // One pinned model, asked once: a busy AI is an error to try again later, never a
      // different model's reading of the same chapter (pinned.js, ai.js askPinnedOnce).
      const answer = await askPinnedOnce(n > 1 ? `${prompt}\n\nReply with valid JSON only.` : prompt, plan);
      // One review, one model. The route may choose which model at the start (the app's own
      // pool picks per request), so the first reading fixes it for the rest of this review:
      // a part answered by a different model is not accepted, it waits and is asked again.
      // A review assembled from four models is not one review (tester, 18 Dec 2026: 80, 84
      // and 0 suggestions from the same text on the same build).
      const pinned = getReview(projectId)?.readBy || null;
      if (!sameModelAsReview(pinned, answer)) {
        const busy = new Error(`The AI that read the rest of your paper (${pinned.model}) is not answering. This part waits for it, so the review stays one model's reading.`);
        busy.busy = true;
        throw busy;
      }
      out = checkReply(answer.text, text, unit.key, known);
      if (!out) throw new Error('The AI answer could not be read.');
      if (!pinned) setReview(projectId, (r) => (r && !r.readBy ? { ...r, readBy: { provider: answer.provider, model: answer.model } } : r));
      const run = {
        provider: answer.provider, model: answer.model, pinned: plan.provider, pinnedModel: plan.model,
        temperature: plan.temperature, seed: plan.seed, version: REVIEW_VERSION, round,
        at: Date.now(), paper, replay: false, rotated: Boolean(answer.rotated),
      };
      keepAnswer(key, answer.text, { ...run, items: out.items.length, projectId });
      patchUnit(projectId, unit.key, { state: 'done', summary: out.summary, items: out.items, dropped: out.dropped, error: '', at: run.at, fresh: true, by: run.model || run.provider, run, reused: false });
      return 'next';
    } catch (e) {
      const reason = e?.message || String(e);
      // A pinned model that refuses must not disable the pool he pays for. The review
      // re-pins as a whole to the next AI in his order and asks that one; a part is still
      // answered by one model, and the review says which (round 3, 1.0.144: every attempt
      // went to one model that answered 429, and nothing else was ever asked).
      const refused = e?.busy || e?.retryAt || /429|quota|busy|overloaded/i.test(reason);
      if (refused) {
        const next = nextPlan(plan);
        if (next && next.provider !== plan.provider) {
          setReview(projectId, (r) => (r ? { ...r, plan: next, repinned: { from: plan.provider, to: next.provider, at: Date.now() } } : r));
          patchUnit(projectId, unit.key, { state: 'waiting', error: '' });
          return 'next';
        }
      }
      if (!canRetry(e)) {
        patchUnit(projectId, unit.key, { state: 'waiting', error: reason });
        setReview(projectId, (r) => ({ ...r, status: 'needs-key', error: reason }));
        return 'stop';
      }
      // The server names the moment the app's own keys come back (ai.js busyError).
      // Waiting for a stated time is right; retrying every minute for hours against
      // a condition that cannot change is what made the app say "busy" all night
      // (owner's review, 18 Dec 2026). Past the patience, the review stops and says when.
      const retryAt = Number(e?.retryAt) || 0;
      const waitMs = retryAt ? Math.max(0, retryAt - Date.now()) : waitFor(n) * 1000;
      if (e?.code === 'no-keys' || e?.code === 'off' || (retryAt && waitMs > PATIENCE_MS)) {
        patchUnit(projectId, unit.key, { state: 'waiting', error: reason });
        setReview(projectId, (r) => ({ ...r, status: 'paused', error: reason }));
        return 'stop';
      }
      if (n === TRIES) break;
      const secs = Math.min(Math.max(1, Math.round(waitMs / 1000)), 180);
      setLive(projectId, { unit: unit.key, wait: { until: Date.now() + secs * 1000, reason, attempt: n } });
      await sleep(projectId, secs * 1000);
    }
  }
  // Busy or out of quota: say so plainly. The next try asks the same pinned model again.
  patchUnit(projectId, unit.key, (u) => ({ state: 'failed', error: BUSY_READING, rounds: (u.rounds || 0) + 1 }));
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
      const out = await readUnit(projectId, unit, { fresh: Boolean(review.fresh) });
      if (out === 'stop') break;
      await sleep(projectId, GAP);
    }
  } finally {
    running.delete(projectId);
    setLive(projectId, null);
  }
}
