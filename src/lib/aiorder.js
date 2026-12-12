// Which AI to use, in what order. Plain functions with no imports, so tests run them.
//
// Four providers:
//   shared  the app's own AI (Groq and Gemini on the app's keys), for everyone
//           signed in, up to a daily allowance; nothing to set up
//   gemini  the researcher's own Gemini key, called from their device
//   groq    the researcher's own Groq key, called from their device
//   claude  Claude on the owner's key; only the app's owner (super user) sees it
//
// The order is saved in settings.aiProvider as text, such as
// "claude,shared,gemini,-groq": first is tried first, and the next one takes
// over when it is busy or fails. A "-" in front means switched off. Keeping it
// in the old aiProvider field means it syncs with the keys as before.

export const PROVIDERS = ['shared', 'gemini', 'groq', 'claude'];

export const PROVIDER_NAMES = {
  shared: { en: 'App AI (free)', ar: 'ذكاء التطبيق (مجاني)' },
  gemini: { en: 'My Gemini key', ar: 'مفتاح Gemini الخاص بي' },
  groq: { en: 'My Groq key', ar: 'مفتاح Groq الخاص بي' },
  claude: { en: 'Claude (owner only)', ar: 'Claude (للمالك فقط)' },
};

// Your own keys first, so they spare the shared allowance; then the app's AI.
const DEFAULT = ['gemini', 'groq', 'shared', 'claude'];

/** The saved order as a list of { id, on }, every provider once. */
export function parseOrder(saved) {
  const text = String(saved || '').trim();
  let items;
  if (!text || text === 'auto' || text === 'gemini') items = DEFAULT.map((id) => ({ id, on: true }));
  else if (text === 'groq') items = ['groq', 'gemini', 'shared', 'claude'].map((id) => ({ id, on: true }));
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
    for (const id of DEFAULT) if (!seen.has(id)) items.push({ id, on: true });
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
export function unavailable(id, { geminiKey, groqKey, signedIn, owner, sharedOff } = {}) {
  if (id === 'gemini') return geminiKey ? '' : 'needs-key';
  if (id === 'groq') return groqKey ? '' : 'needs-key';
  if (id === 'shared') return !signedIn ? 'sign-in' : sharedOff ? 'off' : '';
  if (id === 'claude') return owner && signedIn ? '' : 'owner-only';
  return 'unknown';
}

/** The providers to try, in order: switched on and usable now. */
export function usableOrder(saved, state) {
  return parseOrder(saved).filter((i) => i.on && !unavailable(i.id, state)).map((i) => i.id);
}

/** Providers that read a long document in one go (Groq's free tier cannot). */
export const readsWhole = (id) => id !== 'groq';
