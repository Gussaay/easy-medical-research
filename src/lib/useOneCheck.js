// The one check of a project's document, kept up to date while the document changes, and its
// count kept for Home and the project page, so every screen says the same number.
import { useEffect, useMemo, useState } from 'react';
import { runJob } from './checkclient.js';
import { getManuscriptText, useDoc, useEntry } from './manudoc.js';
import { docText } from './tracked.js';
import { getStore, setStore, useStore } from './store.js';
import { dataCorrectionsLater, dataCorrectionsNow, dataTests, projectDataset, readyDataset } from './projectdata.js';
import { splitSections } from './manuscript.js';
import { suggestPlan } from './quality.js';
import { hasKey } from './ai.js';
import { alike } from './closest.js';
import { loadIndex } from './scopus.js';
import { lastFew } from './lastfew.js';
import { handledKey, rowsIn } from './handled.js';
import { abstractLimit } from './abstractLimit.js';
import { withChecked } from './checkcount.js';

export const leftKey = (id) => `checkLeft:${id}`;
export const layersKey = (id) => `writingLayers:${id}`;
const kept = new Map();
const planOf = lastFew((dataset) => suggestPlan(dataset.fields, dataset.records), 2);
const NONE = [];

/** What the project's data no longer support of its results; [] until that is worked out, away from the screen. */
export function useCorrections(project, text) {
  const [datasets] = useStore('datasets', []);
  const [outcomes] = useStore('analysisOutcome', {});
  const [value, setValue] = useState(() => (project && text ? dataCorrectionsNow(project, text, splitSections(text).results || '') : null) || NONE);
  useEffect(() => {
    let live = true;
    if (!project || !text) { setValue(NONE); return undefined; }
    dataCorrectionsLater(project, text, splitSections(text).results || '').then((v) => { if (live) setValue(v.length ? v : NONE); }).catch(() => {});
    return () => { live = false; };
  }, [project, text, datasets, outcomes]);
  return value;
}

/** Scopus's list, and whether it was asked for: the count waits for it once rather than changing a moment later. */
function useScopusReady() {
  const [state, setState] = useState({ ready: false, index: null });
  useEffect(() => {
    let live = true;
    const done = (index) => { if (live) setState({ ready: true, index }); };
    const t = setTimeout(() => done(null), 2500);
    loadIndex().then((i) => { clearTimeout(t); done(i || null); }).catch(() => { clearTimeout(t); done(null); });
    return () => { live = false; clearTimeout(t); };
  }, []);
  return state;
}

