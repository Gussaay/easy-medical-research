// One reference check per paper. The background check (verifyrunner) writes
// each result into the paper's own list of checks too, so the References card,
// the writing check and the step that can't be skipped all read the same
// results, and nothing is checked twice.
import { getStore } from './store.js';
import { updateProject } from './projects.js';

/** What is kept of a check with the paper: enough to show it and to fix it. */
export function keepRecord(r) {
  return {
    state: r.state,
    record: r.record ? {
      title: r.record.title, authors: (r.record.authors || []).slice(0, 7), journal: r.record.journal, year: r.record.year,
      volume: r.record.volume, issue: r.record.issue, pages: r.record.pages, doi: r.record.doi, titleMatched: Boolean(r.record.titleMatched), index: r.record.index || '',
    } : null,
    fields: (r.fields || []).filter((f) => f.result !== 'match'),
    index: r.index || '', searched: r.searched || [], unanswered: r.unanswered || [], v: r.v || 1,
    ...(r.source ? { source: r.source } : {}), ...(r.link ? { link: r.link } : {}), ...(r.archivedYear ? { archivedYear: r.archivedYear } : {}),
    ...(r.note ? { note: r.note } : {}), ...(r.confirmedBy ? { confirmedBy: r.confirmedBy } : {}),
  };
}

const squash = (s) => String(s || '').toLowerCase().replace(/^\s*\[?\d+[\].)]?\s*/, '').replace(/[^a-z0-9؀-ۿ]/g, '').slice(0, 90);

/** The paper's reference that a checked entry stands for: same text first, then same number. */
export function matchRef(refs, entry) {
  const key = squash(entry?.raw);
  if (key.length >= 20) {
    const i = refs.findIndex((r) => squash(r.raw) === key);
    if (i >= 0) return i;
    const j = refs.findIndex((r) => { const k = squash(r.raw); return k.length >= 20 && (k.startsWith(key.slice(0, 40)) || key.startsWith(k.slice(0, 40))); });
    if (j >= 0) return j;
  }
  if (entry?.number != null) return refs.findIndex((r) => String(r.number) === String(entry.number));
  return -1;
}

/** Puts checked entries into the paper's checks, where they are missing or could not be checked before. */
export function feedPaper(projectId, pairs) {
  const p = (getStore('projects', []) || []).find((x) => x.id === projectId);
  const ms = p?.manuscript;
  const refs = ms?.analysis?.references || [];
  if (!refs.length || !pairs?.length) return 0;
  const checks = refs.map((_, i) => ms.checks?.[i] || {});
  let n = 0;
  for (const [entry, result] of pairs) {
    if (!result || result.state === 'could-not-check') continue;
    const i = matchRef(refs, entry);
    if (i < 0) continue;
    const had = checks[i];
    if (had.state && had.state !== 'could-not-check') continue;
    checks[i] = keepRecord(result);
    n += 1;
  }
  if (n) updateProject(projectId, { manuscript: { ...ms, checks } });
  return n;
}

/** How far the paper's own references are checked: { done, total }. */
export function paperChecked(project) {
  const refs = project?.manuscript?.analysis?.references || [];
  const checks = project?.manuscript?.checks || [];
  return { total: refs.length, done: refs.filter((_, i) => checks[i]?.state).length };
}
