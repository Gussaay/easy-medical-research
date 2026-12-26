// The originality check, run once as part of analysing the research and
// kept: the full report on the device (originality:<id>), and its headline
// with the paper in the project, so it travels with the account. It is not
// tied to a screen: the Originality card shows what this saves, and the
// analysis starts it in the background once the references are checked.
import { useSyncExternalStore } from 'react';
import { withinTime } from './timelimit.js';
import { europePmcFullText, referenceTexts, searchRecent } from './sources.js';
import { guessTitle, splitSections } from './manuscript.js';
import { bodyForChecklist, topicQuery } from './fixes.js';
import { similarityReport } from './similarityReport.js';
import { originalityVerdict } from './originalityverdict.js';
import { closeCopies } from './closecopy.js';
import { getStore, setStore } from './store.js';
import { textFingerprint } from './paperHealth.js';
import { getManuscriptText } from './manudoc.js';
import { updateProject } from './projects.js';

const SKIP = new Set(['front', 'keywords', 'acknowledgements', 'references', 'appendix']);

/** The paper without its front matter, contents, abbreviations, acknowledgements and (unless asked) references. */
export function originalityBody(text, { keepReferences = false } = {}) {
  const sections = splitSections(bodyForChecklist(text));
  return Object.entries(sections).filter(([id]) => !SKIP.has(id) || (keepReferences && id === 'references')).map(([, v]) => v).join('\n');
}

export const originalityKey = (id) => `originality:${id}`;
export const DEFAULT_FILTERS = { references: false, quotes: true, methods: true };
// The sources read in this visit, so a change of filter needs no second search.
const SOURCES = new Map();
export const heldSources = (id) => SOURCES.get(id) || null;

// ---------- what is happening now (only while the app is open) ----------
const live = new Map();
const subs = new Set();
const setLive = (id, step) => { if (step) live.set(id, step); else live.delete(id); subs.forEach((fn) => fn()); };
const subscribe = (fn) => { subs.add(fn); return () => subs.delete(fn); };
/** { en, ar } while the check of this project runs, else null. */
export function useOriginalityStep(projectId) {
  const snap = () => live.get(projectId) || null;
  return useSyncExternalStore(subscribe, snap, snap);
}
export const originalityRunning = (projectId) => live.has(projectId);

// ---------- a check that stopped (only while the app is open) ----------
// So the screen never says "Now checking originality" when nothing runs, and offers Try again (review 1.0.55).
const failed = new Map();
const setFailed = (id, why) => { if (why) failed.set(id, why); else failed.delete(id); subs.forEach((fn) => fn()); };
/** Mark the check of this project as stopped: why is { en, ar }. */
export const markOriginalityStopped = (id, why) => setFailed(id, why);
/** { en, ar } when the last check of this project stopped, else null. */
export function useOriginalityFailure(projectId) {
  const snap = () => failed.get(projectId) || null;
  return useSyncExternalStore(subscribe, snap, snap);
}

const projectOf = (id) => (getStore('projects', []) || []).find((p) => p.id === id) || null;

/** The saved report, when it belongs to the paper as uploaded now. */
export function savedOriginality(project) {
  const saved = getStore(originalityKey(project?.id), null);
  return saved && saved.at === project?.manuscript?.at ? saved : null;
}

/** Compare the text with sources already read, and save the report. */
const nameKey = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 50);
/** The sources with the number each reference has now: citing a paper puts the numbers in order again. */
export function numberedNow(sources, refs = []) {
  const list = refs.map((r) => [r.number, nameKey2(r.raw)]);
  return sources.map((s) => {
    const k = nameKey(s.title);
    if (s.from !== 'ref' || k.length < 12) return s;
    const hit = list.find(([n, raw]) => n === s.number && raw.includes(k)) || list.find(([, raw]) => raw.includes(k));
    return hit && hit[0] !== s.number ? { ...s, number: hit[0] } : s;
  });
}
const nameKey2 = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

export function compareOriginality(projectId, text, given, coverage, filters = DEFAULT_FILTERS) {
  const project = projectOf(projectId);
  const sources = numberedNow(given, project?.manuscript?.analysis?.references);
  const draft = originalityBody(text, { keepReferences: filters.references });
  const report = similarityReport(draft, sources, { minMatchWords: 8, excludeQuotes: filters.quotes, excludeMethods: filters.methods });
  // The first check of this paper stays as "Before", so a revised version can be set beside it.
  const prev = getStore(originalityKey(projectId), null);
  const textKey = textFingerprint(text);
  const before = prev?.before || (prev && prev.textKey && prev.textKey !== textKey
    ? { index: prev.index, when: prev.when, read: (prev.coverage?.full || 0) + (prev.coverage?.abstracts || 0), refs: prev.coverage?.refs || 0 }
    : null);
  const out = {
    at: project?.manuscript?.at,
    textKey,
    when: Date.now(),
    before,
    byFrom: report.byFrom || {},
    filters,
    exemptWords: report.exemptWords,
    index: report.index,
    // No band when under half the references were read (originalityverdict.js).
    band: originalityVerdict({ index: report.index, coverage }).band,
    bandColor: originalityVerdict({ index: report.index, coverage }).color,
    judged: originalityVerdict({ index: report.index, coverage }).judged,
    totalWords: report.totalWords,
    coverage,
    // Each cited sentence beside the reference it cites (closecopy.js).
    copies: closeCopies(originalityBody(text), sources.filter((s) => s.from === 'ref')),
    matches: report.perSource.slice(0, 12).map((s) => ({
      title: s.title, url: s.url, kind: s.kind, number: s.number || null, from: s.from, percent: s.percent,
      paper: s.paper ? { title: s.paper.title, authors: (s.paper.authors || []).slice(0, 6), year: s.paper.year, journal: s.paper.journal, volume: s.paper.volume, issue: s.paper.issue, pages: s.paper.pages, doi: s.paper.doi, url: s.paper.url } : null,
      passages: s.passages.slice(0, 5),
    })),
  };
  setStore(originalityKey(projectId), out);
  // The headline goes with the paper, so the account keeps it too.
  const now = projectOf(projectId);
  if (now?.manuscript) {
    updateProject(projectId, { manuscript: { ...now.manuscript, originality: { index: out.index, band: out.band, judged: out.judged, read: (coverage?.full || 0) + (coverage?.abstracts || 0), refs: coverage?.refs || 0, when: out.when, at: out.at, matches: out.matches.length } } });
  }
  return out;
}

