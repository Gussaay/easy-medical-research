// Where the paper's editable copy lives: the 'manuscripts' list, one entry
// per project, kept on the device and in the person's account (synced like
// projects and library). The first upload's plain text stays under
// manuscriptText:<id> on the device as the starting point.
import { getStore, setStore, useStore, uid } from './store.js';
import { changed, docChanges, docText, editPara, isHeading, newDoc, paraDiff, printedLines, wordDiff } from './tracked.js';
import { isTableRow, rowCells } from './tables.js';
import { figureNumber, isFigure } from './figures.js';
import { MAX_DRAFTS, fingerprint, logEntry, pruneLog } from './writingHistory.js';
import { outline, topOf } from './outline.js';
import { trackedDocx } from './docx.js';
import { hasCover, replacedByFront } from './front.js';
import { marksFor } from './layoutdoc.js';
import { levelOf, pieces } from './flowtext.js';
import { repairArabicDoc } from './arabicrepair.js';
import { keepTyping, typedWords, typingInDoc } from './typing.js';
import { appendVersion, versionKey } from './versionComparison.js';

export const textKey = (id) => `manuscriptText:${id}`;

const all = () => getStore('manuscripts', []) || [];

/** The editable copy, made from the uploaded text the first time. null if there is no text. */
export function getDoc(projectId, name = '') {
  const found = all().find((m) => m.id === projectId);
  if (found?.doc) return found.doc;
  const text = getStore(textKey(projectId), '');
  if (!text) return null;
  return newDoc(text, { lines: /\.docx$/i.test(name) || (/\.txt$|\.md$/i.test(name) && !printedLines(text)) });
}

/** The whole saved entry for a project: { id, doc, history, review, updatedAt }. */
export function getEntry(projectId) {
  return all().find((m) => m.id === projectId) || null;
}

function putEntry(projectId, change) {
  const list = all();
  const old = list.find((m) => m.id === projectId) || { id: projectId };
  const rest = list.filter((m) => m.id !== projectId);
  const now = Date.now();
  // docAt changes only when the document itself does, so sync can tell a newer document from newer progress.
  setStore('manuscripts', [{ ...old, ...change, id: projectId, updatedAt: now, ...('doc' in change ? { docAt: now } : {}) }, ...rest]);
}

/** Make sure the editable copy is saved, so every later step can be undone. */
export function ensureDoc(projectId, name = '') {
  const found = getEntry(projectId);
  if (found?.doc) return found.doc;
  const doc = getDoc(projectId, name);
  if (doc) {
    putEntry(projectId, { doc, history: [], log: found?.log?.length ? found.log : [] });
    if (!found?.log?.length) startLog(projectId, doc);
  }
  return doc;
}

// ---------- the writing history: every saved step, and full drafts at chosen stages ----------

export const draftsKey = (id) => `drafts:${id}`;

function patchLog(projectId, at, change) {
  const entry = getEntry(projectId);
  if (!entry?.log) return;
  putEntry(projectId, { log: entry.log.map((e) => (e.at === at ? { ...e, ...change } : e)) });
}

function startLog(projectId, doc) {
  const text = docText(doc);
  const e = logEntry({ stage: 'start', label: 'Uploaded', words: text.split(/\s+/).filter(Boolean).length });
  putEntry(projectId, { log: [e] });
  fingerprint(text).then((hash) => patchLog(projectId, e.at, { hash })).catch(() => {});
  keepDraft(projectId, 'Uploaded', text).catch(() => {});
}

/** Save the whole text as a draft at a stage (e.g. "Sent to supervisor"). The oldest automatic drafts go first. */
export async function keepDraft(projectId, stage, text = getManuscriptText(projectId)) {
  if (!text) return null;
  const owner = getStore('account', null)?.uid || '';
  const hash = await fingerprint(text);
  if ((getStore('account',null)?.uid || '') !== owner) return null;
  const list = getStore(draftsKey(projectId), []) || [];
  const d = { id: uid(), at: Date.now(), stage: String(stage || 'Draft').slice(0, 80), words: text.split(/\s+/).filter(Boolean).length, hash, text };
  const next = appendVersion(list, d, MAX_DRAFTS);
  if (!next) return null;
  setStore(draftsKey(projectId), next);
  return d;
}

