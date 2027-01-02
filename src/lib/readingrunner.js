// Runs the reading tools: the extraction table (in the background, a few
// papers at a time, saved after each batch), the summary of one paper, the
// comparison and the cited answers. When the AI is busy or over its limit it
// waits and tries again by itself. Results are saved on the device and, when
// signed in, in the account (store key 'reading'). The text of uploaded PDFs
// ('readingDocs') goes to the account too, so other devices can read them.
// Fetched abstracts and free full texts ('readingText') stay on this device:
// they can be fetched again anywhere.
import { useSyncExternalStore } from 'react';
import { newAiRunScope } from './aiRunScope.js';
import { ask, hasKey } from './ai.js';
import { getStore, setStore, uid } from './store.js';
import { canRetry, waitFor } from './fullreview.js';
import { parseJsonReply } from './fixes.js';
import { europePmcFullText, referenceTexts } from './sources.js';
import {
  citedFromReply, citedPrompt, compareFromReply, comparePrompt, extractPrompt, pagesOf,
  rowsFromReply, sourceOf, summaryFromReply, summaryPrompt,
} from './reading.js';

const TRIES = 6;

// ---------- what is happening now (only while the app is open) ----------

const live = new Map();
const subs = new Set();
const setLive = (id, value) => { if (value) live.set(id, value); else live.delete(id); subs.forEach((fn) => fn()); };
const subscribe = (fn) => { subs.add(fn); return () => subs.delete(fn); };
/** { step, wait: { until, reason, attempt } } while an item is being worked on, else null. */
export function useReadingLive(id) {
  const snap = () => live.get(id) || null;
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
export function readingTryNow(id) { sleepers.get(id)?.(); }

const language = () => ((getStore('settings', {}) || {}).lang === 'ar' ? 'Arabic' : 'English');

/**
 * Which AI answered just now, and when: a saved reading keeps both, so a summary,
 * a table, a comparison or an answer shown again says which model made it and on
 * which day, and is labelled a replay rather than a fresh read (developer review,
 * 17 Dec 2026). The AI layer records the model that actually answered, so this is
 * the same name the review shows.
 */
function answeredBy() {
  const usage = getStore('aiUsage', {}) || {};
  return { provider: usage.last || '', model: usage.lastModel || '', at: Date.now() };
}

// ---------- saved items ----------

export const items = () => getStore('reading', []) || [];
export const itemOf = (id) => items().find((x) => x.id === id) || null;
function saveItem(item) {
  const next = { ...item, updatedAt: Date.now() };
  const list = items();
  setStore('reading', list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? next : x)) : [next, ...list]);
  return next;
}
export function patchItem(id, fn) {
  const it = itemOf(id);
  return it ? saveItem(fn(it)) : null;
}
export function removeItem(id) {
  stops.add(id);
  setStore('reading', items().filter((x) => x.id !== id));
}

// ---------- the papers ----------

export const docs = () => getStore('readingDocs', []) || [];
const texts = () => getStore('readingText', {}) || {};

/** Reads a PDF on the device into pages of text and keeps it here. */
export async function addPdf(file,extra={}) {
  return addPdfData(await file.arrayBuffer(), file.name,extra);
}

/** The same, from the bytes of a PDF (an open copy downloaded by the literature pipeline). */
export async function addPdfData(data, name, extra = {}) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.min.mjs');
  const worker = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(data) }).promise;
  const pages = [];
  for (let n = 1; n <= pdf.numPages; n += 1) {
    const content = await (await pdf.getPage(n)).getTextContent();
    pages.push(content.items.map((item) => item.str).join(' ').replace(/\s+/g, ' ').trim());
  }
  if (pages.join(' ').trim().length < 200) throw new Error('scanned');
  let title = '';
  try { title = String((await pdf.getMetadata())?.info?.Title || '').trim(); } catch { /* no title */ }
  const doc = { id: uid(), name, title: title.length > 8 ? title : '', pages, addedAt: Date.now(), ...extra };
  setStore('readingDocs', [doc, ...docs()]);
  return doc;
}
export function removeDoc(id) { setStore('readingDocs', docs().filter((d) => d.id !== id)); }

