// Where the paper's editable copy lives: the 'manuscripts' list, one entry
// per project, kept on the device and in the person's account (synced like
// projects and library). The first upload's plain text stays under
// manuscriptText:<id> on the device as the starting point.
import { getStore, setStore, useStore } from './store.js';
import { docText, newDoc } from './tracked.js';

export const textKey = (id) => `manuscriptText:${id}`;

const all = () => getStore('manuscripts', []) || [];

/** The editable copy, made from the uploaded text the first time. null if there is no text. */
export function getDoc(projectId, name = '') {
  const found = all().find((m) => m.id === projectId);
  if (found?.doc) return found.doc;
  const text = getStore(textKey(projectId), '');
  if (!text) return null;
  return newDoc(text, { lines: /\.docx$/i.test(name) || /\.txt$|\.md$/i.test(name) });
}

export function saveDoc(projectId, doc) {
  const rest = all().filter((m) => m.id !== projectId);
  setStore('manuscripts', [{ id: projectId, doc, updatedAt: Date.now() }, ...rest]);
}

export function dropDoc(projectId) {
  setStore('manuscripts', all().filter((m) => m.id !== projectId));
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