// This removes a local snapshot only, never the live manuscript or its first upload.
export function removeDraft(projectId, key) {
  const list = getStore(draftsKey(projectId), []) || [];
  const i = list.findIndex((d, index) => versionKey(d, index) === key);
  if (i <= 0) return false;
  setStore(draftsKey(projectId), list.filter((_, index) => index !== i));
  return true;
}

const AUTO_DRAFT_GAP = 6 * 3600 * 1000;

function logStep(projectId, before, after, label, by) {
  const changes = docChanges(before, after);
  const touched = after.paras.filter((p) => {
    const old = before?.paras.find((q) => q.id === p.id);
    return !old || old.t !== p.t || old.o !== p.o;
  });
  if (!changes.length && !touched.length) return;
  // A tracked change is the work of whoever made it; accepting or rejecting is the author's decision.
  const tracked = touched.find((p) => changed(p));
  const who = by || (tracked ? tracked.by : 'You');
  const text = docText(after);
  const entry = getEntry(projectId);
  const log = entry?.log || [];
  const e = logEntry({ label: label || (changes.length ? '' : 'Decision on a tracked change'), by: who, changes, words: text.split(/\s+/).filter(Boolean).length });
  putEntry(projectId, { log: pruneLog([...log, e]) });
  fingerprint(text).then((hash) => patchLog(projectId, e.at, { hash })).catch(() => {});
  const drafts = getStore(draftsKey(projectId), []) || [];
  if (!drafts.length || Date.now() - drafts[drafts.length - 1].at > AUTO_DRAFT_GAP) keepDraft(projectId, 'Automatic save', text).catch(() => {});
}

// ---------- every step kept, so the last 10 in each section can be undone ----------

const same = (a, b) => a && b && a.o === b.o && a.t === b.t;
const lean = (p) => ({ id: p.id, o: p.o, ...(p.t !== undefined ? { t: p.t } : {}), ...(p.by ? { by: p.by } : {}), ...(p.why ? { why: p.why } : {}), ...(p.at ? { at: p.at } : {}) });
const PER_SECTION = 30;
const MAX_CHARS = 700000;

/** What changed between two versions, as one undo step, or null when nothing did. */
export function historyStep(before, after, label = '', trees = null) {
  if (!before || !after) return null;
  const was = new Map(before.paras.map((p, i) => [p.id, { p, prev: i ? before.paras[i - 1].id : null }]));
  const now = new Map(after.paras.map((p) => [p.id, p]));
  const prior = [];
  const next = [];
  after.paras.forEach((p) => {
    const old = was.get(p.id);
    if (!old) next.push(lean(p));
    else if (!same(old.p, p)) { next.push(lean(p)); prior.push({ p: lean(old.p), prev: old.prev }); }
  });
  before.paras.forEach((p, i) => { if (!now.has(p.id)) prior.push({ p: lean(p), prev: i ? before.paras[i - 1].id : null }); });
  const look = before.fmt !== after.fmt && JSON.stringify(before.fmt || {}) !== JSON.stringify(after.fmt || {});
  const whole = JSON.stringify(before.look || {}) !== JSON.stringify(after.look || {});
  if (!prior.length && !next.length && !look && !whole) return null;
  const treeNow = trees?.now || outline(after);
  const treeWas = trees?.was || outline(before);
  const tops = [...new Set([
    ...(look ? Object.keys(after.fmt || {}).filter((id) => after.fmt[id] !== before.fmt?.[id]).map((id) => topOf(treeNow, id)) : []),
    ...next.map((p) => topOf(treeNow, p.id)),
    ...prior.filter((x) => !now.has(x.p.id)).map((x) => topOf(treeWas, x.p.id)),
  ].filter(Boolean))];
  return { id: uid(), at: Date.now(), label: String(label || '').slice(0, 140), tops, prior, next, ...(look ? { fmt: before.fmt || {} } : {}), ...(whole ? { look: before.look || {} } : {}) };
}

/** Keep the newest 30 steps of each section, and the whole list within a size the device can hold. */
export function pruneHistory(list) {
  const count = {};
  const kept = [];
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const h = list[i];
    const tops = h.tops.length ? h.tops : ['?'];
    const wanted = tops.some((t) => (count[t] || 0) < PER_SECTION);
    tops.forEach((t) => { count[t] = (count[t] || 0) + 1; });
    if (wanted) kept.unshift(h);
  }
  while (kept.length > 1 && JSON.stringify(kept).length > MAX_CHARS) kept.shift();
  return kept;
}