/** The reference list of a project's paper, as papers. */
export function projectRefs(projectId) {
  const project = (getStore('projects', []) || []).find((p) => p.id === projectId);
  return (project?.manuscript?.analysis?.references || []).map((r) => {
    const rec = r.record || {};
    return {
      key: `ref:${projectId}:${r.number}`, number: r.number, title: rec.title || String(r.raw || '').slice(0, 160),
      year: rec.year || r.year || '', doi: rec.doi || r.doi || '', authors: rec.authors || [], raw: r.raw || '',
    };
  });
}

/** Fetches the abstracts (and free full texts) of a project's references and keeps them on the device. */
export async function fetchRefTexts(projectId, onProgress = () => {}) {
  const refs = projectRefs(projectId);
  const { sources } = await referenceTexts(refs.map((r) => ({ number: r.number, title: r.title, doi: r.doi })), { onProgress, limit: 80, fullTexts: 15 });
  const next = { ...texts() };
  for (const s of sources) next[`ref:${projectId}:${s.number}`] = { text: s.text.slice(0, 60000), kind: s.kind === 'full' ? 'full' : 'abstract', at: Date.now() };
  setStore('readingText', next);
  return sources.length;
}

/** Every key to a reading source: lib:<id>, doc:<id> or ref:<project>:<n>. Null when it is not on this device. */
export function resolve(key) {
  if (key.startsWith('doc:')) {
    const d = docs().find((x) => x.id === key.slice(4));
    return d ? sourceOf(d) : null;
  }
  if (key.startsWith('lib:')) {
    const p = (getStore('library', []) || []).find((x) => x.id === key.slice(4));
    if (!p) return null;
    const full = texts()[key];
    return sourceOf(p, { fullText: full?.kind === 'full' ? full.text : '' });
  }
  if (key.startsWith('ref:')) {
    const [, projectId, number] = key.split(':');
    const r = projectRefs(projectId).find((x) => String(x.number) === number);
    if (!r) return null;
    const t = texts()[key];
    const s = sourceOf({ id: key, title: r.title, year: r.year, doi: r.doi, authors: r.authors, abstract: t?.text || '' });
    return { ...s, key, label: `[${r.number}] ${s.cite}`, cite: `[${r.number}] ${s.cite}`, kind: t ? t.kind : 'none' };
  }
  return null;
}

/** Fetches the free full text of library papers where Europe PMC has it (kept on the device). */
async function fetchFullTexts(keys, onStep) {
  const next = { ...texts() };
  let n = 0;
  for (const key of keys.filter((k) => k.startsWith('lib:') && !next[k])) {
    const p = (getStore('library', []) || []).find((x) => x.id === key.slice(4));
    if (!p || (!p.doi && !p.pmid)) continue;
    n += 1;
    onStep(n);
    try {
      const full = await europePmcFullText({ doi: p.doi, pmid: p.pmid });
      next[key] = full ? { text: full.slice(0, 60000), kind: 'full', at: Date.now() } : { text: '', kind: 'none', at: Date.now() };
    } catch { /* abstract only */ }
  }
  setStore('readingText', next);
}

// ---------- asking, with waits ----------

const tooLong = (e) => /too long|413|context|maximum|tokens/i.test(String(e?.message || e));

/** Asks for JSON, waiting and trying again by itself when the AI is busy; a reply too long halves the text sent. */
export async function askJson(id, build, step, { maxAttempts = TRIES } = {}) {
  const run = aiRuns.get(id) || beginRun(id);
  let limitScale = 1;
  for (let n = 1; n <= maxAttempts; n += 1) {
    if (stops.has(id)) throw new Error('stopped');
    run.check();
    setLive(id, { step, wait: null });
    try {
      const reply = await ask(`${build(limitScale)}${n > 1 ? '\n\nReply with valid JSON only, nothing else.' : ''}`, run.options());
      run.check();
      const json = parseJsonReply(reply);
      if (json) return json;
      if (n >= Math.min(3, maxAttempts)) throw new Error('The AI did not give a readable answer. Try again.');
    } catch (e) {
      run.check();
      if (stops.has(id) || e.message === 'stopped' || /not approved sending|nothing was sent|identifiable patient/i.test(String(e.message||''))) throw e;
      if (tooLong(e) && limitScale > 0.25) { limitScale /= 2; continue; }
      if (!canRetry(e) || n === maxAttempts) throw e;
      const secs = waitFor(n);
      setLive(id, { step, wait: { until: Date.now() + secs * 1000, reason: e?.message || String(e), attempt: n } });
      await sleep(id, secs * 1000);
    }
  }
  throw new Error('The AI stayed busy. Try again in a few minutes.');
}

