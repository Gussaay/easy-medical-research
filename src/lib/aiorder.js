// Which AI to use, in what order. Plain functions with no imports, so tests run them.
//
// Five providers (owner, 2026-12-15: the app's free keys by default for
// everyone, own keys still allowed, the paid key and Claude for managers):
//   shared  the app's own AI on its free Gemini and Groq keys, for everyone
//           signed in, up to a daily allowance; nothing to set up; first by default
//   gemini  the researcher's own Gemini key, called from their device
//   groq    the researcher's own Groq key, called from their device
//   paid    the app's paid Gemini key; managers (super user and admin) only, off until they switch it on
//   claude  Claude on the owner's key; managers only, off until they switch it on
//
// The order is saved in settings.aiProvider as text, such as
// "claude,shared,gemini,-groq": first is tried first, and the next one takes
// over when it is busy or fails. A "-" in front means switched off. Keeping it
// in the old aiProvider field means it syncs with the keys as before.

export const PROVIDERS = ['shared', 'gemini', 'groq', 'paid', 'claude'];

export const PROVIDER_NAMES = {
  shared: { en: 'App AI (free)', ar: 'ذكاء التطبيق (مجاني)' },
  gemini: { en: 'My Gemini key', ar: 'مفتاح Gemini الخاص بي' },
  groq: { en: 'My Groq key', ar: 'مفتاح Groq الخاص بي' },
  paid: { en: 'App paid AI (managers)', ar: 'ذكاء التطبيق المدفوع (للمديرين)' },
  claude: { en: 'Claude (managers)', ar: 'Claude (للمديرين)' },
};

// The app's free AI first; own keys after it; the paid key and Claude are
// listed for managers but stay off until they switch them on.
const DEFAULT = [{ id: 'shared', on: true }, { id: 'gemini', on: true }, { id: 'groq', on: true }, { id: 'paid', on: false }, { id: 'claude', on: false }];

/** The saved order as a list of { id, on }, every provider once. */
export function parseOrder(saved) {
  const text = String(saved || '').trim();
  let items;
  if (!text || text === 'auto' || text === 'gemini') items = DEFAULT.map((i) => ({ ...i }));
  else if (text === 'groq') items = ['groq', 'gemini', 'shared', 'paid', 'claude'].map((id) => ({ id, on: DEFAULT.find((d) => d.id === id).on }));
  else {
    const seen = new Set();
    items = [];
    for (const raw of text.split(',')) {
      const off = raw.trim().startsWith('-');
      const id = raw.trim().replace(/^-/, '');
      if (!PROVIDERS.includes(id) || seen.has(id)) continue;
      seen.add(id);
      items.push({ id, on: !off });
    }
    for (const d of DEFAULT) if (!seen.has(d.id)) items.push({ ...d });
  }
  return items;
}

/** The list back as the saved text. */
export const serializeOrder = (items) => items.map((i) => `${i.on ? '' : '-'}${i.id}`).join(',');

/** Moves one provider up (-1) or down (+1). */
export function moveProvider(items, id, step) {
  const list = [...items];
  const i = list.findIndex((x) => x.id === id);
  const j = i + step;
  if (i < 0 || j < 0 || j >= list.length) return list;
  [list[i], list[j]] = [list[j], list[i]];
  return list;
}

/** Why a provider cannot be used right now, or '' when it can. */
export function unavailable(id, { geminiKey, groqKey, signedIn, owner, manager, sharedOff } = {}) {
  const mgr = Boolean(manager ?? owner);
  if (id === 'gemini') return geminiKey ? '' : 'needs-key';
  if (id === 'groq') return groqKey ? '' : 'needs-key';
  if (id === 'shared') return !signedIn ? 'sign-in' : sharedOff ? 'off' : '';
  if (id === 'paid' || id === 'claude') return mgr && signedIn ? '' : 'managers-only';
  return 'unknown';
}

/**
 * The providers to try, in order: switched on and usable now.
 *
 * A key of his own comes first and the app's free AI is the fallback, not the other
 * way round (owner, 19 Dec 2026). The default order put the app's AI first, so a
 * spent app allowance stopped a review he could have finished on his own key, and
 * the handover only appeared after the run had already failed. An order he saved
 * himself is left exactly as he set it: this only reorders the default.
 */
export function usableOrder(saved, state) {
  const order = parseOrder(saved).filter((i) => i.on && !unavailable(i.id, state)).map((i) => i.id);
  const text = String(saved || '').trim();
  const chosen = text && text !== 'auto' && text !== 'gemini' && text !== 'groq';
  if (chosen) return order;
  const own = order.filter((p) => p === 'gemini' || p === 'groq');
  const rest = order.filter((p) => p !== 'gemini' && p !== 'groq');
  return [...own, ...rest];
}

/** Providers that read a long document in one go (Groq's free tier cannot). */
export const readsWhole = (id) => id !== 'groq';

/** Managers: the super user and admins, not blocked. */
export const isManagerAccount = (account) => ['super_user', 'admin'].includes(account?.role) && account?.status !== 'blocked';

/**
 * The AI choices the library answers offer one account: 0 own key, 1 app's free AI,
 * 2 app's paid AI. The paid AI shows to managers only, and the free AI is the
 * first choice, so a tap on Ask never spends from a key without the user picking it
 * (owner, 2026-12-16).
 */
export function libraryTiers(account) {
  return [1, 0, ...(isManagerAccount(account) ? [2] : [])];
}

/** The tier to use: the saved pick when it is offered and usable, otherwise the app's free AI. */
export const libraryTier = (pref, account, ownKey) => (libraryTiers(account).includes(pref) && (pref !== 0 || ownKey) ? pref : 1);

/**
 * The library's AI follows the choice in Settings: the first AI there that is
 * switched on and usable. The library page no longer asks which key to use
 * (owner, 2026-12-16: "use the key that is selected in the settings").
 * Returns { tier, id }: tier 1 app's free AI, 0 own key, 2 app's paid AI.
 */
export function settingsTier(saved, state) {
  const id = usableOrder(saved, state)[0] || '';
  const tier = id === 'gemini' || id === 'groq' ? 0 : id === 'paid' || id === 'claude' ? 2 : 1;
  return { tier, id: id || 'shared' };
}
