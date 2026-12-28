// Runs the examiner panel in the background, round after round, so the
// person can use the rest of the app meanwhile. Each round, and each paper in
// round 2, is saved as soon as it is done (on the device, and in the account
// when signed in). When the AI is busy or over its limit it waits and tries
// again by itself.
import { useSyncExternalStore } from 'react';
import { newAiRunScope } from './aiRunScope.js';
import { ask, hasKey } from './ai.js';
import { getEntry, getPanel, setPanel } from './manudoc.js';
import { getStore } from './store.js';
import { docText } from './tracked.js';
import { canRetry, waitFor } from './fullreview.js';
import { titleFit, titleGuess } from './verifier.js';
import { factsOf } from './reviewrunner.js';
import { runStance, stanceEntry } from './stancerunner.js';
import { contrastingLines } from './stance.js';
import {
  PANEL_VERSION, assumePrompt, checkAssume, checkFollow, checkRef, checkWeak, focusText,
  followPrompt, keyReferences, panelItems, refPrompt, weakPrompt,
} from './panel.js';

const TRIES = 8;
const GAP = 3000;

// ---------- what is happening now (only while the app is open) ----------

const live = new Map();
const subs = new Set();
const setLive = (id, value) => { if (value) live.set(id, value); else live.delete(id); subs.forEach((fn) => fn()); };
const subscribe = (fn) => { subs.add(fn); return () => subs.delete(fn); };

/** { step, wait: { until, reason, attempt }, asking: itemId } while the panel works, else null. */
export function usePanelLive(projectId) {
  const snap = () => live.get(projectId) || null;
  return useSyncExternalStore(subscribe, snap, snap);
}

const sleepers = new Map();
function sleep(key, ms) {
  return new Promise((resolve) => {
    const t = setTimeout(done, ms);
    function done() { clearTimeout(t); sleepers.delete(key); resolve(); }
    sleepers.set(key, done);
  });
}
/** Skip the wait and try now. */
export function panelTryNow(projectId) { sleepers.get(projectId)?.(); }

// ---------- the saved panel ----------

const refsOf = (projectId) => {
  const project = (getStore('projects', []) || []).find((p) => p.id === projectId);
  return project?.manuscript?.analysis?.references || [];
};

function paperOf(ref, found) {
  const rec = ref.record || {};
  return {
    number: ref.number,
    raw: String(ref.raw || '').slice(0, 400),
    title: rec.title || titleGuess(ref.raw),
    year: rec.year || ref.year || null,
    doi: rec.doi || ref.doi || '',
    count: found?.count || 0,
    sentences: found?.sentences || [],
    abstract: '', source: '', state: 'waiting', verdict: '', summary: '', items: [], error: '',
  };
}

/** The papers the draft leans on most, from its own reference list. */
export function pickPapers(projectId, numbers = null) {
  const doc = getEntry(projectId)?.doc;
  const text = doc ? docText(doc) : '';
  const refs = refsOf(projectId);
  const ranked = keyReferences(text, refs, 40);
  if (numbers) {
    return numbers.map((n) => {
      const ref = refs.find((r) => r.number === n);
      return ref ? paperOf(ref, ranked.find((x) => x.ref.number === n)) : null;
    }).filter(Boolean);
  }
  return ranked.slice(0, 5).map((x) => paperOf(x.ref, x));
}

/** The references the person can choose from for round 2, most cited first. */
export function paperChoices(projectId) {
  const doc = getEntry(projectId)?.doc;
  const refs = refsOf(projectId);
  const ranked = keyReferences(doc ? docText(doc) : '', refs, 200);
  const cited = new Set(ranked.map((x) => x.ref.number));
  return [
    ...ranked.map((x) => ({ number: x.ref.number, raw: x.ref.raw, count: x.count })),
    ...refs.filter((r) => !cited.has(r.number)).map((r) => ({ number: r.number, raw: r.raw, count: 0 })),
  ];
}

