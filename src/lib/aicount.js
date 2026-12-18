// Two counters that were easy to mistake for one, and now say what they are.
//
//   aiUsage  the actions this device made today, whatever AI answered: the app's
//            own AI, the person's own Gemini or Groq key, the paid key, Claude.
//            Kept on the device (licence.js bumpUsage), so it is a device count.
//   aiQuota  the app's own daily allowance, counted on the server in
//            functions/index.js take(), and sent back with every answer.
//            It only moves when the app's own AI answers: a call on the person's
//            own key spends nothing of the app's allowance, and must not look
//            like it does (owner's test, 18 Dec 2026: "aiUsage 3, aiQuota 0 of 25").
//
// aiQuota is the authority for the allowance. aiUsage is the authority for how
// many AI actions happened here. Neither is derived from the other, so both are
// shown, named, and explained in one place (this file) for every surface.

const dayOf = (t) => new Date(t).toISOString().slice(0, 10);

/** What the two counters say together: one action count, one allowance, and which AI answered. */
export function allowanceView({ usage = {}, quota = null, now = Date.now() } = {}) {
  const today = dayOf(now);
  const actions = usage?.day === today ? Number(usage.count) || 0 : 0;
  // `last` is the route asked: 'shared' means the app's own AI, whatever provider
  // served it inside. `servedBy` names that provider, for anyone who wants the detail.
  const answeredBy = String(usage?.last || '');
  const servedBy = String(usage?.servedBy || '');
  const fresh = Boolean(quota && quota.day === new Date(now).toDateString());
  const unlimited = Boolean(fresh && quota.unlimited);
  return {
    actions,
    answeredBy,
    servedBy,
    answeredByOwnKey: answeredBy === 'gemini' || answeredBy === 'groq',
    answeredByApp: answeredBy === 'shared',
    appKnown: fresh,
    unlimited,
    appUsed: fresh && Number.isFinite(Number(quota.used)) ? Number(quota.used) : null,
    appLeft: fresh && Number.isFinite(Number(quota.left)) ? Number(quota.left) : null,
    appLimit: fresh && Number.isFinite(Number(quota.limit)) ? Number(quota.limit) : null,
  };
}

/** The one line that explains why the two numbers can differ, or '' when there is nothing to explain. */
export function allowanceNote(view, L = (en) => en) {
  if (!view?.appKnown) return '';
  if (view.unlimited) return L('Your plan has no allowance on the app’s own AI.', 'باقتك بلا حد على ذكاء التطبيق.');
  if (view.answeredByOwnKey) {
    return L('Your last action was answered by your own key, so the app’s allowance did not move.',
      'آخر عملية أجاب عنها مفتاحك الخاص، فلم يتحرك حد التطبيق.');
  }
  return '';
}
