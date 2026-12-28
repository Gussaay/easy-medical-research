// One background AI operation has one in-memory consent scope and an account
// fence. A pause aborts an unanswered consent card, and an account switch
// prevents another outbound request or acceptance of a late model response.
import { requestScope } from './aiconsent.js';
import { getStore } from './store.js';

const ownerNow = () => getStore('account', null)?.uid || 'local';

export function newAiRunScope() {
  const owner = ownerNow();
  const consentScope = requestScope();
  const controller = new AbortController();
  const check = () => {
    if (controller.signal.aborted || ownerNow() !== owner) {
      controller.abort();
      throw new Error('stopped');
    }
  };
  return {
    check,
    abort: () => controller.abort(),
    options: () => { check(); return { consentScope, signal: controller.signal }; },
  };
}
