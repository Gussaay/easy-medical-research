// Who may use which AI for the research agent, decided on the server.
//  Tier 0  My own key: the person's own Gemini or Groq key, called from
//          their device. The server only searches the library for them.
//  Tier 1  App free AI: the app's free Gemini and Groq keys. Needs the
//          consent screen first (recorded, revocable, 18+). Library
//          questions and public text only: drafts are refused in code.
//  Tier 2  App paid AI: the app's paid Gemini key. Needed for drafts and
//          theses. Off until the owner switches it on (config/agent.paidOn).
// No tier takes patient-identifiable data.

export const CONSENT_VERSION = '2026-12-12';

export const AGENT_DEFAULTS = {
  freeOn: false, // Tier 1 (app free AI) switched on for people with consent
  paidOn: false, // Tier 2 (app paid AI) switched on
  perUserDaily: Infinity, // questions one person may ask a day; owner chose no limit (2026-12-12), a number in config/agent sets one
  dailyPool: Infinity, // questions everyone together may ask a day; owner chose no limit (2026-12-12)
  dailySpendUsd: 2, // paid-tier spending stop for one day, estimated; owner chose to keep $2 (2026-12-12)
  maxQuestionChars: 1500, // a library question (Tier 1 limit on text sent)
  rerank: true, // LLM listwise rerank; the test set decides whether it stays
  corpusVersion: 'child-core-v1',
  // The app's MCP server for outside AI programs (agent-functions/core/mcp.js):
  // 'managers' (managers and supervisors first, owner 2026-12-16), 'all' or 'off'.
  mcp: 'managers',
  mcpPerUserDaily: 100, // searches one person's AI programs may make a day
  mcpDailyPool: 1000, // searches all AI programs together may make a day
};

export function agentConfig(saved = {}) {
  const c = { ...AGENT_DEFAULTS };
  for (const k of ['freeOn', 'paidOn', 'rerank']) if (typeof saved?.[k] === 'boolean') c[k] = saved[k];
  for (const k of ['perUserDaily', 'dailyPool', 'dailySpendUsd', 'maxQuestionChars', 'mcpPerUserDaily', 'mcpDailyPool']) {
    const v = Number(saved?.[k]);
    if (Number.isFinite(v) && v >= 0) c[k] = v;
  }
  if (typeof saved?.corpusVersion === 'string' && saved.corpusVersion) c.corpusVersion = saved.corpusVersion;
  if (['off', 'managers', 'all'].includes(saved?.mcp)) c.mcp = saved.mcp;
  return c;
}

/** Is a stored consent record good for Tier 1 now? */
export function consentOk(c) {
  return Boolean(c && c.version === CONSENT_VERSION && c.adult === true && !c.revokedAt && c.at);
}

// Tasks that send only a library question or public text.
export const LIBRARY_TASKS = new Set(['library-question']);
// Tasks that send the person's own draft or thesis.
export const DRAFT_TASKS = new Set(['draft-review', 'proposal-background', 'lit-review-draft', 'examiner']);

/**
 * Signs of patient-identifiable data: record numbers, phone numbers, dates of
 * birth, national ID numbers, or a named patient. Returns a reason or ''.
 */