function freshPanel(projectId) {
  return {
    v: PANEL_VERSION, at: Date.now(), status: 'running',
    weak: { state: 'waiting', items: [], error: '' },
    refs: { state: 'waiting', papers: pickPapers(projectId), error: '' },
    assume: { state: 'waiting', items: [], error: '' },
  };
}

const patch = (projectId, fn) => setPanel(projectId, (p) => (p ? fn(p) : p));
const patchPaper = (projectId, number, change) => patch(projectId, (p) => ({
  ...p, refs: { ...p.refs, papers: p.refs.papers.map((x) => (x.number === number ? { ...x, ...change } : x)) },
}));

/** Start the panel, or carry on with it. fresh: start again (the old answers are kept in the record you saved). */
export function startPanel(projectId, { fresh = false } = {}) {
  const old = getPanel(projectId);
  if (fresh || !old || old.v !== PANEL_VERSION) setPanel(projectId, () => freshPanel(projectId));
  else patch(projectId, (p) => ({ ...p, status: 'running' }));
  run(projectId);
}

export function pausePanel(projectId) {
  panelRuns.get(projectId)?.abort();
  patch(projectId, (p) => ({ ...p, status: 'paused' }));
  panelTryNow(projectId);
}

/** Ask one round again from the start. */
export function againStage(projectId, stage) {
  patch(projectId, (p) => (stage === 'refs'
    ? { ...p, status: 'running', refs: { ...p.refs, papers: p.refs.papers.map((x) => ({ ...x, state: x.abstract ? 'waiting' : 'waiting', items: [], verdict: '', summary: '' })) } }
    : { ...p, status: 'running', [stage]: { state: 'waiting', items: [], error: '' } }));
  run(projectId);
}

/** Use these papers for round 2 (up to five). Papers already checked keep their questions and answers. */
export function choosePapers(projectId, numbers) {
  const picked = pickPapers(projectId, numbers.slice(0, 5));
  patch(projectId, (p) => ({
    ...p, status: 'running',
    refs: { ...p.refs, papers: picked.map((x) => p.refs.papers.find((o) => o.number === x.number) || x) },
  }));
  run(projectId);
}

/** The person gives the paper's abstract or their notes on its findings themselves. */
export function paperText(projectId, number, text) {
  patchPaper(projectId, number, { abstract: String(text).slice(0, 8000), source: 'you', state: 'waiting', error: '' });
  patch(projectId, (p) => ({ ...p, status: 'running' }));
  run(projectId);
}

const mapItem = (p, id, fn) => {
  const each = (list) => (list || []).map((it) => (it.id === id ? fn(it) : it));
  return {
    ...p,
    weak: { ...p.weak, items: each(p.weak.items) },
    assume: { ...p.assume, items: each(p.assume.items) },
    refs: { ...p.refs, papers: p.refs.papers.map((x) => ({ ...x, items: each(x.items) })) },
  };
};

/** Save the author's own answer to the newest question of a point. */
export function answerItem(projectId, id, text) {
  const words = String(text || '').trim();
  if (!words) return;
  patch(projectId, (p) => mapItem(p, id, (it) => {
    const thread = [...it.thread];
    const last = thread[thread.length - 1];
    // Changing the answer to the same question keeps one answer, the newest, with its time.
    if (last?.role === 'a') thread[thread.length - 1] = { role: 'a', text: words, at: Date.now(), edited: true };
    else thread.push({ role: 'a', text: words, at: Date.now() });
    return { ...it, thread, state: 'answered' };
  }));
}

/** Leave a point for now, or bring it back. */
export function setItemState(projectId, id, state) {
  patch(projectId, (p) => mapItem(p, id, (it) => ({ ...it, state })));
}

async function askWithRetry(projectId, prompt, step, runScope = panelRuns.get(projectId) || newAiRunScope()) {
  for (let n = 1; n <= TRIES; n += 1) {
    runScope.check();
    setLive(projectId, { ...(live.get(projectId) || {}), step, wait: null });
    try {
      const result = await ask(n > 1 ? `${prompt}\n\nReply with valid JSON only.` : prompt, runScope.options());
      runScope.check();
      return result;
    } catch (e) {
      runScope.check();
      if (!canRetry(e) || n === TRIES) throw e;
      const secs = waitFor(n);
      setLive(projectId, { ...(live.get(projectId) || {}), step, wait: { until: Date.now() + secs * 1000, reason: e?.message || String(e), attempt: n } });
      await sleep(projectId, secs * 1000);
    }
  }
  throw new Error('The AI stayed busy.');
}

