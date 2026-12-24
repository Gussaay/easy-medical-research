// The one check of a project's document, kept up to date while the document changes, and its
// count kept for Home and the project page, so every screen says the same number.
import { useEffect, useMemo, useState } from 'react';
import { oneCheck } from './onecheck.js';
import { getManuscriptText, useDoc, useEntry } from './manudoc.js';
import { docText } from './tracked.js';
import { getStore, setStore, useStore } from './store.js';
import { dataCorrections, projectDataset } from './projectdata.js';
import { splitSections } from './manuscript.js';
import { normalizeDataset } from './datacollection.js';
import { suggestPlan } from './quality.js';
import { originalityKey, originalityRunning, savedOriginality, useOriginalityStep } from './originalityrunner.js';
import { hasKey } from './ai.js';
import { loadIndex } from './scopus.js';
import { scopusHit } from '../components/ScopusWarning.jsx';

export const leftKey = (id) => `checkLeft:${id}`;
export const layersKey = (id) => `writingLayers:${id}`;
const kept = new Map();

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

/** Works the check out just after the screen is drawn, so typing and opening a page never wait for it. */
function useLater(make, deps, first) {
  const [value, setValue] = useState(first);
  useEffect(() => {
    const t = setTimeout(() => { const next = make(); if (next !== undefined) setValue(next); }, 40);
    return () => clearTimeout(t);
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return value;
}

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
  const [origStore] = useStore(originalityKey(id), null);
  const origStep = useOriginalityStep(id);
  const scopus = useScopusReady();
  const text = useMemo(() => (on ? (doc ? docText(doc) : getManuscriptText(id)) : ''), [on, id, doc, ms?.at]);
  const dataset = useMemo(() => (on ? normalizeDataset(projectDataset(project, datasets)) : null), [on, project, datasets]);
  const plan = useMemo(() => (dataset ? suggestPlan(dataset.fields, dataset.records) : []), [dataset]);
  const papers = useMemo(() => (Array.isArray(library) ? library : []).filter((p) => p && p.projectId === id), [library, id]);
  const job = (jobs || {})[`project:${id}`];
  const review = entry?.review || null;
  const aiUses = (trust || {})[id]?.aiUses ?? null;

  const check = useLater(() => {
    if (!on || !text.trim()) return null;
    if (!scopus.ready) return undefined;
    const c = oneCheck({
      text, doc, analysis: ms.analysis, checks: ms.checks, refsRunning: job?.state === 'running', papers, dataset, plan, review,
      scopusHit: scopus.index ? (r) => scopusHit(scopus.index, r) : null,
      reading: review?.status === 'running', hasKey: hasKey(), originality: savedOriginality(project), originalityRunning: originalityRunning(id),
      corrections: dataCorrections(project, text, splitSections(text).results || ''),
      aiUses, layers, left: left || {}, name: ms.name || '',
    });
    kept.set(id, c);
    const all = getStore('checkCounts', {}) || {};
    const next = { open: c.open, fix: c.fix, complete: c.complete, paperAt: ms.at || 0 };
    const was = all[id];
    if (!was || Object.keys(next).some((k) => was[k] !== next[k])) setStore('checkCounts', { ...all, [id]: { ...next, at: Date.now() } });
    return c;
  }, [on, text, doc, ms?.analysis, ms?.checks, job?.state, papers, dataset, plan, review, scopus, origStore, origStep, aiUses, layers, left, outcomes], kept.get(id) || null);
  return on ? check : null;
}

/** The same check on a pasted text, in no project. */
export function useTextCheck(text, more) {
  const scopus = useScopusReady();
  return useLater(() => {
    if (String(text || '').trim().split(/\s+/).length < 30) return null;
    if (!scopus.ready) return undefined;
    return oneCheck({ text, hasKey: hasKey(), scopusHit: scopus.index ? (r) => scopusHit(scopus.index, r) : null, ...more });
  }, [text, scopus, more], null);
}

/** Leave a finding as it is, or bring it back. */
export function leaveFinding(projectId, findingId, on = true) {
  const now = { ...(getStore(leftKey(projectId), {}) || {}) };
  if (on) now[findingId] = Date.now(); else delete now[findingId];
  setStore(leftKey(projectId), now);
}