const stops = new Set();
const aiRuns = new Map();
const beginRun = (id) => {
  aiRuns.get(id)?.abort();
  const run = newAiRunScope();
  aiRuns.set(id, run);
  return run;
};
export const finishAiRun = (id) => { aiRuns.get(id)?.abort(); aiRuns.delete(id); };
export const isStopped = (id) => stops.has(id);
export const clearStop = (id) => { stops.delete(id); beginRun(id); };
export const setReadingLive = (id, value) => { if (!value) finishAiRun(id); setLive(id, value); };
const running = new Set();
/** Pause a table that is being built. */
export function pauseItem(id) {
  stops.add(id);
  aiRuns.get(id)?.abort();
  readingTryNow(id);
}

// ---------- extraction table ----------

export function newTable({ question, columns, keys, fullText, projectId }) {
  return saveItem({ id: uid(), kind: 'table', ...(projectId!==undefined?{projectId}:{}), question, columns, keys, fullText: Boolean(fullText), rows: [], state: 'working', createdAt: Date.now() });
}

/** Builds (or carries on building) a table: papers with full PDFs one at a time, abstracts five at a time. */
export async function runTable(id) {
  if (running.has(id) || !hasKey()) return;
  running.add(id);
  clearStop(id);
  try {
    let t = patchItem(id, (x) => ({ ...x, state: 'working', error: '' }));
    if (!t) return;
    if (t.fullText) await fetchFullTexts(t.keys, (n) => setLive(id, { step: `full:${n}`, wait: null }));
    const done = new Set((t.rows || []).map((r) => r.key));
    const todo = t.keys.filter((k) => !done.has(k));
    const missing = [];
    const queue = [];
    let batch = [];
    for (const key of todo) {
      const s = resolve(key);
      if (!s) { missing.push(key); continue; }
      if (s.kind === 'none') { queue.push([{ ...s, empty: true }]); continue; }
      if (s.kind === 'pdf' || s.kind === 'full') { queue.push([s]); continue; }
      batch.push(s);
      if (batch.length === 5) { queue.push(batch); batch = []; }
    }
    if (batch.length) queue.push(batch);
    let count = done.size;
    for (const group of queue) {
      if (stops.has(id)) break;
      let rows;
      if (group[0].empty) {
        rows = rowsFromReply({}, group, t.columns).map((r) => ({ ...r, rel: 'no', why: 'no abstract or text to read', read: false }));
      } else {
        const one = group.length === 1;
        const reply = await askJson(id, (scale) => extractPrompt({
          question: t.question, columns: t.columns, sources: group, language: language(),
          limit: Math.round((one ? 26000 : 3500) * scale),
        }), `table:${count + 1}`);
        rows = rowsFromReply(reply, group, t.columns);
      }
      count += group.length;
      t = patchItem(id, (x) => ({ ...x, rows: [...(x.rows || []).filter((r) => !rows.some((n) => n.key === r.key)), ...rows] }));
      if (!t) return;
    }
    const by = answeredBy();
    patchItem(id, (x) => ({
      ...x,
      state: stops.has(id) ? 'paused' : 'done',
      ...(count ? by : {}),
      missing: missing.length ? missing : undefined,
    }));
  } catch (e) {
    patchItem(id, (x) => ({ ...x, state: e.message === 'stopped' ? 'paused' : 'error', error: e.message === 'stopped' ? '' : (e?.message || String(e)) }));
  } finally {
    running.delete(id);
    finishAiRun(id);
    setLive(id, null);
  }
}

/** On start-up, carry on with any table that was still being built. */
export function resumeReading() {
  if (!hasKey()) return;
  for (const t of items()) if (t.kind === 'table' && t.state === 'working') runTable(t.id);
}

