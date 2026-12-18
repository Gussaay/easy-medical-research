// The AI router: which model answers a call, chosen by what the call needs
// rather than by which provider happens to be first in a list.
//
// Every call site declares a capability (extract, classify, summarize, reason,
// write) and a budget of characters, or lets inferCapability() read them off the
// prompt. The router then orders the models that can do that job from the
// cheapest adequate one up, so a JSON extraction does not go to the biggest
// model, while a review or a piece of writing still does. Provider order and the
// provider fallback stay exactly as they are: this decides the model inside the
// provider that is already being asked, not which provider is asked.
//
// The ordering starts as an assumption (the ladder below). aiRanking.js turns it
// into a measurement once the call log has enough accepted results; until then
// the router says 'assumed' and the ladder decides. There is no pretence of
// adaptivity on day one.
import { AI_DEFAULTS } from '../../functions/aiCore.js';

export const CAPABILITIES = ['extract', 'classify', 'summarize', 'reason', 'write'];

/**
 * The ladder, cheapest first. `does` lists the capabilities a model is good
 * enough for: a small model reads and labels, a large one reasons and writes.
 * `tier` is the cost rank, 1 the cheapest.
 */
export const MODEL_LADDER = [
  { provider: 'gemini', model: 'gemini-3.5-flash-lite', tier: 1, does: ['extract', 'classify'], contextChars: 200000 },
  { provider: 'groq', model: 'openai/gpt-oss-20b', tier: 1, does: ['extract', 'classify'], contextChars: 24000 },
  { provider: 'gemini', model: 'gemini-3.5-flash', tier: 2, does: ['extract', 'classify', 'summarize'], contextChars: 400000 },
  { provider: 'groq', model: 'openai/gpt-oss-120b', tier: 2, does: ['extract', 'classify', 'summarize'], contextChars: 24000 },
  { provider: 'gemini', model: 'gemini-flash-latest', tier: 3, does: CAPABILITIES, contextChars: 400000 },
  { provider: 'claude', model: 'claude-opus-5-5', tier: 4, does: ['reason', 'write', 'summarize'], contextChars: 400000 },
];

/** How many characters a capability may send, and what that buys. */
export const CAPABILITY_BUDGET = {
  extract: { chars: 60000, note: 'read and lift out, no reasoning needed' },
  classify: { chars: 30000, note: 'label one thing against a short list' },
  summarize: { chars: 120000, note: 'condense what is already there' },
  reason: { chars: 200000, note: 'compare, judge, decide' },
  write: { chars: 200000, note: 'produce prose for the person to use' },
};

const JSON_CUES = /reply with (valid )?json|json only|as json|one json object|return json/i;
const EXTRACT_CUES = /extract|pull out|lift out|list every|find the quotes?|which sentences|exact words/i;
const CLASSIFY_CUES = /classify|label each|which of these|categor(y|ise|ize)|tick the|yes or no|choose one of/i;
const SUMMARIZE_CUES = /summar(y|ise|ize)|shorten|condense|at most \d+ words|abstract of/i;
const REASON_CUES = /explain why|compare|decide|judge|which is better|is this (supported|true)|appraise|critique|assess/i;

/**
 * What a prompt is asking for, read off its own words. A call site that knows
 * better passes the capability itself; this is the fallback, and it errs towards
 * 'write', because a wrong guess there costs a better model, not a broken answer.
 */
export function inferCapability(prompt = '') {
  const text = String(prompt);
  if (JSON_CUES.test(text) && EXTRACT_CUES.test(text)) return 'extract';
  if (EXTRACT_CUES.test(text)) return 'extract';
  if (CLASSIFY_CUES.test(text)) return 'classify';
  if (SUMMARIZE_CUES.test(text)) return 'summarize';
  if (REASON_CUES.test(text)) return 'reason';
  if (JSON_CUES.test(text)) return 'extract';
  return 'write';
}

/** The models that can do this job, cheapest first, with the budget respected. */
export function candidatesFor(capability = 'write', chars = 0) {
  const cap = CAPABILITIES.includes(capability) ? capability : 'write';
  const budget = CAPABILITY_BUDGET[cap].chars;
  const fits = chars <= budget;
  const line = MODEL_LADDER.filter((m) => m.does.includes(cap) && (fits || m.contextChars >= chars));
  // When nothing is big enough, keep the order but say so: the call still goes
  // out on the largest context, and the caller can see the prompt was too long.
  if (line.length) return line;
  return MODEL_LADDER.filter((m) => m.does.includes(cap)).sort((a, b) => b.contextChars - a.contextChars);
}

/**
 * The order to try the models of one provider in, for one call.
 * `ranking` is what aiRanking.js measured; it is used only where it has enough
 * samples for this capability, and the ladder decides everywhere else.
 */
export function modelOrder({ provider, capability = 'write', chars = 0, ranking = null } = {}) {
  const cap = CAPABILITIES.includes(capability) ? capability : 'write';
  const candidates = candidatesFor(cap, chars).filter((m) => m.provider === provider);
  if (!candidates.length) return { models: [], source: 'none', capability: cap };
  const measured = ranking?.capability === cap && ranking?.enough ? ranking : null;
  if (!measured) return { models: candidates.map((m) => m.model), source: 'assumed', capability: cap };
  const score = (model) => {
    const row = measured.models?.[model];
    return row ? row.score : 0;
  };
  const models = [...candidates].sort((a, b) => score(b.model) - score(a.model) || a.tier - b.tier).map((m) => m.model);
  return { models, source: 'measured', capability: cap };
}

/** The model to ask first, or '' when the router has no opinion (the server picks). */
export function firstModel(opts) {
  return modelOrder(opts).models[0] || '';
}

/** A prompt over the capability's budget: the caller may shorten it or pay for a bigger model. */
export const overBudget = (capability, chars) => chars > (CAPABILITY_BUDGET[capability]?.chars ?? CAPABILITY_BUDGET.write.chars);

/** The prompt ceiling the app already enforces server-side, kept here for reference. */
export const MAX_PROMPT_CHARS = AI_DEFAULTS.maxPromptChars;