export function patientData(text) {
  const t = String(text || '');
  if (/\b(MRN|medical record|hospital (no|number)|file (no|number)|patient id)\b\s*[:#]?\s*\w*\d/i.test(t)) return 'record number';
  if (/(رقم الملف|رقم المريض|الرقم الوطني)\s*[:#]?\s*[\d٠-٩]/.test(t)) return 'record number';
  if (/(\+?249|\+?20|\b0)\s?\d{2}[\s-]?\d{3}[\s-]?\d{4}\b/.test(t) || /\+\d{1,3}[\s-]?\d{2,4}[\s-]?\d{3,4}[\s-]?\d{3,4}/.test(t)) return 'phone number';
  if (/\b(DOB|date of birth|born on)\b\s*[:#]?\s*\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}/i.test(t) || /تاريخ الميلاد\s*[:]?\s*[\d٠-٩]/.test(t)) return 'date of birth';
  if (/\b(patient|pt|baby|child)\s*(name)?\s*[:-]\s*[A-Z][a-z]+\s+[A-Z][a-z]+/.test(t) || /(اسم المريض|اسم الطفل)\s*[:-]\s*\S+/.test(t)) return 'patient name';
  return '';
}

/**
 * The server's decision for one request.
 * req: { tier, task, text, hasAttachment }
 * who: { signedIn, active, mayUseAi, consent }
 * -> { ok: true } or { ok: false, code, reason } (reason is a key the app turns into words)
 */
export function decide(req, who, cfg = AGENT_DEFAULTS) {
  if (!who?.signedIn) return { ok: false, code: 'unauthenticated', reason: 'sign-in' };
  if (!who.active || !who.mayUseAi) return { ok: false, code: 'permission-denied', reason: 'ai-off' };
  const pd = patientData(req.text);
  if (pd) return { ok: false, code: 'invalid-argument', reason: 'patient-data', detail: pd };
  const tier = Number(req.tier);
  if (tier === 0) {
    // the server only searches the library; generation happens on the device with the person's key
    if (req.task !== 'search') return { ok: false, code: 'invalid-argument', reason: 'own-key-on-device' };
    if (String(req.text || '').length > cfg.maxQuestionChars) return { ok: false, code: 'invalid-argument', reason: 'too-long' };
    return { ok: true, tier: 0 };
  }
  if (tier === 1) {
    if (!cfg.freeOn) return { ok: false, code: 'failed-precondition', reason: 'free-off' };
    if (!consentOk(who.consent)) return { ok: false, code: 'failed-precondition', reason: 'consent-needed' };
    if (DRAFT_TASKS.has(req.task) || req.hasAttachment) return { ok: false, code: 'permission-denied', reason: 'drafts-need-paid' };
    if (!LIBRARY_TASKS.has(req.task)) return { ok: false, code: 'invalid-argument', reason: 'unknown-task' };
    if (String(req.text || '').length > cfg.maxQuestionChars) return { ok: false, code: 'invalid-argument', reason: 'too-long' };
    return { ok: true, tier: 1 };
  }
  if (tier === 2) {
    if (!cfg.paidOn) return { ok: false, code: 'failed-precondition', reason: 'paid-off' };
    // The app's paid AI is for managers only (owner, 2026-12-16).
    if (!who.staff) return { ok: false, code: 'permission-denied', reason: 'paid-managers' };
    if (!LIBRARY_TASKS.has(req.task) && !DRAFT_TASKS.has(req.task)) return { ok: false, code: 'invalid-argument', reason: 'unknown-task' };
    return { ok: true, tier: 2 };
  }
  return { ok: false, code: 'invalid-argument', reason: 'tier' };
}

/** Daily allowance: today's counts before this request -> ok? */
export function allowance({ mine = 0, all = 0, staff = false, spentUsd = 0, tier = 1 }, cfg = AGENT_DEFAULTS) {
  if (all >= cfg.dailyPool) return { ok: false, reason: 'pool' };
  if (!staff && mine >= cfg.perUserDaily) return { ok: false, reason: 'mine' };
  if (tier === 2 && spentUsd >= cfg.dailySpendUsd) return { ok: false, reason: 'spend-stop' };
  return { ok: true, left: Math.min(cfg.dailyPool - all, staff ? Infinity : cfg.perUserDaily - mine) };
}

/** Question text for the shared cache key: library questions only. */
export function cacheText(question) {
  return String(question || '').normalize('NFKC').toLowerCase().replace(/[ً-ٟ]/g, '').replace(/[^\p{L}\p{N}%/.]+/gu, ' ').trim();
}

// Prices per million tokens (input, output) in US dollars, to estimate the
// paid tier's spending stop. Checked on the build day; re-check before Tier 2.
export const PRICES = {
  'gemini-flash-lite': [0.25, 1.5],
  'gemini-embedding': [0.15, 0],
};

export function costUsd(model, inTokens, outTokens) {
  const p = PRICES[model] || PRICES['gemini-flash-lite'];
  return (inTokens * p[0] + outTokens * p[1]) / 1e6;
}