/** Works the check out away from the screen (checkclient.js), a moment after the last change. ask(): the input, null for nothing, undefined to wait. */
function useLater(ask, deps, first, then = () => {}) {
  const [value, setValue] = useState(first);
  useEffect(() => {
    let live = true;
    const t = setTimeout(async () => {
      const input = await ask();
      if (!live) return;
      if (input === undefined) return;
      if (input === null) { setValue(null); return; }
      runJob('check', input).then((c) => { if (live) { then(c); setValue(c); } }).catch(() => {});
    }, 60);
    return () => { live = false; clearTimeout(t); };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return value;
}

const asked = new Map();
/** Suggestions put into a document in one go, the document read again between the rounds: { doc, done, failed }. */
export const addInOne = (projectId, doc, list, how = {}) => runJob('add', { input: asked.get(projectId) || {}, doc, list, ...how, whole: Boolean(how.whole && asked.has(projectId)) });

/** The document read again now, for one who asks for it: what the check gives, or null when there is nothing to read. */
export const checkNow = async (projectId) => (asked.has(projectId) ? runJob('check', asked.get(projectId)) : null);

export function useOneCheck(project) {
  const id = project?.id || '';
  const ms = project?.manuscript;
  const on = Boolean(ms?.analysis);
  const doc = useDoc(on ? id : '');
  const entry = useEntry(on ? id : '');
  const [library] = useStore('library', []);
  const [datasets] = useStore('datasets', []);
  const [trust] = useStore('trust', {});
  const [jobs] = useStore('verifyJobs', {});
  const [outcomes] = useStore('analysisOutcome', {});
  const [left] = useStore(leftKey(id), {});
  const [layers] = useStore(layersKey(id), null);
  const [dealt] = useStore(handledKey(id), null);
  useStore('targetJournalRules', null);
  useStore('journalAbstractLimits', {});
  useStore('journalProfiles', []);
  useStore('submissionCopies', {});
  const limit = abstractLimit(id);
  const scopus = useScopusReady();
  const text = useMemo(() => (on ? (doc ? docText(doc) : getManuscriptText(id)) : ''), [on, id, doc, ms?.at]);
  const dataset = useMemo(() => (on ? readyDataset(projectDataset(project, datasets)) : null), [on, project, datasets]);
  const plan = useMemo(() => (dataset ? planOf(dataset) : []), [dataset]);
  const papers = useMemo(() => (Array.isArray(library) ? library : []).filter((p) => p && p.projectId === id), [library, id]);
  const job = (jobs || {})[`project:${id}`];
  const review = entry?.review || null;
  const aiUses = (trust || {})[id]?.aiUses ?? null;

  const check = useLater(async () => {
    if (!on || !text.trim()) return null;
    if (!scopus.ready) return undefined;
    const corrections = await dataCorrectionsLater(project, text, splitSections(text).results || '').catch(() => []);
    const input = {
      text, doc, analysis: ms.analysis, checks: ms.checks, refsRunning: job?.state === 'running', papers, dataset, plan, review,
      scopus: scopus.index, reading: review?.status === 'running', hasKey: hasKey(),
      corrections, tests: dataTests(project),
      aiUses, layers, left: left || {}, name: ms.name || '', abstractMax: limit.limit, journal: limit.journal,
      handled: rowsIn(dealt, ms.at).filter((r) => r.words).map(({ id: of, words, kind, check: by }) => ({ id: of, words, kind, check: by })),
    };
    asked.set(id, input);
    return input;
  }, [on, text, doc, ms?.analysis, ms?.checks, job?.state, papers, dataset, plan, review, scopus, aiUses, layers, left, dealt, outcomes, limit.limit, limit.journal], kept.get(id) || null, (c) => {
    kept.set(id, c);
    const all = getStore('checkCounts', {}) || {};
    const next = { open: c.open, fix: c.fix, complete: c.complete, paperAt: ms.at || 0 };
    const was = all[id];
    if (!was || Object.keys(next).some((k) => was[k] !== next[k])) setStore('checkCounts', { ...all, [id]: { ...next, at: Date.now() } });
  });
  // While the references are being read, their line says the number the progress bar says.
  const reading = job?.state === 'running' && (!job.paperAt || job.paperAt === ms?.at) ? Math.min(job.done || 0, check?.refs || 0) : 0;
  const shown = useMemo(() => (check && reading > check.checked ? withChecked(check, reading) : check), [check, reading]);
  return on ? shown : null;
}

/** The same check on a pasted text, in no project. */
export function useTextCheck(text, more) {
  useStore('targetJournalRules', null);
  const limit = abstractLimit(more?.projectId);
  const scopus = useScopusReady();
  return useLater(() => {
    if (String(text || '').trim().split(/\s+/).length < 30) return null;
    if (!scopus.ready) return undefined;
    const input = { text, hasKey: hasKey(), scopus: scopus.index, abstractMax: limit.limit, journal: limit.journal, ...more };
    asked.set('paste', input);
    return input;
  }, [text, scopus, more, limit.limit, limit.journal], null);
}

/** Leave a finding as it is, or bring it back. */
export function leaveFinding(projectId, findingId, on = true, words = '') {
  const now = { ...(getStore(leftKey(projectId), {}) || {}) };
  // A sentence is kept with its words, so it is still the one that was left after its wording changes.
  if (on) now[findingId] = words && findingId.startsWith('claim:') ? { at: Date.now(), words: String(words).slice(0, 600) } : Date.now();
  else {
    delete now[findingId];
    if (words) for (const [id, v] of Object.entries(now)) if (v?.words && alike(v.words, words) >= 0.7) delete now[id];
  }
  setStore(leftKey(projectId), now);
}