/** The examiner reads the author's answer: it holds, or one sharper question follows. */
export async function pressFurther(projectId, id) {
  const panel = getPanel(projectId);
  const it = panelItems(panel).find((x) => x.id === id);
  const last = it?.thread[it.thread.length - 1];
  if (!it || last?.role !== 'a') return null;
  const facts = factsOf(projectId);
  setLive(projectId, { ...(live.get(projectId) || {}), asking: id });
  try {
    let out = null;
    const followScope = newAiRunScope();
    for (let n = 0; n < 2 && !out; n += 1) out = checkFollow(await askWithRetry(projectId, followPrompt({ item: it, answer: last.text, language: facts.language }), 'follow', followScope));
    if (!out) throw new Error('The AI answer could not be read. Try again.');
    patch(projectId, (p) => mapItem(p, id, (x) => ({
      ...x,
      thread: [...x.thread, { role: 'n', text: out.note, at: Date.now() }, ...(out.holds ? [] : [{ role: 'q', text: out.question, at: Date.now() }])],
      state: out.holds ? 'holds' : 'open',
    })));
    return out;
  } finally {
    const now = live.get(projectId);
    if (now) setLive(projectId, { ...now, asking: '' });
  }
}

// ---------- finding what a cited paper reports ----------

async function europePmc(query) {
  const res = await fetch(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(query)}&format=json&resultType=core&pageSize=3`);
  if (!res.ok) throw new Error(`Europe PMC ${res.status}`);
  return (await res.json())?.resultList?.result || [];
}

const clean = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

/** The paper's abstract from Europe PMC (by DOI, then by title), else Crossref. '' when none is open. */
export async function findAbstract(paper) {
  try {
    if (paper.doi) {
      const [hit] = await europePmc(`DOI:"${paper.doi}"`);
      if (hit?.abstractText) return { abstract: clean(hit.abstractText), source: 'Europe PMC' };
    }
    if (paper.title && paper.title.length > 20) {
      const hits = await europePmc(`TITLE:"${paper.title.replace(/"/g, '').slice(0, 200)}"`);
      const hit = hits.find((h) => h.abstractText && titleFit(h.title || '', paper.raw || paper.title, paper.title) >= 0.75);
      if (hit) return { abstract: clean(hit.abstractText), source: 'Europe PMC' };
    }
  } catch { /* try Crossref next */ }
  if (paper.doi) {
    try {
      const res = await fetch(`https://api.crossref.org/works/${encodeURIComponent(paper.doi)}`);
      if (res.ok) {
        const text = clean((await res.json())?.message?.abstract);
        if (text.length > 120) return { abstract: text, source: 'Crossref' };
      }
    } catch { /* none open */ }
  }
  return { abstract: '', source: '' };
}

// ---------- the work ----------

async function roundOf(projectId, stage) {
  const doc = getEntry(projectId)?.doc;
  if (!doc) return 'stop';
  const facts = factsOf(projectId);
  const kinds = stage === 'weak'
    ? ['abstract', 'introduction', 'methods', 'results', 'discussion', 'conclusion', '']
    : ['introduction', 'methods', 'results', 'discussion', 'conclusion', ''];
  const text = focusText(doc, kinds, 16000);
  const prompt = stage === 'weak' ? weakPrompt({ text, facts, language: facts.language }) : assumePrompt({ text, facts, language: facts.language });
  patch(projectId, (p) => ({ ...p, [stage]: { ...p[stage], state: 'working', error: '' } }));
  let items = null;
  for (let n = 0; n < 2 && !items; n += 1) {
    const reply = await askWithRetry(projectId, prompt, stage);
    items = stage === 'weak' ? checkWeak(reply, text, doc) : checkAssume(reply, text, doc);
  }
  if (!items) throw new Error('The AI answer could not be read.');
  patch(projectId, (p) => ({ ...p, [stage]: { state: 'done', items, error: '', at: Date.now() } }));
  return 'next';
}

