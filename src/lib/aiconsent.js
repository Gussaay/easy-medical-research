// Whose AI may read an unpublished paper.
//
// A review that runs on the person's own key never moves to the app's free AI by itself:
// their key is asked again first, and then they are asked (test on a real thesis,
// 24 Dec 2026: a busy key sent most of an unpublished thesis to the free AI unasked).
// Moving from one of their own keys to another of their own needs no question.

import { patientData } from '../../agent-functions/core/privacy.js';
import { getStore, setStore } from './store.js';

const OWN = ['gemini', 'groq'];

/** How many times the person's own key is asked for one part before anything else happens. */
export const OWN_KEY_TRIES = 3;

/** With no other AI to go to, a busy key is waited for longer before the review stops. */
export const ONLY_KEY_TRIES = 6;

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
export function askOwnKeyAgain(plan, tries, { code = '', retryAt = 0, only = false } = {}, now = Date.now(), patience = 180000) {
  if (!isOwnKey(plan) || tries >= (only ? ONLY_KEY_TRIES : OWN_KEY_TRIES) || code === 'exhausted' || code === 'no-allowance') return false;
  return !(Number(retryAt) && Number(retryAt) - now > patience);
}

// ---------- the same question everywhere else ----------
// Every other tool that sends a paper or a proposal to an AI (language polish, one step, a figure's
// caption) asks here before the app's free AI is used: once for a project, and a no stands for a while
// so that work in the background does not ask again and again (report on 1.0.228, C3).
const REST = 15 * 60000;
let listener = null; // the card on the screen (AiNotice.jsx)
let pending = null; // { promise, settle, ask }
const refused = new Map();
const temporary = new Set();
let nextScope = 0;
const scopeOwners = new Map();
const accountKey = () => getStore('account', null)?.uid || 'local';
export function requestScope() {
  const scope = '@request:' + Date.now() + ':' + (++nextScope);
  scopeOwners.set(scope, accountKey());
  return scope;
}
const consentKey = (id) => accountKey() + ':' + id;
const isTemporary = (id) => String(id).startsWith('@request:');
export const CONSENT_ERROR = 'AI was not used because you have not approved sending this work. Nothing was sent to it.';
export function assertNoPatientIdentifiers(text) {
  // Deliberately narrow: a warning/guard is not reliable anonymisation.
  if (patientData(text)) {
    throw new Error('Possible identifiable patient information detected. Remove the identifiers before sending any text to AI.');
  }
}
export async function requireAiConsent(scope = requestScope(), info = {}) {
  // Personal-key consent never authorises transfer to the app's provider pool.
  const account = accountKey();
  if (isTemporary(scope) && scopeOwners.get(scope) !== account) throw new Error(CONSENT_ERROR);
  if (info.channel && info.channel !== 'app') scope += ':' + info.channel;
  if (info.signal?.aborted) throw new Error(CONSENT_ERROR);
  if (!freeAllowed(scope) && await askForFreeAi({ ...info, projectId: scope }) !== 'yes') throw new Error(CONSENT_ERROR);
  if (info.signal?.aborted || account !== accountKey() || !freeAllowed(scope)) throw new Error(CONSENT_ERROR);
}
 // project -> until when a no stands

/** Has its author said that the free AI may read this project? */
export const freeAllowed = (projectId) => Boolean(projectId && (isTemporary(projectId) ? temporary.has(consentKey(projectId)) : (getStore('externalAiConsent', {}) || {})[consentKey(projectId)]));
export function allowFree(projectId) {
  if (!projectId) return;
  const key = consentKey(projectId);
  if (isTemporary(projectId)) temporary.add(key);
  else setStore('externalAiConsent', { ...(getStore('externalAiConsent', {}) || {}), [key]: Date.now() });
  refused.delete(key);
}

/** Must the free AI wait for a yes? own: a key of the person's was asked before it. paper: the project holds an unpublished paper. */
export const asksForTool = ({ own = false, paper = false, allowed = false } = {}) => !allowed && (own || paper);

/** The screen that shows the question. Returns a function that takes it away. */
export function onFreeAiAsk(fn) {
  listener = fn;
  if (pending) fn(pending.ask);
  return () => {
    if (listener === fn) {
      listener = null;
      const p = pending;
      pending = null;
      p?.settle('no');
    }
  };
}
/** 'yes' lets the free AI read it, 'again' asks the person's own key once more, 'no' stops here. */
export function answerFreeAiAsk(answer) {
  const p = pending;
  pending = null;
  listener?.(null);
  if (!p) return;
  if (p.account !== accountKey()) { p.settle('no'); return; }
  if (answer === 'yes') allowFree(p.ask.projectId);
  if (answer === 'no') refused.set(consentKey(p.ask.projectId), Date.now() + REST);
  p.settle(answer);
}
/** Asks, and waits for the answer. With no screen to ask on, the answer is no. Several tools share one question. */
export function askForFreeAi({ projectId = requestScope(), from = '', why = '', channel = 'app', signal } = {}) {
  if (signal?.aborted || !listener || (refused.get(consentKey(projectId)) || 0) > Date.now()) return Promise.resolve('no');
  if (pending && pending.ask.projectId === projectId && pending.account === accountKey()) return pending.promise;
  if (pending) return pending.promise.then(() => (freeAllowed(projectId) ? 'yes' : askForFreeAi({ projectId, from, why, channel, signal })));
  let settle;
  const promise = new Promise((ok) => { settle = ok; });
  const cancel = () => {
    if (pending?.promise === promise) {
      pending = null;
      listener?.(null);
      settle('no');
    }
  };
  signal?.addEventListener('abort', cancel, { once: true });
  promise.finally(() => signal?.removeEventListener('abort', cancel));
  pending = { promise, settle, account: accountKey(), ask: { projectId, from, why, channel, at: Date.now() } };
  listener(pending.ask);
  return promise;
}
