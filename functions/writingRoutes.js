// The paper-writing tasks, their tiers and the models each tier uses: plain
// data with no imports, so the server (aiWrite in index.js) and the app
// (src/lib/writingTiers.js) read the same table, as aiCore.js is shared.
// The reasons and the review behind the split are in src/lib/writingTiers.js.

export const TIERS = ['code', 'small', 'capable'];

/** The models each tier uses, from the existing ladder and the server's Claude. */
export const TIER_MODELS = {
  small: { provider: 'gemini', model: 'gemini-3.5-flash' },
  capable: { provider: 'claude', model: 'claude-opus-5-5' },
};

export const WRITING_TASKS = [
  { id: 'protocol', tier: 'code', private: true, en: 'Protocol', why: "The researcher's own; the app keeps it and reads from it." },
  { id: 'methodCheck', tier: 'code', private: true, en: 'Methodology check (STROBE)', why: 'Rule-based checklist: each item is found or not found in the text.' },
  { id: 'analysis', tier: 'code', private: true, en: 'Analysis', why: 'The statistics are code (analysisplus.js).' },
  { id: 'resultsNumbers', tier: 'code', private: true, en: 'Results numbers', why: 'Every number is filled in from the analysis output.' },
  { id: 'linking', tier: 'small', capability: 'summarize', private: true, en: 'Linking sentences between the numbers', checks: ['numbers', 'direction'], why: 'Short, then held to the tables by the direction rule.' },
  { id: 'passages', tier: 'code', private: false, en: 'Passage selection', why: 'Ranked on the device from the sources already held.' },
  { id: 'paperSummary', tier: 'small', capability: 'summarize', private: false, en: 'Single-paper summary', checks: ['numbers'], why: 'One published paper at a time.' },
  { id: 'introduction', tier: 'capable', capability: 'write', private: true, en: 'Introduction', checks: ['citations', 'claims'], why: 'Needs judgement over the sources.' },
  { id: 'literature', tier: 'capable', capability: 'write', private: true, en: 'Literature review', checks: ['citations', 'claims'], why: 'Synthesis by theme across sources.' },
  { id: 'discussion', tier: 'capable', capability: 'write', private: true, en: 'Discussion and recommendations (one call)', checks: ['numbers', 'direction', 'citations', 'claims'], why: 'Heavy instruction following; recommendations come from the same reading of the results.' },
  { id: 'abstract', tier: 'small', capability: 'summarize', private: true, en: 'Abstract', checks: ['numbers', 'words'], wordLimit: 250, why: 'Assembled from what is written, held to a word limit and a number check.' },
  { id: 'citationCheck', tier: 'code', private: false, en: 'Citation check', why: 'Similarity, exact text and claim support against the cited source.' },
  { id: 'methodRepair', tier: 'capable', capability: 'write', private: true, en: 'Methodology repair', checks: ['numbers'], why: 'Rewrites to close the STROBE gaps without inventing study details.' },
  { id: 'languageRepair', tier: 'small', capability: 'summarize', private: true, en: 'Language repair', checks: ['numbers'], why: 'Grammar and flow only; no number may change.' },
];

/** The route the gateway needs for a task, or null for a task done by code. */
export function writingRoute(id) {
  const t = WRITING_TASKS.find((x) => x.id === id);
  if (!t || t.tier === 'code') return null;
  const m = TIER_MODELS[t.tier];
  return { task: t.id, tier: t.tier, provider: m.provider, model: m.model, capability: t.capability || 'write', private: Boolean(t.private) };
}

// The before-and-after test on Malaz's paper (Dr Qusay, 22 Dec 2026): he asked
// for it to run on the app's free AI, as the before run did ("use the free one",
// "Push and test"). For that test only, a request may ask for the free route:
// every task, private ones included, goes to the free Gemini key with the free
// model ladder. It stops working on its own after this date, and is taken out
// of the code when the test is done.
export const FREE_TEST_UNTIL = '2026-12-29';

/** The free-test route for a task, or null once the test window has closed. */
export function freeTestRoute(route, now = new Date()) {
  if (!route || now.toISOString().slice(0, 10) > FREE_TEST_UNTIL) return null;
  return { ...route, provider: 'gemini', model: '', private: false, freeTest: true };
}