/**
 * Put one undo step back: changed paragraphs get their earlier text, new
 * ones go, removed ones return where they were. Throws when a paragraph has
 * changed since, so a later step is never lost by undoing an earlier one.
 */
export function undoStep(doc, step) {
  const priorIds = new Set(step.prior.map((x) => x.p.id));
  const byId = new Map(doc.paras.map((p) => [p.id, p]));
  for (const p of step.next) {
    const nowP = byId.get(p.id);
    if (nowP && !same(nowP, p)) throw new Error('That part has changed since. Undo the later step first.');
  }
  const back = new Map(step.prior.map((x) => [x.p.id, x]));
  let paras = doc.paras
    .filter((p) => !(step.next.some((n) => n.id === p.id) && !priorIds.has(p.id)))
    .map((p) => (back.has(p.id) ? { ...back.get(p.id).p } : p));
  for (const x of step.prior) {
    if (paras.some((p) => p.id === x.p.id)) continue;
    const i = x.prev ? paras.findIndex((p) => p.id === x.prev) : -1;
    paras = [...paras.slice(0, i + 1), { ...x.p }, ...paras.slice(i + 1)];
  }
  return { ...doc, paras, ...(step.fmt ? { fmt: step.fmt } : {}), ...(step.look ? { look: step.look } : {}), at: Date.now() };
}

/** The undo steps of a section, newest first, at most 30. */
export function sectionSteps(entry, top) {
  return (entry?.history || []).filter((h) => h.tops.includes(top)).reverse().slice(0, PER_SECTION);
}

/** Undo the newest step of a section (or of the whole document when top is empty). */
export function undoLast(projectId, top = '') {
  const entry = getEntry(projectId);
  const list = entry?.history || [];
  const k = top ? list.map((h) => h.tops.includes(top)).lastIndexOf(true) : list.length - 1;
  if (k < 0 || !entry?.doc) return null;
  const step = list[k];
  const doc = undoStep(entry.doc, step);
  putEntry(projectId, { doc, history: list.filter((_, i) => i !== k) });
  return step;
}

/** Undo one step by its id, wherever it is in the list. Throws when its words have changed since. */
export function undoById(projectId, stepId) {
  const entry = getEntry(projectId);
  const list = entry?.history || [];
  const k = list.findIndex((h) => h.id === stepId);
  if (k < 0 || !entry?.doc) return null;
  const doc = undoStep(entry.doc, list[k]);
  putEntry(projectId, { doc, history: list.filter((_, i) => i !== k) });
  return list[k];
}

/** Undo several steps at once, newest first, in one write. Throws, changing nothing, when a later change stands on one of them.
 * before, after: the document around those steps, put back whole when nothing was changed since. */
export function undoMany(projectId, ids, { before = null, after = null } = {}) {
  const entry = getEntry(projectId);
  const want = new Set(ids.filter(Boolean));
  const steps = (entry?.history || []).filter((h) => want.has(h.id));
  if (!entry?.doc) return 0;
  let doc = entry.doc;
  if (before && after && after.at === doc.at) doc = { ...before, at: Date.now() };
  else {
    // Only the newest steps of a section are kept, so a long list may no longer be all here.
    if (steps.length < want.size) throw new Error('The document has changed since. Undo it in the editor.');
    for (const step of [...steps].reverse()) doc = undoStep(doc, step);
  }
  putEntry(projectId, { doc, history: entry.history.filter((h) => !want.has(h.id)) });
  return want.size;
}

const probeOf = (s) => String(s || '').replace(/\s+/g, ' ').toLowerCase().trim().slice(0, 60);

/** The newest step that put these words in, or null. */
export function stepWithText(entry, text) {
  const probe = probeOf(text);
  if (!probe) return null;
  const list = entry?.history || [];
  for (let k = list.length - 1; k >= 0; k -= 1) {
    if (list[k].next.some((p) => probeOf(p.t ?? p.o).includes(probe) || String(p.t ?? p.o ?? '').replace(/\s+/g, ' ').toLowerCase().includes(probe))) return list[k];
  }
  return null;
}

/** Undo the newest step that put these words in. */
export function undoByText(projectId, text) {
  const step = stepWithText(getEntry(projectId), text);
  return step ? undoById(projectId, step.id) : null;
}

