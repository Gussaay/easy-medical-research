// What is typed into a review (risk of bias, GRADE, the numbers to pool), kept with that review.
// With no review open the values stay where they were before reviews had their own, so nothing
// entered earlier is moved or lost.
import { createContext, useContext } from 'react';
import { getStore, setStore, useStore } from './store.js';
import { WORK_PARTS, earlierWork } from './studies.js';

const all = () => { const v = getStore('reviewWork', []); return Array.isArray(v) ? v.filter((x) => x && x.id) : []; };
export const workOf = (list, id) => (Array.isArray(list) ? list : []).find((x) => x && x.id === id) || {};

export function setWork(id, change) {
  const list = all();
  const next = { ...workOf(list, id), ...change, id, updatedAt: Date.now() };
  setStore('reviewWork', list.some((x) => x.id === id) ? list.map((x) => (x.id === id ? next : x)) : [next, ...list]);
}
export const dropWork = (ids) => { const gone = new Set(ids); if (all().some((x) => gone.has(x.id))) setStore('reviewWork', all().filter((x) => !gone.has(x.id))); };

/** The review whose numbers are on the screen ('' = none). */
export const ReviewScope = createContext('');

/** One part of the review on the screen: [value, set]. */
export function useReviewPart(part, whenShared, whenOwn = whenShared) {
  const id = useContext(ReviewScope);
  const [shared, setShared] = useStore(part, whenShared);
  const [list] = useStore('reviewWork', []);
  if (!id) return [shared, setShared];
  const own = workOf(list, id)[part];
  return [own === undefined ? whenOwn : own, (v) => setWork(id, { [part]: v })];
}

/** The numbers entered before reviews had their own, when they are worth offering to this one. */
export function offerEarlierWork(id) {
  if (!id) return null;
  const { copiedTo = '', declined = [] } = getStore('reviewEarlier', {}) || {};
  if (copiedTo || (declined || []).includes(id)) return null;
  if (WORK_PARTS.some((k) => workOf(all(), id)[k] !== undefined)) return null;
  const work = earlierWork((k) => getStore(k, null));
  return Object.keys(work).length ? work : null;
}
export function copyEarlierWork(id) {
  setWork(id, offerEarlierWork(id) || {});
  setStore('reviewEarlier', { ...(getStore('reviewEarlier', {}) || {}), copiedTo: id });
}
export function declineEarlierWork(id) {
  const now = getStore('reviewEarlier', {}) || {};
  setStore('reviewEarlier', { ...now, declined: [...new Set([...(now.declined || []), id])] });
}
