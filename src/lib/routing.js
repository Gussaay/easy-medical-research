// What answers a task, and with which model.
//
// Two rules from the owner's review (18 Dec 2026):
//   1. Rules first. If the answer is arithmetic or a lookup - a word count, a
//      section boundary, a formatted reference, whether a citation appears in
//      the text - it is answered here, with no model and no network. A count is
//      not a judgement.
//   2. The smallest model that meets the task, not the strongest one available.
//      Long fast text goes to Groq; Arabic and the tasks that need reasoning go
//      to Gemini. Every decision carries a reason the admin page can print.
//
// This file is a table and a pure function on purpose: it decides nothing about
// what a task produces, so routing can change without any number moving.

export const PROVIDER_MODELS = {
  groq: ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'openai/gpt-oss-20b', 'llama-3.1-8b-instant'],
  gemini: ['gemini-2.5-pro', 'gemini-2.5-flash'],
};

// Roughly what a provider will take in one call before the text has to be
// split (ai.js splits at 14,000 characters for the long path).
export const LONG_TEXT = 12000;

// Every AI task the app has, what it needs, and whether a model is involved at
// all. `rules` tasks must answer without a model; if one of them ever falls
// back, it says so in the log rather than passing as deterministic.
export const TASKS = {
  // ---- answered by rules, never by a model ----
  wordCount: { by: 'rules', why: 'Arithmetic: the same text gives the same count.' },
  sectionBounds: { by: 'rules', why: 'Headings and chapter boundaries are found in the text.' },
  referenceFormat: { by: 'rules', why: 'The style is a template, not a judgement (citations.js).' },
  citationPresent: { by: 'rules', why: 'A citation either appears in the text and the list or it does not.' },
  chapterChecks: { by: 'rules', why: 'Structural questions about a chapter (chapters.js).' },
  bannedPhrases: { by: 'rules', why: 'A fixed list of stock phrases; finding them is string matching.' },

  // ---- need a model ----
  summarizePaper: { by: 'model', chars: 3000, depth: 'low' },
  evidenceTable: { by: 'model', chars: 12000, depth: 'mid' },
  contradictions: { by: 'model', chars: 12000, depth: 'high' },
  askLibrary: { by: 'model', chars: 14000, depth: 'mid' },
  askPdf: { by: 'model', chars: 60000, depth: 'mid', long: true },
  clinicalAnswer: { by: 'model', chars: 14000, depth: 'high' },
  clinicalEvidenceAnswer: { by: 'model', chars: 14000, depth: 'high' },
  clinicalQuickAnswer: { by: 'model', chars: 6000, depth: 'low' },
  consensusAnswer: { by: 'model', chars: 14000, depth: 'high' },
  literatureReview: { by: 'model', chars: 14000, depth: 'mid' },
  reviewOutline: { by: 'model', chars: 14000, depth: 'mid' },
  reviewSection: { by: 'model', chars: 14000, depth: 'mid' },
  proposalSection: { by: 'model', chars: 8000, depth: 'mid' },
  caseReportDraft: { by: 'model', chars: 6000, depth: 'mid' },
  conferenceAbstract: { by: 'model', chars: 8000, depth: 'mid' },
  journalClubOutline: { by: 'model', chars: 10000, depth: 'mid' },
  podcastScript: { by: 'model', chars: 14000, depth: 'mid', long: true },
  podcastScriptFromText: { by: 'model', chars: 20000, depth: 'mid', long: true },
  critiqueProposal: { by: 'model', chars: 10000, depth: 'high' },
  enhanceProposal: { by: 'model', chars: 10000, depth: 'mid' },
  methodologyAdvice: { by: 'model', chars: 8000, depth: 'high' },
  gapFinder: { by: 'model', chars: 14000, depth: 'high' },
  analysisPlan: { by: 'model', chars: 8000, depth: 'high' },
  interpretResult: { by: 'model', chars: 6000, depth: 'high' },
  reviewerResponse: { by: 'model', chars: 14000, depth: 'mid' },
  verifyAgainstSources: { by: 'model', chars: 20000, depth: 'high', long: true },
  translateAbstract: { by: 'model', chars: 6000, depth: 'mid' },
  humanize: { by: 'model', chars: 12000, depth: 'mid' },
  editManuscript: { by: 'model', chars: 20000, depth: 'mid', long: true },
  editToStyle: { by: 'model', chars: 20000, depth: 'mid', long: true },
  paraphraseHelp: { by: 'model', chars: 6000, depth: 'mid' },
  abstractAndTitles: { by: 'model', chars: 20000, depth: 'mid', long: true },
  coverLetter: { by: 'model', chars: 10000, depth: 'mid' },
  waiverLetter: { by: 'model', chars: 8000, depth: 'mid' },
  highlightsAndDisclosure: { by: 'model', chars: 30000, depth: 'mid', long: true },
  refineQuestion: { by: 'model', chars: 2000, depth: 'low' },
  styleProfile: { by: 'model', chars: 20000, depth: 'mid', long: true },
  councilPropose: { by: 'model', chars: 14000, depth: 'high' },
  councilCritique: { by: 'model', chars: 14000, depth: 'high' },
  councilSynthesize: { by: 'model', chars: 14000, depth: 'high' },
  // Mixed tasks: the rule carries the format, the model carries the content,
  // and the log records which one answered (see MIXED below).
  checklistReview: { by: 'mixed', rule: 'item presence', chars: 30000, depth: 'mid', long: true },
  guidelinesCheck: { by: 'mixed', rule: 'requirement presence', chars: 24000, depth: 'mid', long: true },
  extractStudy: { by: 'mixed', rule: 'numbers already in the text', chars: 20000, depth: 'low', long: true },
  searchStrategy: { by: 'mixed', rule: 'query assembly', chars: 2000, depth: 'mid' },
  deepReviewPlan: { by: 'mixed', rule: 'line format', chars: 2000, depth: 'mid' },
  questionToQuery: { by: 'mixed', rule: 'term extraction', chars: 2000, depth: 'low' },
};

