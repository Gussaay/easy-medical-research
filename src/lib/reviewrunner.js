// Runs the full review in the background, one section after another. It is
// not tied to any screen, so the person can use the rest of the app while it
// works. Every finished section is saved at once (on the device, and in the
// account when signed in), so a closed app or a switched-off phone loses at
// most the section that was being read; the review carries on from there
// the next time the app opens. When the AI's limit is reached it waits and
// tries again by itself, a little longer each time.
import { pickNext } from './reviewPlan.js';
import { briefLines, briefOf } from './paperBrief.js';
import { useSyncExternalStore } from 'react';
import { AI_NAMES, appAiStanding, askPinnedOnce, hasKey, pinnedPlan, preferredModelFor, providerOrder, reviewPin, serverPickedModel } from './ai.js';
import { ensureDoc, getEntry, getReading, getReview, setReview, setReviewBefore, setReading } from './manudoc.js';
import { getStore, setStore } from './store.js';
import { spend } from './limits.js';
import { flatten, outline } from './outline.js';
import { dataCorrectionsLater, withDataFacts } from './projectdata.js';
import { splitSections } from './manuscript.js';
import { abstractLimit } from './abstractLimit.js';
import { guideNoteFor } from './guide.js';
import { canRetry, checkReply, isInterruption, paperFacts, replayStillWhole, reviewUnits, reuseKept, sameModelAsReview, unitPrompt, unitText, waitFor } from './fullreview.js';
import { nextPlan } from './ai.js';
import { allowFree, freeAllowed, askOwnKeyAgain, asksBeforeStart, asksFirst, isOwnKey } from './aiconsent.js';
import { docText } from './tracked.js';
import { figuresKey } from './figures.js';
import { fingerprint, keepAnswer, keptAnswer, readingKey } from './steady.js';

// 2: chapters read whole, with table cells and dates no longer taken for headings.
export const REVIEW_VERSION = 2;

/**
 * What the panel says when a review stops for want of an AI. It names what
 * actually happened: the provider not answering, a rate limit, or the day's
 * allowance spent. It never says "no other AI is switched on" while the app's
 * own AI exists but is switched off, and it never calls an outage a quota
 * (tester, 19 Dec 2026).
 */
export function stopWords({ name, spent = false, down = false, status = 0, others = 0, appAi = 'on', said = '' }) {
  if (others) return `${name} refused, and the next AI in your order did not answer either. Try again later.`;
  // A person whose own key was in use is never told to add one: the key is fine, the provider is not (report on 1.0.228, C2).
  const provider = /^(gemini|groq)\b.*your key/i.exec(name)?.[1];
  if (provider && down) return `Your key is fine. ${/gemini/i.test(provider) ? 'Google' : 'Groq'} is busy just now (it returned ${status || 'no reply'}). Nothing is lost: press Try again in a few minutes and the review carries on from this section.`;
  if (provider && spent) return `${said || `${name} has used today’s allowance.`} Nothing is lost, the review carries on from this section when it is back.`;
  if (provider) return `${said || `${name} is rate-limited for the moment, which is not your allowance running out.`} Nothing is lost, the review carries on from this section. Try again in a few minutes.`;
  const wayOut = appAi === 'off'
    ? 'The app’s own AI is switched off in this build: switch it on in Settings, or add your own Gemini or Groq key.'
    : appAi === 'signed-out'
      ? 'Sign in to use the app’s own AI, or add your own Gemini or Groq key in Settings.'
      : 'Add your own Gemini or Groq key in Settings.';
  // The provider's own reason, when it gave one (whybusy.js), says more than ours.
  if (said) return `${said} Nothing is lost, the review carries on from this section. ${wayOut} Or try again in a few minutes.`;
  if (down) {
    return `${name} is not answering right now: the provider returned ${status || 'no reply'}. Nothing is lost, the review carries on from this section when the provider is back. ${wayOut}`;
  }
  if (spent) return `${name} has used today’s allowance. ${wayOut} Or come back tomorrow.`;
  return `${name} is rate-limited for the moment, which is not your allowance running out. ${wayOut} Or try again in a few minutes.`;
}
/**
 * What the panel says when a part came back from a different model than the one the
 * review is pinned to. It is not a refusal: the AI answered, and our own guard held
 * the part back so one review stays one model's reading. Saying "refused" here blamed
 * the provider for a check of ours (parent review, 19 Dec 2026).
 */
export function mismatchWords(pin, answer) {
  const served = String(answer?.model || '').trim() || 'another model';
  const asked = String(pin?.model || '').trim();
  if (pin?.serverPicked) {
    return `The app’s free AI answered with a different model (${served}), so this part waited rather than mixing two readings. Read the rest again to finish it on one model.`;
  }
  return `The AI that read the rest of your paper answered with a different model (${served}${asked ? ` instead of ${asked}` : ''}), so this part waited rather than mixing two readings.`;
}

