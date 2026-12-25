// Whose AI may read an unpublished paper.
//
// A review that runs on the person's own key never moves to the app's free AI by itself:
// their key is asked again first, and then they are asked (test on a real thesis,
// 24 Dec 2026: a busy key sent most of an unpublished thesis to the free AI unasked).
// Moving from one of their own keys to another of their own needs no question.

const OWN = ['gemini', 'groq'];

/** How many times the person's own key is asked for one part before anything else happens. */
export const OWN_KEY_TRIES = 3;

export const isOwnKey = (plan) => OWN.includes(plan?.provider);

/** Must the person be asked before the review moves from this AI to the next one? */
export function asksFirst(plan, next, freeOk = false) {
  return Boolean(next) && next.provider === 'shared' && plan?.provider !== 'shared' && !freeOk;
}

/**
 * With no key of their own the review would start on the free AI at once: the same yes is asked for
 * before the first part is sent. Once for a paper: a review it has already read a part of goes on.
 */
export function asksBeforeStart(plan, review = null) {
  return plan?.provider === 'shared' && !review?.freeOk && !(review?.units || []).some((u) => u?.run?.pinned === 'shared');
}

/** Is the person's own key worth asking once more now? A limit that ends hours from now is not. */
export function askOwnKeyAgain(plan, tries, { code = '', retryAt = 0 } = {}, now = Date.now(), patience = 180000) {
  if (!isOwnKey(plan) || tries >= OWN_KEY_TRIES || code === 'exhausted' || code === 'no-allowance') return false;
  return !(Number(retryAt) && Number(retryAt) - now > patience);
}