export function saveDoc(projectId, doc, { label = '', keep = true, by = '' } = {}) {
  const entry = getEntry(projectId);
  const step = keep ? historyStep(entry?.doc, doc, label) : null;
  const history = step ? pruneHistory([...(entry?.history || []), step]) : (entry?.history || []);
  putEntry(projectId, { doc, history });
  if (entry?.doc) {
    if (!entry.log?.length) startLog(projectId, entry.doc);
    try { logStep(projectId, entry.doc, doc, label, by); } catch { /* the record never stops a save */ }
  }
  return step;
}

/**
 * Save several changes at once, each as its own undo step: steps [{ doc, label }], in the order they
 * were made. One write instead of one for each, so putting in forty suggestions does not hang the phone.
 * Returns the id of each step ('' where nothing changed).
 */
export function saveSteps(projectId, steps, { by = '' } = {}) {
  if (!steps.length) return [];
  const entry = getEntry(projectId);
  let before = entry?.doc;
  const doc = steps[steps.length - 1].doc;
  // The sections are read once for the whole batch: reading them again for each step stopped the screen for seconds.
  const trees = steps.length > 1 && before ? { was: outline(before), now: outline(doc) } : null;
  const made = steps.map(({ doc: d, label }) => { const h = historyStep(before, d, label || '', trees); before = d; return h; });
  putEntry(projectId, { doc, history: pruneHistory([...(entry?.history || []), ...made.filter(Boolean)]) });
  if (entry?.doc) {
    if (!entry.log?.length) startLog(projectId, entry.doc);
    try { logStep(projectId, entry.doc, doc, steps.length === 1 ? steps[0].label : `${steps.length} suggestions put in`, by); } catch { /* the record never stops a save */ }
  }
  return made.map((h) => h?.id || '');
}

/** Put back words typed in the document that a sudden shutdown kept from being saved. Returns how many paragraphs. */
export function recoverTyping(projectId) {
  const kept = typedWords(typingInDoc(projectId));
  if (!kept) return 0;
  keepTyping(typingInDoc(projectId), undefined);
  let doc = getEntry(projectId)?.doc;
  let n = 0;
  for (const p of Array.isArray(kept) ? kept : []) {
    const now = doc?.paras.find((x) => x.id === p.id);
    // Only over the very words they were typed on, so nothing newer is lost.
    if (!now || (now.t ?? now.o) !== p.base || p.text === p.base) continue;
    doc = editPara(doc, p.id, p.text, { by: 'You', why: 'Your edit' });
    n += 1;
  }
  if (n) saveDoc(projectId, doc, { label: 'Your typing, kept when the app closed' });
  return n;
}

/** Arabic that a PDF brought in with its letters the wrong way round, put right once in a document read before. */
export function repairArabic(projectId, name = '') {
  const doc = getEntry(projectId)?.doc;
  if (!doc) return 0;
  const { doc: next, count } = repairArabicDoc(doc, { tracked: /\.docx$/i.test(name), why: 'Arabic letters put back in order' });
  if (count) saveDoc(projectId, next, { label: 'Arabic letters put back in order' });
  return count;
}

export function dropDoc(projectId) {
  setStore('manuscripts', all().filter((m) => m.id !== projectId));
}

// ---------- the full review's results, kept with the document ----------

export function getReview(projectId) {
  return getEntry(projectId)?.review || null;
}

/** Change the saved review: fn(review) returns the new one. */
export function setReview(projectId, fn) {
  const entry = getEntry(projectId);
  const next = fn(entry?.review || null);
  putEntry(projectId, { review: next });
  return next;
}

// ---------- a new reading made beside his review ----------
// A re-read never writes into `review`. It is kept here until he chooses: his review
// stays whole on screen, and the new reading arrives next to it (owner, 18 Dec 2026).

export function getReading(projectId) {
  return getEntry(projectId)?.reading || null;
}

/** Change the reading being made beside his review: fn(reading) returns the new one. */
export function setReading(projectId, fn) {
  const entry = getEntry(projectId);
  const next = fn(entry?.reading || null);
  putEntry(projectId, { reading: next });
  return next;
}

/** The review a new reading replaced, kept so taking it can be undone. */
export function getReviewBefore(projectId) {
  return getEntry(projectId)?.reviewBefore || null;
}

export function setReviewBefore(projectId, review) {
  putEntry(projectId, { reviewBefore: review || null });
  return review || null;
}