/**
 * What the panel says when the answer was interrupted rather than refused: the page was
 * reloaded, the tab closed, or the connection dropped. It says so, and it does not put
 * the provider's name on it (parent review, 19 Dec 2026).
 */
export function interruptionWords(name = 'The AI') {
  return `${name} was not asked again: the answer in flight was cut off (the page was reloaded, the tab closed, or the connection dropped). Nothing failed at the AI itself. Carry on and this part is asked again.`;
}

/**
 * A name in the middle of a sentence: the app's own AI is "The app's free AI" on its own
 * line and "the app's free AI" inside a sentence. Joining two strings without this put
 * "Gemini (your key) refused, so The app's free AI is reading the rest" on the screen
 * (tester, 19 Dec 2026). Proper names keep their capital: only a leading article moves.
 */
export function midSentence(name = '') {
  const text = String(name || '').trim();
  return text.replace(/^(The|A|An)\b/, (w) => w.toLowerCase());
}

/** Why no AI can be asked, in words the panel can show. */
export function noAiWords() {
  const standing = appAiStanding();
  if (standing === 'off') return 'No AI is switched on: the app’s own AI is off in this build, and no key is saved. Switch one on in Settings.';
  if (standing === 'signed-out') return 'No AI is available: sign in to use the app’s own AI, or add your own Gemini or Groq key in Settings.';
  return 'No AI is available: add your own Gemini or Groq key in Settings, or switch on the app’s own AI.';
}

const TRIES = 8;
// The longest a running review waits for an AI that is not there yet.
const PATIENCE_MS = 10 * 60 * 1000;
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
const wake = (projectId) => { const done = sleepers.get(projectId); if (!done) return false; done(); return true; };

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

// Where a run writes. 'review' is his review: the one on the screen and in his paper.
// 'reading' is a new reading being made beside it. A re-read never writes into the review
// he already has; it arrives as a reading of its own and he chooses (owner, 18 Dec 2026).
const read = (projectId, where = 'review') => (where === 'reading' ? getReading(projectId) : getReview(projectId));
const write = (projectId, fn, where = 'review') => (where === 'reading' ? setReading(projectId, fn) : setReview(projectId, fn));

/** How many suggestions a review holds. */
export const itemsIn = (review) => ((review?.units) || []).reduce((n, u) => n + ((u.items || []).length), 0);

/**
 * What a reading has actually read. It is ready only when every part it set out to
 * read has been read: a run that stopped after none of ten parts is not a reading,
 * and a card that calls it ready is the same lie as a button that says it read and
 * did not (round 5, 1.0.146: "ready" over 0 of 10 parts).
 */
export function readingState(reading) {
  const units = (reading?.units) || [];
  const parts = units.filter((u) => u.state !== 'skipped');
  const done = parts.filter((u) => u.state === 'done');
  const stopped = parts.find((u) => u.state === 'failed') || parts.find((u) => u.state === 'waiting' && u.error) || null;
  const running = reading?.status === 'running';
  const ready = parts.length > 0 && done.length === parts.length;
  const reason = (stopped && stopped.error) || reading?.error || '';
  return {
    parts: parts.length, done: done.length, items: itemsIn(reading), running, ready, reason,
    state: running ? 'reading' : ready ? 'ready' : 'stopped',
  };
}

/**
 * What pressing the read control does with what he already has. Pure, so it is tested:
 * 'carry' - a reading he has not decided on yet is already here, and pressing again never
 * throws it away; 'beside' - a fresh read of a review that holds suggestions goes next to
 * it, because nothing of his is lost that way; 'again' - there is nothing to protect, so
 * the review is started again as before.
 */
export function readingDecision({ review, reading, fresh } = {}) {
  if (reading) return 'carry';
  if (fresh && itemsIn(review) > 0) return 'beside';
  return 'again';
}

const patchUnit = (projectId, key, change, where = 'review') => write(projectId, (r) => (r ? {
  ...r, units: r.units.map((u) => (u.key === key ? { ...u, ...(typeof change === 'function' ? change(u) : change) } : u)),
} : r), where);

/**
 * The model to carry into a re-read: one that actually answered, never a provider's name.
 * Records written before the shared provider reported its model hold the literal "shared",
 * and carrying that forward would both ask the pool for a model that does not exist and
 * stop the first answer from recording the real one, because the runner only writes readBy
 * when it is empty.
 */
export const carriedReadBy = (readBy) => (readBy && readBy.model && readBy.model !== readBy.provider ? readBy : null);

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
  // The model that read the first reading stays the model for the next one: "Read the whole
  // document again" is the same review read again, and losing the model here would make the
  // second reading a different model's reading of the same paper — the variance this fix
  // exists to remove. reviewPin and preferredModelFor ignore it if the provider changed.
  return { v: REVIEW_VERSION, at: Date.now(), status: 'running', units, plan: pinnedPlan(), priority: (previous && previous.priority) || 'standard', ...(previous && previous.freeOk ? { freeOk: true } : {}), readBy: carriedReadBy(previous && previous.readBy), fresh: Boolean(fresh) };
}