async function paperRound(projectId, paper) {
  const facts = factsOf(projectId);
  let { abstract, source } = paper;
  if (!abstract && paper.state !== 'no-text') {
    patchPaper(projectId, paper.number, { state: 'fetching' });
    setLive(projectId, { ...(live.get(projectId) || {}), step: `paper:${paper.number}`, wait: null });
    ({ abstract, source } = await findAbstract(paper));
    if (!abstract) { patchPaper(projectId, paper.number, { state: 'no-text' }); return; }
    patchPaper(projectId, paper.number, { abstract, source });
  }
  if (!abstract) return;
  if (!paper.sentences.length) { patchPaper(projectId, paper.number, { state: 'done', verdict: 'cannot-tell', summary: '', items: [] }); return; }
  patchPaper(projectId, paper.number, { state: 'working', error: '' });
  // Later papers that disagree with it, each with its own citing sentence (labels the researcher set are kept).
  let contrasting = [];
  if (paper.doi) {
    try {
      const entry = stanceEntry(paper.doi) || await runStance(paper.doi, { title: paper.title, year: paper.year, max: 60, labelMax: 40 });
      contrasting = contrastingLines(entry?.rows || []);
    } catch { /* the round goes on without them */ }
  }
  const doc = getEntry(projectId)?.doc;
  let out = null;
  for (let n = 0; n < 2 && !out; n += 1) {
    const reply = await askWithRetry(projectId, refPrompt({ paper: { ...paper, abstract }, sentences: paper.sentences, contrasting, language: facts.language }), `paper:${paper.number}`);
    out = checkRef(reply, paper.sentences, paper, doc);
  }
  if (!out) throw new Error('The AI answer could not be read.');
  patchPaper(projectId, paper.number, { state: 'done', verdict: out.verdict, summary: out.summary, items: out.items, contrasting: contrasting.length, at: Date.now() });
}

const running = new Set();

const panelRuns = new Map();
async function run(projectId) {
  if (running.has(projectId)) return;
  running.add(projectId);
  const scope = newAiRunScope();
  panelRuns.set(projectId, scope);
  try {
    for (;;) {
      try { scope.check(); } catch { break; }
      const panel = getPanel(projectId);
      if (!panel || panel.status !== 'running') break;
      if (!hasKey()) { patch(projectId, (p) => ({ ...p, status: 'needs-key' })); break; }
      try {
        if (panel.weak.state !== 'done') { await roundOf(projectId, 'weak'); }
        else {
          const paper = panel.refs.papers.find((x) => ['waiting', 'fetching', 'working'].includes(x.state));
          if (paper) await paperRound(projectId, paper);
          else if (panel.assume.state !== 'done') await roundOf(projectId, 'assume');
          else { patch(projectId, (p) => ({ ...p, status: 'done', doneAt: Date.now() })); break; }
        }
      } catch (e) {
        if (e?.message === 'stopped') break;
        const reason = e?.message || String(e);
        if (!canRetry(e)) { patch(projectId, (p) => ({ ...p, status: 'needs-key', error: reason })); break; }
        // Busy for too long: stop here; "Carry on" picks it up where it stopped.
        patch(projectId, (p) => ({ ...p, status: 'paused', error: 'The AI stayed busy. Carry on in a few minutes.' }));
        break;
      }
      await sleep(projectId, GAP);
    }
  } finally {
    scope.abort();
    panelRuns.delete(projectId);
    running.delete(projectId);
    const now = live.get(projectId);
    setLive(projectId, now?.asking ? { asking: now.asking } : null);
  }
}

/** Carry on with every panel that was running when the app closed. */
export function resumePanels() {
  for (const entry of getStore('manuscripts', []) || []) {
    if (entry?.panel?.status === 'running') run(entry.id);
  }
}
