// The thesis is kept with its project. Until 23 Dec 2026 the app held one thesis for the
// whole account, so the text of one study showed under another. Every part now has its own
// key per project (<name>:<project id>), and the parts written before that stay where they
// were: they are offered to a project once, copied, never moved or deleted.
import { createContext, useContext } from 'react';
import { getStore, setStore, useStore } from './store.js';

// The parts that follow the account, then the ones kept on the device.
export const THESIS_SYNCED = ['thesisMeta', 'thesisAbstract', 'thesisChapters', 'thesisReferences'];
export const THESIS_LOCAL = ['thesisFormat', 'thesisApprovals', 'thesisCiteSupport', 'thesisChapterSources', 'thesisThemes'];
export const THESIS_PARTS = [...THESIS_SYNCED, ...THESIS_LOCAL];

/** Where a part is kept: with its project, or, with no project, where it always was. */
export const thesisKey = (part, projectId) => (projectId ? `${part}:${projectId}` : part);

const chaptersOf = (projectId) => {
  const list = getStore(thesisKey('thesisChapters', projectId), []);
  return Array.isArray(list) ? list.filter((c) => c && typeof c === 'object') : [];
};

/** Words written in the chapters and abstract of one thesis ('' = the one in no project). */
export function thesisWords(projectId = '') {
  const abstract = getStore(thesisKey('thesisAbstract', projectId), '');
  const text = [typeof abstract === 'string' ? abstract : '', ...chaptersOf(projectId).map((c) => c.body || '')].join(' ');
  return text.split(/\s+/).filter(Boolean).length;
}

/** The thesis written before each project had its own, and what became of it. null when there is none. */
export function earlierThesis() {
  const words = thesisWords('');
  if (!words) return null;
  const meta = getStore('thesisMeta', {});
  const { copiedTo = '', declined = [] } = getStore('thesisEarlier', {}) || {};
  return { words, title: (meta && meta.title) || '', copiedTo, declined: Array.isArray(declined) ? declined : [] };
}

/** Whether to offer that earlier thesis to a project: only while its chapters are empty and nobody took it or said no. */
export function offerEarlier(projectId) {
  if (!projectId || chaptersOf(projectId).some((c) => String(c.body || '').trim())) return null;
  // An abstract alone was often filled in from a paper, so only written chapters are worth asking about.
  if (!chaptersOf('').some((c) => String(c.body || '').trim())) return null;
  const earlier = earlierThesis();
  return earlier && !earlier.copiedTo && !earlier.declined.includes(projectId) ? earlier : null;
}

/** Copy the earlier thesis into a project. The earlier copy stays as it is. */
export function copyEarlierInto(projectId) {
  if (!projectId) return;
  for (const part of THESIS_PARTS) {
    const value = getStore(part, null);
    if (value != null && value !== '') setStore(thesisKey(part, projectId), value);
  }
  setStore('thesisEarlier', { ...(getStore('thesisEarlier', {}) || {}), copiedTo: projectId });
}

/** The earlier thesis does not belong to this project: do not ask again here. */
export function declineEarlier(projectId) {
  const now = getStore('thesisEarlier', {}) || {};
  setStore('thesisEarlier', { ...now, declined: [...new Set([...(now.declined || []), projectId])] });
}

/** The project whose thesis is on the screen, for the panels inside the page. */
export const ThesisScope = createContext('');

/** One part of the thesis on the screen. */
export function useThesisPart(part, fallback) {
  const id = useContext(ThesisScope);
  const [value, save] = useStore(thesisKey(part, id), fallback);
  return [value, next => { if (!id || getStore('projects', []).some(p => p?.id === id)) save(next); }];
}