/** The AI this review is pinned to; saved with the review the first time it is needed. */
function planOf(projectId, where = 'review') {
  const review = read(projectId, where);
  if (review?.plan?.provider && review.plan.provider !== 'none') return review.plan;
  const plan = pinnedPlan();
  write(projectId, (r) => (r ? { ...r, plan } : r), where);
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

/** Start the review, or carry on with it. fresh: read the document again. */
export function startReview(projectId, { fresh = false, name = '' } = {}) {
  const doc = ensureDoc(projectId, name);
  if (!doc) return null;
  const old = getReview(projectId);
  const waiting = getReading(projectId);
  const decision = readingDecision({ review: old, reading: waiting, fresh });
  // A reading he has not answered yet is never thrown away by pressing the control again.
  if (decision === 'carry') { run(projectId, 'reading'); return waiting; }
  if (decision === 'beside') {
    // Reading again while his review still holds suggestions: the new reading is made
    // beside it, and his review is not touched until he chooses between them.
    if (!countPaper(projectId)) return null;
    // A verdict belongs to the run that made it. Starting a new reading clears the
    // previous one's stop message, so the screen cannot show the old reading's words
    // beside the reading now in progress (parent review, 19 Dec 2026).
    if (old && (old.error || old.movedTo)) {
      setReview(projectId, (r) => (r ? { ...r, error: '', movedTo: null } : r));
    }
    setReading(projectId, () => ({
      ...freshReview(doc, { fresh: true, previous: null }),
      ...(old?.freeOk || (old?.units || []).some((u) => u?.run?.pinned === 'shared') ? { freeOk: true } : {}),
      beside: {
        at: old?.at || null,
        items: itemsIn(old),
        read: (old?.units || []).filter((u) => u.state === 'done').length,
        parts: (old?.units || []).filter((u) => u.state !== 'skipped').length,
      },
    }));
    run(projectId, 'reading');
    return getReading(projectId);
  }
  const starting = fresh || !old || old.v !== REVIEW_VERSION;
  if (starting && !countPaper(projectId)) return null;
  if (starting) setReview(projectId, () => freshReview(doc, { fresh, previous: old }));
  else setReview(projectId, (r) => ({ ...r, status: 'running', asking: null, units: r.units.map((u) => (u.state === 'failed' ? { ...u, state: 'waiting', rounds: 0 } : u)) }));
  run(projectId, 'review');
  return getReview(projectId);
}

/** He chose the new reading: it becomes his review, and the one it replaces is kept. */
export function keepReading(projectId) {
  const reading = getReading(projectId);
  if (!reading) return getReview(projectId);
  // A reading that read nothing is not a review: taking it would put an empty one in
  // place of the review he has. It stays beside his until it has read something.
  if (readingState(reading).done === 0) return getReview(projectId);
  const old = getReview(projectId);
  setReviewBefore(projectId, old || null);
  setReview(projectId, () => ({ ...reading, status: 'done', doneAt: Date.now(), adoptedAt: Date.now(), replaced: { at: old?.at || null, items: itemsIn(old) } }));
  setReading(projectId, () => null);
  return getReview(projectId);
}

/**
 * "Try the new reading again": start a replacement for a stopped reading without throwing
 * away what it already read. The partial reading is kept aside first, the new one starts in
 * its place, and if the new one reads nothing the partial one comes back and the panel says
 * why. Pressing it with no AI at all now changes nothing and says so, instead of taking a
 * reading of 5 parts down to 0 (tester, 19 Dec 2026).
 */
export function restartReading(projectId) {
  const old = getReading(projectId);
  if (!old) return { started: false, reason: 'There is no new reading here to try again.' };
  if (!hasKey()) return { started: false, reason: noAiWords() };
  const doc = ensureDoc(projectId, '');
  if (!doc) return { started: false, reason: 'There is no paper here to read.' };
  const st = readingState(old);
  setStore(`readingKept:${projectId}`, {
    reading: old, done: st.done, parts: st.parts, items: st.items, at: Date.now(),
  });
  setReading(projectId, () => ({
    ...freshReview(doc, { fresh: true, previous: null }),
    beside: old.beside || null,
    retryOf: { at: old.at || null, done: st.done, parts: st.parts, items: st.items },
  }));
  run(projectId, 'reading');
  return { started: true };
}

/** Put the partial reading back when its replacement read nothing. */
function restorePartialReading(projectId) {
  const kept = getStore(`readingKept:${projectId}`, null);
  if (!kept?.reading) return;
  const now = getReading(projectId);
  if (!now || now.status === 'running') return;
  if (readingState(now).done > 0) { setStore(`readingKept:${projectId}`, null); return; }
  setReading(projectId, () => kept.reading);
  setStore(`readingKept:${projectId}`, null);
  setLive(projectId, { unit: '', wait: null, note: `Nothing was read, so nothing was lost: your earlier reading of ${kept.done} of ${kept.parts} parts is back. ${now.error || ''}`.trim() });
}

/** He kept his own review: the new reading is dropped and his review is untouched. */
export function discardReading(projectId) {
  setReading(projectId, () => null);
  return getReview(projectId);
}

/** Undo taking a new reading: the review it replaced comes back. */
export function undoKeep(projectId) {
  const before = getEntry(projectId)?.reviewBefore || null;
  if (!before) return null;
  setReview(projectId, () => before);
  setReviewBefore(projectId, null);
  return getReview(projectId);
}

/** Which reading is waiting for a yes before the free AI reads it: 'reading', 'review' or ''. */
export const askingWhere = (projectId) => (getReading(projectId)?.asking ? 'reading' : getReview(projectId)?.asking ? 'review' : '');

/**
 * The person's answer. yes: the app's free AI reads the parts that are left, from here on in
 * this review. no: their own key is asked again, and nothing else reads the paper.
 */
export function answerFreeAi(projectId, yes) {
  const where = askingWhere(projectId);
  if (!where) return;
  if (yes) allowFree(projectId);
  write(projectId, (r) => {
    const plan = r.plan || pinnedPlan();
    const base = { ...r, asking: null, error: '', status: 'running' };
    // Asked before the first part: yes starts it on the free AI, no starts it on the key they have added since.
    if (plan.provider === 'shared') return yes ? { ...base, freeOk: true } : { ...base, plan: pinnedPlan() };
    const next = yes ? nextPlan(plan) : null;
    if (!next) return base;
    return {
      ...base, freeOk: true, plan: next,
      readBy: { provider: next.provider, model: next.model },
      repinned: { from: plan.provider, to: next.provider, at: Date.now() },
      movedTo: { from: r.asking.from, to: AI_NAMES[next.provider] || next.provider, at: Date.now(), part: r.asking.part, reason: r.asking.reason, agreed: true },
    };
  }, where);
  run(projectId, where);
}

export function pauseReview(projectId) {
  // Whichever reading is running: the new one if one is being made, else his review.
  const where = getReading(projectId)?.status === 'running' ? 'reading' : 'review';
  write(projectId, (r) => (r ? { ...r, status: 'paused' } : r), where);
  wake(projectId);
}

/**
 * The "Try now" press. It either asks the AI at once or says, on the panel, what
 * the review is waiting for and until when. It never does nothing quietly: a press
 * that changes nothing on screen is a button that looks broken, and a person
 * pressing it has already been told to wait once (owner, 19 Dec 2026).
 */
export function tryNow(projectId) {
  const where = getReading(projectId)?.status === 'running' ? 'reading' : 'review';
  const review = read(projectId, where);
  const here = live.get(projectId) || {};
  const say = (text) => { setLive(projectId, { ...here, wait: null, note: text }); return { fired: false, where, reason: text }; };
  const go = () => { setLive(projectId, { ...here, note: '' }); return { fired: true, where }; };
  if (wake(projectId)) return go();
  if (!review) return say('There is no review here to carry on with. Start the full review first.');
  if (review.status === 'running') {
    // Running, but nothing is asleep: the loop is between parts, or it stopped with
    // the app. Starting the lane again asks the AI now.
    run(projectId, where);
    return go();
  }
  if (review.status === 'paused' || review.status === 'needs-key') {
    // The wait is over but the run had stopped: press means carry on from here.
    write(projectId, (r) => (r ? {
      ...r, asking: null, status: 'running', error: '',
      units: r.units.map((u) => (u.state === 'failed' ? { ...u, state: 'waiting', rounds: 0 } : u)),
    } : r), where);
    run(projectId, where);
    return go();
  }
  if (review.status === 'done') return say('This review is finished. Read the document again to ask the AI once more.');
  return say(`Nothing is waiting: the review is ${review.status}.`);
}

/** Read one section again. */
export function againUnit(projectId, key, where = 'review') {
  // A deliberate fresh reading is a new round with its own fingerprint; earlier rounds stay kept.
  patchUnit(projectId, key, (u) => ({ state: 'waiting', rounds: 0, error: '', round: (u.round || 0) + 1 }), where);
  write(projectId, (r) => ({ ...r, status: 'running' }), where);
  run(projectId, where);
}

/** Change one suggestion: its status ('open', 'in', 'skipped', 'gone'), its edited words, where it went. */
export function markItem(projectId, key, itemId, change) {
  patchUnit(projectId, key, (u) => ({ items: u.items.map((it) => (it.id === itemId ? { ...it, ...change } : it)) }));
}

/** Change several suggestions in one write: [{ key, id, change }]. */
export function markItems(projectId, rows) {
  if (!rows.length) return;
  const by = new Map(rows.map((r) => [`${r.key}|${r.id}`, r.change]));
  write(projectId, (r) => (r ? { ...r, units: r.units.map((u) => (rows.some((x) => x.key === u.key)
    ? { ...u, items: (u.items || []).map((it) => (by.has(`${u.key}|${it.id}`) ? { ...it, ...by.get(`${u.key}|${it.id}`) } : it)) } : u)) } : r));
}

/** Let the review finish by itself on the same key once its requests are back, or take that back. */
export function finishLater(projectId, on = true) {
  const where = askingWhere(projectId);
  if (!where) return;
  // A minute after the stated time, so the provider's clock and this one need not agree.
  write(projectId, (r) => ({ ...r, asking: { ...r.asking, later: on && r.asking.until ? r.asking.until + 60000 : 0 } }), where);
}

/** Start every review whose time has come: { started: [project ids] }. */
export function finishDue(now = Date.now()) {
  const started = [];
  for (const entry of getStore('manuscripts', []) || []) {
    const where = askingWhere(entry?.id);
    const later = where && read(entry.id, where)?.asking?.later;
    if (!later || later > now) continue;
    answerFreeAi(entry.id, false);
    started.push(entry.id);
  }
  return started;
}
let dueTimer = null;

/** Carry on with every review that was running when the app closed. */
export function resumeReviews() {
  finishDue();
  if (!dueTimer) { dueTimer = setInterval(() => finishDue(), 60000); dueTimer?.unref?.(); }
  for (const entry of getStore('manuscripts', []) || []) {
    if (entry?.review?.status === 'running') run(entry.id, 'review');
    else if (entry?.reading?.status === 'running') run(entry.id, 'reading');
  }
}

// ---------- the work ----------

async function readUnit(projectId, unit, { fresh = false, where = 'review' } = {}) {
  const doc = getEntry(projectId)?.doc;
  if (!doc) return 'stop';
  // A part still marked "working" when the run reaches it was cut off by a reload or a
  // closed tab: its first attempt here is a resume, not a fresh ask.
  const resumed = unit.state === 'working';
  const text = unitText(doc, unit, getStore(figuresKey(projectId), null));
  if ((text.match(/\S+/g) || []).length < 25) { patchUnit(projectId, unit.key, { state: 'skipped', skip: 'short' }, where); return 'next'; }
  const tree = outline(doc);
  const inside = flatten(tree).filter((n) => n.key !== unit.top && unit.ids.includes(n.key)).map((n) => n.title);
  const path = inside.length && unit.parts > 1 ? [`covering ${inside[0]}${inside.length > 1 ? ` to ${inside[inside.length - 1]}` : ''}`] : [];
  const facts = factsOf(projectId);
  const project = (getStore('projects', []) || []).find((p) => p.id === projectId);
  // Every part is read against the same brief: the document's own spelling and
  // abbreviations, read by code (paperBrief.js), so the parts stay consistent.
  const brief = briefLines(briefOf(docText(doc)));
  const known = [brief, withDataFacts(paperFacts(docText(doc), facts), project)].filter(Boolean).join('\n');
  // What the whole paper says, and what the data no longer support, hold every suggestion.
  const paper = docText(doc);
  const corrections = await dataCorrectionsLater(project, paper, splitSections(paper).results || '');
  const rules = { paper, corrections, brief: unit.kind === 'abstract' };
  const prompt = unitPrompt({ text, unit: { ...unit, title: unit.title || 'The opening pages' }, path: [], facts, known, corrections, abstractMax: abstractLimit(projectId).limit }) + guideNoteFor(projectId, 'thesis', unit.title || unit.kind) + (path.length ? `\n(This part is ${path[0]}.)` : '');
  patchUnit(projectId, unit.key, { state: 'working', error: '' }, where);
  const print = fingerprint(text);
  const plan = planOf(projectId, where);
  const round = unit.round || 0;
  const key = readingKey(prompt, { version: REVIEW_VERSION, round, plan });
  // Asking one refusing AI again and again spends his quota and ends on the same words
  // (round 4, 1.0.145: five attempts at one model, then "The AI is busy"). With nowhere to
  // hand over, it is asked twice and then the panel says which AI and what to switch on.
  let cap = TRIES;
  for (let n = 1; n <= cap; n += 1) {
    if (read(projectId, where)?.status !== 'running') { patchUnit(projectId, unit.key, { state: 'waiting' }, where); return 'stop'; }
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
      let out = kept?.text ? checkReply(kept.text, text, unit.key, known, rules) : null;
      // A kept reading that now yields fewer suggestions than it was kept with is not that
      // reading: its quotes no longer match the text as this device holds it. Ask again
      // rather than showing a part as read with nothing in it (tester, 18 Dec 2026: a replay
      // in a fresh profile came back with 0 suggestions from 1 AI call and read as analysed).
      if (out && !replayStillWhole(kept?.items, out.items.length)) out = null;
      if (out) {
        const run = {
          provider: kept.provider || '', model: kept.model || '', pinned: plan.provider, pinnedModel: plan.model,
          temperature: plan.temperature, seed: plan.seed, version: REVIEW_VERSION, round,
          at: kept.at || null, paper: print, replay: true, from: kept.from || 'account', rotated: Boolean(kept.rotated),
        };
        patchUnit(projectId, unit.key, { state: 'done', summary: out.summary, items: out.items, dropped: out.dropped, error: '', at: kept.at || Date.now(), fresh: false, by: run.model || run.provider, run, reused: true }, where);
        return 'next';
      }
      if (asksBeforeStart(plan, read(projectId, where)) && !freeAllowed(projectId)) {
        // No key of their own: nothing is sent to the free AI until its author says so.
        patchUnit(projectId, unit.key, { state: 'waiting', error: '' }, where);
        write(projectId, (r) => (r ? { ...r, status: 'paused', error: '', asking: { from: '', part: '', reason: '', at: Date.now() } } : r), where);
        return 'stop';
      }
      // One pinned model, asked once: a busy AI is an error to try again later, never a
      // different model's reading of the same chapter (pinned.js, ai.js askPinnedOnce).
      // A review that already has its model asks that one model only. Before the
      // first answer there is nothing to keep consistent yet, so askPinnedOnce may
      // move down Gemini's line-up when the provider is down (tester, 19 Dec 2026).
      const fixedModel = read(projectId, where)?.readBy || null;
      // The plan's provider may be one whose model the server chooses ('shared'): the
      // review is then pinned by provider, and the model that answered is a record of
      // what read it, never a constraint on the next part. Such a provider is asked
      // without a model list, because naming one asks for something its pool may not
      // serve that request (19 Dec 2026: the pool answered with a Groq model).
      const serverPinned = serverPickedModel(plan.provider, plan.model);
      const pinned = reviewPin(plan, fixedModel);
      // The model that read the rest is only a constraint on the provider that read
      // it: after a re-pin the old model name belongs to the AI the review left.
      const sameProvider = pinned && pinned.provider === plan.provider && !pinned.serverPicked;
      // The provider whose pool chooses the model cannot be held to one by a model list,
      // but it can be asked for the one that read the rest of this review: the same part
      // read twice then differs only if that model could not answer. The pool still falls
      // back to its own order, and the reading records which model actually answered.
      const preferModel = preferredModelFor(plan, pinned);
      const answer = await askPinnedOnce(
        n > 1 ? `${prompt}\n\nReply with valid JSON only.` : prompt,
        plan,
        { ...(sameProvider ? { models: [fixedModel.model] } : {}), ...(preferModel ? { preferModel } : {}), run: `${projectId}:${round}`, consentScope: projectId },
      );
      // One review, one model. The route may choose which model at the start, so the first
      // reading fixes it for the rest of this review: a part answered by a different model
      // is not accepted, it waits and is asked again. A review assembled from four models
      // is not one review (tester, 18 Dec 2026: 80, 84 and 0 suggestions from the same text
      // on the same build). The app's own AI is the exception: its pool chooses the model
      // per request, so it is pinned by provider and every answer it gives counts.
      if (!sameModelAsReview(pinned, answer)) {
        const busy = new Error(mismatchWords(pinned, answer));
        // Busy, so the part is asked again rather than lost; and flagged as a mismatch,
        // so it is never reported as a refusal by the provider.
        busy.busy = true;
        busy.mismatch = true;
        busy.served = String(answer?.model || '');
        throw busy;
      }
      out = checkReply(answer.text, text, unit.key, known, rules);
      if (!out) throw new Error('The AI answer could not be read.');
      // The first answer fixes the review's model. A provider whose model the server
      // chooses is fixed by provider, and the model that answered is adopted, so the
      // panel can say which one read the paper.
      if (!fixedModel) write(projectId, (r) => (r && !r.readBy ? { ...r, readBy: { provider: answer.provider, model: answer.model, serverPicked: serverPinned } } : r), where);
      const run = {
        provider: answer.provider, model: answer.model, pinned: plan.provider, pinnedModel: plan.model,
        // Kept only when the provider returned them, so the panel can show what answered
        // beside the name we asked for, and an empty string is the honest absence.
        modelVersion: answer.modelVersion || '', systemFingerprint: answer.systemFingerprint || '',
        temperature: plan.temperature, seed: plan.seed, version: REVIEW_VERSION, round,
        at: Date.now(), paper: print, replay: false, rotated: Boolean(answer.rotated),
      };
      keepAnswer(key, answer.text, { ...run, items: out.items.length, projectId });
      patchUnit(projectId, unit.key, { state: 'done', summary: out.summary, items: out.items, dropped: out.dropped, error: '', at: run.at, fresh: true, by: run.model || run.provider, run, reused: false }, where);
      return 'next';
    } catch (e) {
      const reason = e?.message || String(e);
      // A pinned model that refuses must not disable the pool he pays for. The review
      // re-pins as a whole to the next AI in his order and asks that one; a part is still
      // answered by one model, and the review says which (round 3, 1.0.144: every attempt
      // went to one model that answered 429, and nothing else was ever asked).
      // A different model answering is not a refusal, and it has no next AI to hand
      // over to: the part waits, and the panel says what actually happened.
      if (e?.mismatch) {
        patchUnit(projectId, unit.key, { state: 'failed', error: reason, rounds: (unit.rounds || 0) + 1 }, where);
        write(projectId, (r) => ({ ...r, status: 'paused', error: reason }), where);
        return 'stop';
      }
      // Never attribute to a provider a failure that happened in our own guard or our own
      // interruption, and never say "refused" unless a provider actually refused. A reload
      // that killed an answer, or the first ask after one, is our interruption: the part is
      // asked again on the same AI rather than moving the whole review (19 Dec 2026).
      const cut = isInterruption(e) || (resumed && n === 1 && !Number(e?.status));
      const refused = !cut && (e?.busy || e?.retryAt || /429|quota|busy|overloaded/i.test(reason));
      if (refused) {
        const next = nextPlan(plan);
        // Their own key is asked again before anything else reads the paper.
        if (askOwnKeyAgain(plan, n, { code: e?.code, retryAt: e?.retryAt, only: !next })) {
          const ms = Number(e?.retryAt) ? Math.max(1000, Number(e.retryAt) - Date.now()) : waitFor(n) * 1000;
          setLive(projectId, { unit: unit.key, wait: { until: Date.now() + ms, reason, attempt: n } });
          await sleep(projectId, ms);
          continue;
        }
        // The day's requests on their own key are used up: the review waits, says until when, and
        // can finish by itself then, on the same key (v1.0.213 report, 25 Dec 2026).
        const usedUp = isOwnKey(plan) && e?.code === 'exhausted';
        const agreed = Boolean(read(projectId, where)?.freeOk);
        if (usedUp && (!next || asksFirst(plan, next, agreed))) {
          patchUnit(projectId, unit.key, { state: 'waiting', error: '' }, where);
          write(projectId, (r) => (r ? {
            ...r, status: 'paused', error: '',
            asking: { from: AI_NAMES[plan.provider] || plan.provider, part: unit.title || '', reason: String(reason || '').slice(0, 240), at: Date.now(), usedUp: true, until: Number(e?.retryAt) || 0, only: !next },
          } : r), where);
          return 'stop';
        }
        if (next && asksFirst(plan, next, agreed)) {
          // The free AI may read an unpublished paper only when its author says so.
          patchUnit(projectId, unit.key, { state: 'waiting', error: '' }, where);
          write(projectId, (r) => (r ? {
            ...r, status: 'paused', error: '',
            asking: { from: AI_NAMES[plan.provider] || plan.provider, part: unit.title || '', reason: String(reason || '').slice(0, 240), at: Date.now() },
          } : r), where);
          return 'stop';
        }
        if (next && next.provider !== plan.provider) {
          // He is told which AI took over, on the review itself, so the panel can say it.
          write(projectId, (r) => (r ? {
            ...r, plan: next, error: '',
            // The review re-pins as a whole, so the model that read the earlier parts
            // belongs to the AI it has left: carrying it forward put a Groq model name
            // in front of Google's endpoint (Malaz test, 19 Dec 2026).
            readBy: { provider: next.provider, model: next.model },
            repinned: { from: plan.provider, to: next.provider, at: Date.now() },
            // A reading that changes model partway is no longer a one-model reading, so the
            // switch says where it happened and what the key said, at the moment it happens
            // (parent review, 19 Dec 2026).
            movedTo: {
              from: AI_NAMES[plan.provider] || plan.provider,
              to: AI_NAMES[next.provider] || next.provider,
              at: Date.now(),
              part: unit.title || '',
              reason: String(reason || '').slice(0, 160),
            },
          } : r), where);
          patchUnit(projectId, unit.key, { state: 'waiting', error: '' }, where);
          return 'next';
        }
        // Nowhere to hand over: this is the only AI switched on and it is refusing, so the
        // run stops here and says so, instead of asking the same model again and again
        // (round 4, 1.0.145: five attempts at one model, then "The AI is busy").
        const name = AI_NAMES[plan.provider] || plan.provider;
        const others = providerOrder().filter((p) => p !== plan.provider);
        // A cut-off answer is not a refusal, and the sentence must not read like one.
        if (isInterruption(e)) {
          const cut = interruptionWords(name);
          patchUnit(projectId, unit.key, { state: 'waiting', error: cut, rounds: unit.rounds || 0 }, where);
          write(projectId, (r) => ({ ...r, status: 'paused', error: cut }), where);
          return 'stop';
        }
        const words = stopWords({
          name,
          spent: e?.code === 'exhausted',
          down: Number(e?.status) >= 500 || e?.timeout === true,
          status: Number(e?.status) || 0,
          said: isOwnKey(plan) && e?.code ? reason : '',
          others: others.length,
          appAi: appAiStanding(),
        });
        patchUnit(projectId, unit.key, { state: 'failed', error: words, rounds: (unit.rounds || 0) + 1 }, where);
        write(projectId, (r) => ({ ...r, status: 'paused', error: words }), where);
        return 'stop';
      }
      if (!canRetry(e)) {
        patchUnit(projectId, unit.key, { state: 'waiting', error: reason }, where);
        write(projectId, (r) => ({ ...r, status: 'needs-key', error: reason }), where);
        return 'stop';
      }
      // The server names the moment the app's own keys come back (ai.js busyError).
      // Waiting for a stated time is right; retrying every minute for hours against
      // a condition that cannot change is what made the app say "busy" all night
      // (owner's review, 18 Dec 2026). Past the patience, the review stops and says when.
      const retryAt = Number(e?.retryAt) || 0;
      const waitMs = retryAt ? Math.max(0, retryAt - Date.now()) : waitFor(n) * 1000;
      if (e?.code === 'no-keys' || e?.code === 'off' || (retryAt && waitMs > PATIENCE_MS)) {
        patchUnit(projectId, unit.key, { state: 'waiting', error: reason }, where);
        write(projectId, (r) => ({ ...r, status: 'paused', error: reason }), where);
        return 'stop';
      }
      if (n === TRIES) break;
      const secs = Math.min(Math.max(1, Math.round(waitMs / 1000)), 180);
      setLive(projectId, { unit: unit.key, wait: { until: Date.now() + secs * 1000, reason, attempt: n } });
      await sleep(projectId, secs * 1000);
    }
  }
  // Busy or out of quota: say so plainly. The next try asks the same pinned model again.
  // Tried as many times as allowed without a refusal: say so in the AI's own words.
  const name = AI_NAMES[plan.provider] || plan.provider;
  patchUnit(projectId, unit.key, (u) => ({ state: 'failed', error: `${name} did not answer. Try again later.`, rounds: (u.rounds || 0) + 1 }), where);
  return 'next';
}