/**
 * Which model answers this task.
 * Returns { by: 'rules' } for the deterministic tasks, otherwise
 * { by, provider, model, why } - the reason is written for the admin page, in
 * plain words, because "why did it use that model" is a question he will ask.
 */
export function route(task, { chars = 0, arabic = false } = {}) {
  const t = TASKS[task];
  if (!t) return { by: 'unknown', why: `No task named ${task}.`, provider: null, model: null };
  if (t.by === 'rules') return { by: 'rules', provider: null, model: null, why: t.why };

  const size = Number(chars) || Number(t.chars) || 0;
  const long = size > LONG_TEXT || t.long === true;

  // Arabic quality and deep reasoning are what Gemini is better at; long text
  // at speed is what Groq is better at. When both apply, the harder need wins.
  if (arabic) {
    return { by: t.by, provider: 'gemini', model: long ? 'gemini-2.5-flash' : 'gemini-2.5-pro', why: 'Arabic: Gemini keeps the register and the terms better.' };
  }
  if (t.depth === 'high') {
    return { by: t.by, provider: 'gemini', model: 'gemini-2.5-pro', why: 'Needs reasoning across several papers, so the deeper model.' };
  }
  if (long) {
    return { by: t.by, provider: 'groq', model: 'openai/gpt-oss-120b', why: `Long text (${size.toLocaleString('en-US')} characters): Groq takes it in one call and answers fast.` };
  }
  if (t.depth === 'low' && size <= 4000) {
    return { by: t.by, provider: 'groq', model: 'openai/gpt-oss-20b', why: 'Short and shallow: the smallest model that can do it.' };
  }
  return { by: t.by, provider: 'groq', model: 'llama-3.3-70b-versatile', why: 'Ordinary drafting work: the mid-size model.' };
}

/** Every task name, for the registry test and the admin page. */
export const taskNames = () => Object.keys(TASKS);
