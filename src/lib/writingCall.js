import { getStore } from './store.js';
import { permissionsFor } from './permissions.js';
import { requestScope, requireAiConsent, assertNoPatientIdentifiers } from './aiconsent.js';

/** All writing tasks can carry private text, even paper-summary prompts. */
export async function callWritingTask(task, prompt, consentScope = requestScope()) {
  assertNoPatientIdentifiers(prompt);
  if (!permissionsFor(getStore('account', null), getStore('permTable', null)).useAi) throw new Error('Your account cannot use AI tools.');
  await requireAiConsent(consentScope);
  const { callFunction } = await import('./cloud.js');
  return callFunction('aiWrite', { task, prompt, dataConsent: true }, 540000);
}

// Which AI answers each layer of writing help (owner, 23 Dec 2026):
//   (b) languageRepair   the app's writing gateway (aiWrite): the account's free or paid keys
//   (c) designJudgement  the person's OWN key from Settings, for every user, managers included
// Without an own key, layer (c) is not sent anywhere: its sentences wait, and the screen
// asks the person to add a key. Layers (a) and (b) still run.

/** deps: { aiWrite(task, prompt) -> text, askOwn(prompt, provider) -> text, ownOrder() -> ['gemini', ...] } */
export function makeWritingCall({ aiWrite, askOwn, ownOrder }) {
  return async (task, prompt) => {
    if (task !== 'designJudgement') return aiWrite(task, prompt);
    const order = ownOrder();
    if (!order.length) { const e = new Error('own-key-needed'); e.reason = 'own-key-needed'; throw e; }
    let last = null;
    for (const provider of order) {
      try { return await askOwn(prompt, provider); } catch (e) { last = e; }
    }
    const e = new Error(last?.message || 'own-key-failed');
    e.reason = 'own-key-failed';
    throw e;
  };
}

/** What the screen says when layer (c) waits. */
export const waitingWords = {
  'own-key-needed': ['Study-design checks use your own AI key. Add a Gemini or Groq key in Settings to get them.', 'فحوص تصميم الدراسة تستخدم مفتاح الذكاء الاصطناعي الخاص بك. أضف مفتاح Gemini أو Groq في الإعدادات للحصول عليها.'],
  'own-key-failed': ['Your own AI key did not answer, so the study-design checks are waiting. Try again later or check the key in Settings.', 'لم يستجب مفتاحك الخاص، لذلك تنتظر فحوص تصميم الدراسة. حاول لاحقًا أو راجع المفتاح في الإعدادات.'],
};

/** The app's wiring: aiWrite through the cloud, the own key through ai.js on this device. */
export async function appWritingCall() {
  const ai = await import('./ai.js');
  const consentScope = requestScope();
  return makeWritingCall({
    aiWrite: async (task, prompt) => (await callWritingTask(task, prompt, consentScope)).text,
    askOwn: (prompt, provider) => ai.ask(prompt, { provider, consentScope }),
    ownOrder: () => ai.ownKeyOrder(),
  });
}