const running = new Set();

async function run(projectId, where = 'review') {
  const lane = `${projectId}:${where}`;
  if (running.has(lane)) return;
  running.add(lane);
  let streak = 0;
  try {
    for (;;) {
      const review = read(projectId, where);
      if (!review || review.status !== 'running') break;
      // A stop must name its cause: "it read 5 of 10 parts before it stopped" with nothing
      // after it tells the person nothing (tester, 19 Dec 2026).
      if (!hasKey()) { const why = noAiWords(); write(projectId, (r) => ({ ...r, status: 'needs-key', error: why }), where); break; }
      // The parts are read in the order the student chose (reviewPlan.js), not cover to end.
      let unit = pickNext(review.units, review.priority || 'standard');
      if (!unit) {
        // Parts that failed while the AI stayed busy get another round after a pause.
        const again = review.units.filter((u) => u.state === 'failed' && (u.rounds || 0) < ROUNDS);
        if (!again.length) { write(projectId, (r) => ({ ...r, status: 'done', doneAt: Date.now() }), where); break; }
        setLive(projectId, { unit: again[0].key, wait: { until: Date.now() + 120000, reason: 'The AI was busy', attempt: 0 } });
        await sleep(projectId, 120000);
        if (read(projectId, where)?.status !== 'running') break;
        again.forEach((u) => patchUnit(projectId, u.key, { state: 'waiting' }, where));
        unit = read(projectId, where).units.find((u) => u.key === again[0].key);
      }
      const out = await readUnit(projectId, unit, { fresh: Boolean(review.fresh), where });
      if (out === 'stop') {
        // One part the AI would not read no longer stops the review (Dr Qusay, 23 Dec 2026:
        // "single full review that failed every time"). The part is marked and read again in
        // the next round; the review goes on with the other parts after a pause. Two parts in
        // a row that fail this way mean the AI itself is out, and the review stops and says so.
        const now = read(projectId, where);
        const failedHere = now?.units.find((u) => u.key === unit.key)?.state === 'failed';
        const others = (now?.units || []).some((u) => u.key !== unit.key && u.state === 'waiting');
        if (now?.status === 'paused' && failedHere && others && streak < 1) {
          streak += 1;
          write(projectId, (r) => ({ ...r, status: 'running', error: '' }), where);
          setLive(projectId, { unit: unit.key, wait: { until: Date.now() + 60000, reason: now.error || 'The AI did not read this part', attempt: 0 } });
          await sleep(projectId, 60000);
          if (read(projectId, where)?.status !== 'running') break;
          continue;
        }
        break;
      }
      streak = 0;
      await sleep(projectId, GAP);
    }
  } finally {
    running.delete(lane);
    if (where === 'reading') restorePartialReading(projectId);
    setLive(projectId, null);
  }
}

/** What the student needs first, kept with the review; the next part read follows it. */
export function setReviewPriority(projectId, priority) {
  setReview(projectId, (r) => (r ? { ...r, priority } : r));
  return getReview(projectId);
}
