// Errors, in plain words, and reported to the admin dashboard (owner, 2026-12-16:
// "any error shown as a pop-up, clear with the cause of the error, and an
// automatic bug report to the admin dashboard").
// A report holds only: when, which tool (the page's path), the app version,
// the error message with anything private taken out, and the account id.
// Never the person's document text, AI keys, email, or other personal data.
// The same values appVersion.js reads, read here directly so this file also runs in tests.
const ENV = import.meta.env || {};
const APP_VERSION = ENV.VITE_APP_VERSION || 'dev';
const WEB_BUILD = Number(ENV.VITE_BUILD) || 0;

const EVENT = 'era:error';
const MAX_MESSAGE = 300;
const MAX_PER_VISIT = 20;
const sent = new Set();

/** The error's message with private things taken out, short enough to store. */
export function cleanMessage(raw) {
  let s = String(raw?.message || raw || '').replace(/\s+/g, ' ').trim();
  s = s
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[key]')
    .replace(/\b(gsk|sk|sk-ant|xai|pk|rk)[-_][0-9A-Za-z_-]{12,}/g, '[key]')
    .replace(/\b(key|token|apikey|api_key|access_token|password)=([^&\s]+)/gi, '$1=[hidden]')
    .replace(/Bearer\s+[0-9A-Za-z._-]+/gi, 'Bearer [hidden]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/\+?\d[\d\s-]{8,}\d/g, '[number]')
    // A long quote is most likely the person's own text (a sentence, a title): it is cut out.
    .replace(/(["“'«])([^"”'»]{30,})(["”'»])/g, '$1…$3')
    .replace(/\b[0-9A-Za-z_-]{32,}\b/g, '[id]');
  return s.length > MAX_MESSAGE ? `${s.slice(0, MAX_MESSAGE - 1)}…` : s;
}

const SAYS = [
  [/failed to fetch|load failed|networkerror|network request failed|fetch failed|err_internet|offline|timed? ?out|did not answer/i,
    'The internet connection or the service did not answer.', 'Check that you are online, then try again in a minute.'],
  [/429|too many requests|quota|rate.?limit|resource.?exhausted|daily limit|limit reached/i,
    'The AI service is busy or today\'s limit was reached.', 'Wait a few minutes and try again. Your work is kept.'],
  [/permission|denied|unauthenticated|not allowed|403|401|sign in/i,
    'This account is not allowed to do this, or the sign-in has run out.', 'Sign in again from Settings, then try again.'],
  [/api key|no key|invalid key|key not valid/i,
    'The AI key was not accepted.', 'Check the AI key in Settings, or ask the admin about the shared keys.'],
  [/dynamically imported module|importing a module script failed|loading chunk/i,
    'The app was updated while it was open.', 'Reload the app to get the new version. Your work is saved.'],
  [/quotaexceeded|storage.*full|exceeded the quota/i,
    'This device\'s storage is full.', 'Delete saved work or old files you no longer need, then try again.'],
  [/pdf|could not read|unsupported|invalid file|corrupt/i,
    'The file could not be read.', 'Check that it is the right kind of file and not damaged, or try another copy.'],
];

/** What went wrong and what to do, in plain words. */
export function plainError(raw) {
  const message = String(raw?.message || raw || '').trim();
  for (const [re, cause, todo] of SAYS) if (re.test(message)) return { cause, todo, detail: message };
  return { cause: message || 'Something stopped this from working.', todo: 'Try again. If it happens again, it has been reported to the app team.', detail: message };
}

/** Messages that only ask the person to fill something in, not faults. */
export function isNotice(raw) {
  return /^(paste|add|choose|pick|type|enter|select|upload|write|sign in to|first|please)\b/i.test(String(raw?.message || raw || '').trim());
}

/** Noise from the browser that is no fault of the app. */
export function isNoise(raw) {
  return /ResizeObserver loop|AbortError|The user aborted|cancelled|canceled|Script error\.?$/i.test(String(raw?.message || raw || ''));
}

/** The report for one error, or null when it should not be sent (noise, sent already this visit, too many). */
export function bugReport(raw, { tool = '', kind = 'error', uid = '' } = {}, now = Date.now()) {
  if (!raw || isNoise(raw)) return null;
  const message = cleanMessage(raw);
  if (!message) return null;
  const where = String(tool).split('?')[0].slice(0, 80);
  const key = `${where}|${message}`;
  if (sent.has(key) || sent.size >= MAX_PER_VISIT) return null;
  sent.add(key);
  return {
    at: now, tool: where, version: APP_VERSION, build: WEB_BUILD,
    message, kind: isNotice(raw) ? 'notice' : kind, uid: String(uid || ''),
  };
}

/** For tests: forget what was sent this visit. */
export const resetSent = () => sent.clear();

/** Show an error as a pop-up (ErrorPopup listens) and report it. */
export function showError(raw, { tool, kind = 'error', popup = true } = {}) {
  if (!raw || isNoise(raw)) return;
  const where = tool || (typeof location !== 'undefined' ? (location.hash || '#/').slice(1).split('?')[0] : '');
  try { window.dispatchEvent(new CustomEvent(EVENT, { detail: { raw: String(raw?.message || raw), tool: where, kind, popup } })); } catch { /* no window */ }
}

export const ERROR_EVENT = EVENT;

// Admin > Errors: the same error in the same tool reads as one row, newest first.
// Notices (a missing key and the like) are left out unless asked for.
export function groupReports(list = [], { notices = false } = {}) {
  const groups = new Map();
  for (const r of list) {
    if (!notices && r.kind === 'notice') continue;
    const key = `${r.tool}|${r.message}`;
    const g = groups.get(key) || { key, tool: r.tool, message: r.message, kind: r.kind, reports: [], accounts: new Set(), versions: new Set(), last: 0 };
    g.reports.push(r); g.accounts.add(r.uid); g.versions.add(r.version);
    if ((r.at || 0) > g.last) { g.last = r.at || 0; g.kind = r.kind; }
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => b.last - a.last);
}
