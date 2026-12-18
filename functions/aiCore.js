// Plain helpers for the AI functions, with no imports, so the app's own
// tests (node --test src/lib/*.test.js) run them too.

export const AI_DEFAULTS = {
  sharedOn: true, // the app's own key for everyone signed in
  // A full review makes dozens of shared calls before it finishes, so the
  // per-person default has to clear one review with room to spare: 200 leaves
  // about three full reviews a day for one researcher. The pool keeps the same
  // 32-to-1 headroom it had before, so it is never the wall a single review
  // hits first (owner, 19 Dec 2026).
  perUserDaily: 200, // shared requests one researcher may make a day
  dailyPool: 6400, // shared requests everyone together may make a day
  maxPromptChars: 120000, // one shared request
  longPromptChars: 24000, // above this, Gemini (long context) goes before Groq
};

export const CLAUDE_MAX_PROMPT_CHARS = 400000;

/** Settings saved in config/ai over the defaults; bad values are ignored. */
export function aiConfig(saved = {}) {
  const cfg = { ...AI_DEFAULTS };
  if (typeof saved?.sharedOn === 'boolean') cfg.sharedOn = saved.sharedOn;
  for (const k of ['perUserDaily', 'dailyPool', 'maxPromptChars', 'longPromptChars']) {
    const v = Number(saved?.[k]);
    if (Number.isFinite(v) && v >= 0) cfg[k] = Math.floor(v);
  }
  return cfg;
}

/** Staff are not held to the per-person allowance, only to the day's pool. */
export const isStaff = (role) => role === 'super_user' || role === 'admin';

/**
 * A paying account: unlimited on the app's own AI, with no daily allowance.
 * The tier is set by the super user on the account (users/{uid}.plan) and is
 * the one place the server reads it (owner, 18 Dec 2026). Nothing here takes
 * money: the price and the way to pay are not built yet.
 */
export const PAID_PLANS = ['paid', 'personal', 'institution'];
export const isPaidPlan = (profile) => PAID_PLANS.includes(profile?.plan);

/** Only the app's owner may use Claude: it runs on their own paid key. */
export const isOwner = (role) => role === 'super_user';

/** Managers (super user and admins) may use the paid Gemini key and Claude (owner, 2026-12-15). */
export const isManager = (role) => role === 'super_user' || role === 'admin';

/** May this profile use the AI at all? Mirrors src/lib/permissions.js. */
export function mayUseAi(profile, roleTable) {
  if (!profile) return false;
  if (profile.role === 'super_user') return true;
  if ((profile.status || 'active') !== 'active') return false;
  const role = profile.role || 'user';
  return roleTable?.[role]?.useAi !== false;
}

/**
 * Whether one more shared request fits today, and the figures to show.
 * `mine` and `all` are today's counts before this request.
 */
export function quotaCheck({ mine = 0, all = 0, staff = false, paid = false, cfg = AI_DEFAULTS }) {
  // A paying account is unlimited: it is not counted against the free allowance
  // and never refused for reaching it. This is the one place that decides it.
  if (paid) return { ok: true, reason: '', quota: { unlimited: true, paid: true, limit: null, used: mine, left: null } };
  const limit = staff ? null : cfg.perUserDaily;
  const poolLeft = Math.max(0, cfg.dailyPool - all);
  const ownLeft = staff ? poolLeft : Math.max(0, cfg.perUserDaily - mine);
  const left = Math.min(ownLeft, poolLeft);
  return {
    ok: left > 0,
    reason: left > 0 ? '' : poolLeft <= 0 ? 'pool' : 'mine',
    quota: { unlimited: staff, limit, used: mine, left },
  };
}

/** Which of the app's providers to try for a prompt of this length. */
export function sharedOrder(promptLength, cfg = AI_DEFAULTS) {
  return promptLength > cfg.longPromptChars ? ['gemini', 'groq'] : ['groq', 'gemini'];
}

/** The day used for counting, in Cairo time, where most researchers are. */
export function today(now = new Date()) {
  return now.toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
}