/**
 * Reads the papers in the reference list, then similar papers on the topic,
 * and compares the text with them. Returns the saved report.
 */
const SIMILAR_MS = 60000;

export async function checkOriginality(projectId, { text = null, filters = null } = {}) {
  if (live.has(projectId)) return null;
  const project = projectOf(projectId);
  const analysis = project?.manuscript?.analysis;
  if (!analysis) return null;
  setFailed(projectId, null);
  const body = text ?? getManuscriptText(projectId);
  const f = filters || getStore(originalityKey(projectId), null)?.filters || DEFAULT_FILTERS;
  setLive(projectId, { en: 'Finding the papers in your reference list…', ar: 'أبحث عن أوراق قائمة مراجعك…' });
  try {
    const refs = (analysis.references || []).map((r) => ({ ...r, title: guessTitle(r.raw) }));
    const own = await referenceTexts(refs, { onProgress: (s) => setLive(projectId, { en: `Your ${refs.length} references: ${s}. The whole check ends within about 5 minutes and gives its result on what it could read.`, ar: `مراجعك الـ${refs.length}: ${s}. ينتهي الفحص كله خلال نحو 5 دقائق ويعطي نتيجته على ما أمكن قراءته.` }) });
    setLive(projectId, { en: 'Looking for similar papers on your topic…', ar: 'أبحث عن أوراق مشابهة في موضوعك…' });
    let similar = [];
    try {
      // When the reference list already used the whole time, similar papers are left out; otherwise
      // their search gets one minute at most, so the check always ends with a result (review 1.0.55, 19:00 round).
      const q = own.ranOut ? '' : topicQuery(analysis.facts?.title || '', 0, analysis.facts?.places || []);
      const found = q ? await withinTime(searchRecent(q, 0, 10), SIMILAR_MS, []) : [];
      const known = new Set(own.sources.map((s) => String(s.doi || '').toLowerCase()).filter(Boolean));
      similar = found.filter((p) => !known.has(String(p.doi || '').toLowerCase()) && (p.abstract || '').split(/\s+/).length > 30)
        .map((p) => ({ title: p.title, text: p.abstract, kind: 'abstract', url: p.url, paper: p }));
      for (let i = 0; i < Math.min(3, similar.length); i += 1) {
        setLive(projectId, { en: `Similar papers: open full text ${i + 1} of 3`, ar: `أوراق مشابهة: النص الكامل ${i + 1} من 3` });
        try {
          const full = await europePmcFullText(similar[i].paper, 15000);
          if (full) similar[i] = { ...similar[i], text: `${similar[i].text}\n${full}`, kind: 'full' };
        } catch { /* abstract only */ }
      }
    } catch { /* the reference list still counts */ }
    setLive(projectId, { en: 'Comparing…', ar: 'أقارن…' });
    const sources = [
      ...own.sources.map((s) => ({ title: s.title, text: s.text, kind: s.kind, url: s.url, number: s.number, from: 'ref' })),
      ...similar.map((s) => ({ title: s.title, text: s.text, kind: s.kind, url: s.url, paper: s.paper, from: 'similar' })),
    ];
    const coverage = {
      refs: own.total,
      looked: own.looked,
      full: own.sources.filter((s) => s.kind === 'full').length,
      abstracts: own.sources.filter((s) => s.kind === 'abstract').length,
      missing: own.missing.length,
      // Each reference: full, abstract, book, website, no-abstract, not-found or not-read, with the reason.
      status: own.status || [],
      similar: similar.length,
      similarFull: similar.filter((s) => s.kind === 'full').length,
    };
    if (own.ranOut) coverage.ranOut = true;
    SOURCES.set(projectId, { sources, coverage });
    return compareOriginality(projectId, body, sources, coverage, f);
  } catch (e) {
    setFailed(projectId, { en: `The originality check stopped: ${e?.message || 'a source did not answer'}.`, ar: `توقف فحص الأصالة: ${e?.message || 'لم يُجب أحد المصادر'}.` });
    throw e;
  } finally {
    setLive(projectId, null);
  }
}