// ---------- the examiner panel's questions and the author's answers ----------

export function getPanel(projectId) {
  return getEntry(projectId)?.panel || null;
}

/** Change the saved panel: fn(panel) returns the new one. */
export function setPanel(projectId, fn) {
  const next = fn(getPanel(projectId));
  putEntry(projectId, { panel: next });
  return next;
}

/** The saved entry, live. */
export function useEntry(projectId) {
  const [list] = useStore('manuscripts', []);
  return (list || []).find((m) => m.id === projectId) || null;
}

/** The paragraphs for the Word file, with table rows split into their cells. */
export function docParts(doc, { clean = false } = {}) {
  const out = replacedByFront(doc);
  // Bold, italic and the like go with the words they were set on.
  const OP = { eq: '=', ins: '+', del: '-' };
  const looked = (before, now, fmt) => {
    const marks = marksFor(fmt, now);
    if (!marks.length) return before === now ? [['=', now]] : wordDiff(before, now);
    return pieces(before, now, marks).map((x) => (x.f ? [OP[x.st], x.text, x.f] : [OP[x.st], x.text]));
  };
  return doc.paras
    .filter((p) => !out.has(p.id))
    .filter((p) => (clean ? (p.t ?? p.o) !== '' : true))
    .map((p) => {
      const now = p.t ?? p.o;
      // A figure keeps its place; the Word file draws it there.
      if (isFigure(now || p.o)) {
        if (clean && !now) return null;
        return { figure: figureNumber(now || p.o), inserted: !clean && p.o === '' && changed(p), deleted: !clean && now === '' && changed(p) };
      }
      const f = doc.fmt?.[p.id];
      const own = { ...(f?.style !== undefined ? { level: f.style } : {}), ...(f?.align ? { align: f.align } : {}) };
      const part = clean
        ? { ops: looked(now, now, f), heading: levelOf(now) > 0, ...own }
        : { ops: f?.marks?.length ? looked(p.o, now, f) : paraDiff(p), heading: levelOf(now || p.o) > 0, ...own, by: changed(p) ? p.by : '', inserted: p.o === '' && changed(p), deleted: p.t === '' && changed(p) };
      if (!isTableRow(now || p.o)) return part;
      // A row: each cell compared with the same cell before, when the row kept its cells.
      const after = rowCells(now || p.o);
      const before = rowCells(p.o || now);
      const cells = clean || !changed(p) ? after.map((c, i) => looked(c, c, f?.cells?.[i]))
        : p.o === '' ? after.map((c) => [['+', c]])
          : now === '' ? before.map((c) => [['-', c]])
            : before.length === after.length ? after.map((c, i) => wordDiff(before[i], c))
              : [paraDiff(p), ...after.slice(1).map(() => [])];
      return { ...part, heading: false, cells };
    })
    .filter(Boolean);
}

/** The document as a Word file: with its tracked changes, or clean with every change in. */
export function docBlob(doc, { clean = false, title = 'Document', figures = null, logoFile = null } = {}) {
  const front = doc.front && (hasCover(doc.front) || doc.front.ack) ? { ...doc.front, cover: hasCover(doc.front), logoFile } : null;
  return trackedDocx(docParts(doc, { clean }), { title, author: 'Easy Medical Research', figures, look: doc.look || null, front });
}

/** The paper's text as it reads now: the edited copy if there is one, else the upload. */
export function getManuscriptText(projectId) {
  const found = all().find((m) => m.id === projectId);
  if (found?.doc) return docText(found.doc);
  return getStore(textKey(projectId), '');
}

/** The edited copy, live. */
export function useDoc(projectId) {
  const [list] = useStore('manuscripts', []);
  return (list || []).find((m) => m.id === projectId)?.doc || null;
}

// ---------- AI results, kept so they are never written twice ----------

/** A saved AI result for this project, by name. */
export function savedAi(project, key) {
  return project?.manuscript?.aiCache?.[key]?.text || '';
}

/** Keep an AI result with the project (device and account), by name. */
export function keepAi(projectId, key, text) {
  const projects = getStore('projects', []);
  setStore('projects', projects.map((p) => {
    if (p.id !== projectId) return p;
    const ms = p.manuscript || {};
    return { ...p, updated: Date.now(), manuscript: { ...ms, aiCache: { ...(ms.aiCache || {}), [key]: { text, at: Date.now() } } } };
  }));
}