/** Sorted rows: papers that answer the question first. */
export function sortedRows(table) {
  const rank = { yes: 0, partly: 1, no: 2 };
  return [...(table.rows || [])].sort((a, b) => (rank[a.rel] ?? 1) - (rank[b.rel] ?? 1));
}

// ---------- one paper: summary and suggested questions ----------

export const summaryOf = (key,projectId) => items().find((x) => x.kind === 'summary' && x.key === key && (projectId===undefined||(x.projectId||null)===(projectId||null))) || null;

export async function runSummary(key,projectId) {
  const s = resolve(key);
  if (!s) throw new Error('This paper is not on this device.');
  if (s.kind === 'none') throw new Error('There is no abstract or text to read for this paper.');
  const old = summaryOf(key,projectId);
  const id = old?.id || uid();
  clearStop(id);
  try {
    const reply = await askJson(id, (scale) => summaryPrompt(s, language(), Math.round(30000 * scale)), 'summary');
    const sum = summaryFromReply(reply, s);
    if (!sum) throw new Error('The AI did not give a readable summary. Try again.');
    // The date and the model travel with the summary: shown again later, it says so.
    return saveItem({ ...(old || {}), id, kind: 'summary', ...(projectId!==undefined?{projectId}:{}), key, cite: s.cite, title: s.title, sourceKind: s.kind, ...sum, ...answeredBy(), answers: old?.answers || [], createdAt: old?.createdAt || Date.now() });
  } finally { finishAiRun(id); setLive(id, null); }
}

// ---------- answers that cite the paper and the page ----------

/**
 * Asks one or more papers a question. Every statement in the answer cites the
 * paper and page, and the app checks the quoted words are on that page.
 * attachTo: the id of a summary to keep the answer under, else it is kept on its own.
 */
export async function runCited({ question, keys, attachTo = null, projectId }) {
  const sources = keys.map(resolve).filter((s) => s && s.kind !== 'none');
  if (!sources.length) throw new Error('None of these papers has text to read on this device.');
  const id = attachTo || uid();
  clearStop(id);
  try {
    const ask = (extra = '') => askJson(id, (scale) => citedPrompt({ question, sources, language: language(), limit: Math.round(40000 * scale) }) + extra, 'answer');
    let ans = citedFromReply(await ask(), sources);
    if (ans && ans.placeholders && !stops.has(id)) {
      // The model copied the template's placeholder instead of writing the answer: ask once more.
      const again = citedFromReply(await ask('\n\nReminder: your last reply put a placeholder in "t". Each "t" must be a full sentence of the answer in your own words.'), sources);
      if (again && (again.parts.length || again.notFound)) ans = again;
    }
    if (!ans || (!ans.parts.length && !ans.notFound && ans.placeholders)) throw new Error('The AI did not give a readable answer. Try again.');
    delete ans.placeholders;
    const answer = { id: uid(), question, keys: sources.map((s) => s.key), ...ans, ...answeredBy() };
    if (attachTo) {
      patchItem(attachTo, (x) => ({ ...x, answers: [answer, ...(x.answers || [])].slice(0, 30) }));
    } else {
      saveItem({ ...answer, id: answer.id, kind: 'answer', ...(projectId!==undefined?{projectId}:{}), createdAt: Date.now() });
    }
    return answer;
  } finally { finishAiRun(id); setLive(id, null); }
}

// ---------- comparison ----------

export async function runCompare({ keys, aspects, projectId }) {
  const sources = keys.map(resolve).filter((s) => s && s.kind !== 'none');
  if (sources.length < 2) throw new Error('Pick two or more papers that have text to read.');
  const id = uid();
  try {
    const reply = await askJson(id, (scale) => comparePrompt({ sources, aspects, language: language(), limit: Math.round(Math.max(3000, 40000 / sources.length) * scale) }), 'compare');
    const cmp = compareFromReply(reply, sources, aspects);
    if (!cmp) throw new Error('The AI did not give a readable comparison. Try again.');
    return saveItem({ id, kind: 'compare', ...(projectId!==undefined?{projectId}:{}), keys: sources.map((s) => s.key), cites: sources.map((s) => s.cite), aspects, ...cmp, ...answeredBy(), createdAt: Date.now() });
  } finally { finishAiRun(id); setLive(id, null); }
}

export { pagesOf };
