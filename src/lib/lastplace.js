// The page of a project that was open last, so "Carry on" opens it again (phone test, 26 Dec 2026: "press
// carry on returned me to another section than the one I was working in when I closed it").
import { getStore, setStore } from './store.js';

const KEY = 'lastPlace';
const DAYS = 60;
export const PAGE_NAMES = {
  references: ['References', 'المراجع'], sources: ['Sentences without a source', 'جمل بلا مصدر'], writing: ['Writing', 'الكتابة'],
  results: ['Results against data', 'النتائج مقابل البيانات'], methods: ['Methods and reporting', 'المنهجية والإبلاغ'], finish: ['Before you publish', 'قبل النشر'],
};

/** Remembers where the person is. The list of stages is not a place of work, so it never replaces one. */
export function savePlace(projectId, stage, page = '') {
  if (!projectId || !stage) return;
  const all = getStore(KEY, {}) || {};
  const was = all[projectId];
  if (was && was.stage === stage && (was.page || '') === (page || '') && Date.now() - was.at < 60_000) return;
  setStore(KEY, { ...all, [projectId]: { stage, page: page || '', at: Date.now() } });
}

/** { stage, page } of one project, or null when there is none or it is old. */
export function lastPlace(places, projectId, now = Date.now()) {
  const p = (places || {})[projectId];
  return p?.stage && now - (p.at || 0) < DAYS * 86400000 ? p : null;
}

export const placeTo = (projectId, place) => `/project/${projectId}?stage=${place.stage}${place.page ? `&page=${place.page}` : ''}`;
