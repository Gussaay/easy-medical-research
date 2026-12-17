// Submission copies: the journal-specific version of a paper, kept as its own
// document next to the research.
//
// The research document is the one the author works in and the app never
// reformats it. A copy is made for one journal (see submissionCopy in
// journalProfiles.js), stored here with the journal it was made for, the date
// and the list of what it changed, so the author can send it, compare it, or
// make another one for a different journal without touching the research.
import { getStore, setStore, useStore, uid } from './store.js';

export const COPIES_KEY = 'submissionCopies';

/** Every copy made for one project, newest first. */
export function copiesFor(projectId, list = null) {
  const all = list || getStore(COPIES_KEY, []) || [];
  return all.filter((c) => c && c.projectId === projectId).sort((a, b) => (b.at || 0) - (a.at || 0));
}

/** The copy already made for this project and journal, if there is one. */
export function copyFor(projectId, journalId) {
  return copiesFor(projectId).find((c) => c.journalId === journalId) || null;
}

/**
 * Keep a prepared copy. One copy per journal per project: preparing again
 * replaces it, so the list does not fill with versions of the same thing.
 */
export function saveCopy(projectId, result) {
  if (!projectId || !result?.copy) return null;
  const entry = {
    id: uid(),
    projectId,
    journalId: result.journal?.id || '',
    journalName: result.journal?.name || '',
    journalCheckedOn: result.journal?.checkedOn || '',
    guidelinesUrl: result.journal?.guidelinesUrl || '',
    at: Date.now(),
    articleType: result.articleType?.id || 'research',
    words: String(result.copy).split(/\s+/).filter(Boolean).length,
    changes: (result.changes || []).map((c) => ({ what: c.what, note: c.note })),
    copy: result.copy,
  };
  const all = (getStore(COPIES_KEY, []) || []).filter((c) => !(c && c.projectId === projectId && c.journalId === entry.journalId));
  setStore(COPIES_KEY, [entry, ...all].slice(0, 60));
  return entry;
}

export function dropCopy(id) {
  setStore(COPIES_KEY, (getStore(COPIES_KEY, []) || []).filter((c) => c?.id !== id));
}

/** The copies for one project, kept current as they change. */
export function useCopies(projectId) {
  const [list] = useStore(COPIES_KEY, []);
  return copiesFor(projectId, Array.isArray(list) ? list : []);
}

/** One line for the screen: which journal, when, and how many changes the copy carries. */
export function copyLine(entry) {
  if (!entry) return '';
  const when = new Date(entry.at || Date.now()).toISOString().slice(0, 10);
  const n = entry.changes?.length || 0;
  return `${entry.journalName} · ${when} · ${n} change${n === 1 ? '' : 's'} from your research document`;
}
