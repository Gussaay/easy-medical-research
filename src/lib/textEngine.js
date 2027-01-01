// One text engine with lenses (Dr Qusay, 23 Dec 2026: "the polishing module contains
// duplicate that already belong to enhancement so reorganize all modules to reuse
// function rather than making them specific modules"). Polish English, Human voice and
// the language part of the review were three rewriters with three sets of rules and
// three length limits (30,000, 12,000 and 6,500 characters). They are now one: the text
// is cut at paragraph breaks, each piece is rewritten through one lens with the same
// rules, and a piece whose numbers or citations changed is kept as the author wrote it.
// The buttons stay where students know them; they call this engine.
import { neverSuggest } from './suggestguard.js';
import { STOCK_PHRASES } from './stockphrases.js';
import { modelBrief, sectionId } from './writingModel.js';

const RULES = [
  'Keep every fact, number, unit, p-value, citation marker and reference exactly as written.',
  'Keep the author\'s meaning and claims; add no new claim, result or source.',
  'Keep names of people, places and hospitals exactly as written.',
  'Keep headings, table rows (lines with | marks) and list markers as they are.',
  'Return only the rewritten text, with no note before or after it.',
];

/** What each lens changes. The rules above hold for every lens. */
export const LENSES = {
  language: {
    en: 'Polish English', ar: 'تحسين اللغة',
    does: 'Correct grammar, spelling and punctuation, and make wordy or unclear sentences clear academic English. Change as little as the fix needs.',
  },
  voice: {
    en: 'Human voice', ar: 'صوت بشري',
    does: `Make the text read as natural human academic writing: vary sentence length, prefer plain verbs and concrete words, and remove stock phrases such as ${STOCK_PHRASES.slice(0, 10).join(', ')}.`,
  },
  structure: {
    en: 'Flow and logic', ar: 'التسلسل والمنطق',
    does: 'Improve the order of sentences within each paragraph and the links between them, so each paragraph makes one point and leads to the next. Do not move text between paragraphs.',
  },
  proposal: {
    en: 'Strengthen proposal', ar: 'تحسين المقترح',
    does: 'Clarify the research question, measurable objectives and study methods without changing decisions or inventing facts. Flag missing essential information using [DECIDE: description]. Keep the original headings and section order.',
  },
  claims: {
    en: 'Claims and caution', ar: 'الادعاءات والحذر',
    does: 'Soften causal words where the design shows only an association, and remove overstatement. Do not remove findings.',
  },
  // The writing model (writingModel.js, 27 Dec 2026): the paragraph shape and the cut that the
  // library's published papers follow. It reorders and trims inside a paragraph, never adds a fact.
  journal: {
    en: 'Journal style', ar: 'أسلوب المجلات',
    does: 'Rebuild each paragraph the way published journal papers do: the first sentence states its point, then the evidence, then what it means, and the last sentence concludes or links on. Cut sentences and words that carry nothing, use short words for long phrases (because, not due to the fact that), and turn verbs hidden in nouns back into verbs (decide, not make a decision). Do not move text between paragraphs, and never add a reason, comparison or citation the author did not write: where one is missing, leave the paragraph as it is. Every sentence you write must be grammatical and keep its own verb (was associated, not associated); read each one again before you return it.',
    model: true,
  },
};

export const lensOf = (id) => LENSES[id] || LENSES.language;

const PIECE = 6000;

/** The text cut at paragraph breaks into pieces of about `size` characters; nothing is dropped. */
export function pieces(text, size = PIECE) {
  const paras = String(text || '').split(/(\n\s*\n)/);
  const out = [];
  let cur = '';
  for (const p of paras) {
    if (cur && (cur + p).length > size && !/^\n\s*\n$/.test(p)) { out.push(cur); cur = ''; }
    cur += p;
  }
  if (cur) out.push(cur);
  return out;
}

export function lensPrompt(piece, lens, { tone = '', profile = '', brief = '', language = 'English', section = '' } = {}) {
  const l = lensOf(lens);
  // The structure and journal lenses carry the writing model's short brief (about 1,100 characters at most).
  const model = l.model || lens === 'structure' ? `\n${modelBrief(section)}\n` : '';
  return `You are an academic editor for medical and public health research. ${l.does}${tone ? ` Tone: ${tone}.` : ''}${model}
Rules:
${RULES.map((r) => `- ${r}`).join('\n')}
- Write in ${language}, in the spelling the text already uses.
${profile ? `\nThe author's own style, to follow:\n${String(profile).slice(0, 3000)}\n` : ''}${brief ? `\nThe document as a whole:\n${brief}\n` : ''}
---
${piece}`;
}

const nums = (s) => (String(s || '').replace(/\[[^\]]*\]/g, ' ').match(/(?:[<>≤≥=~±+−-]\s*)?\d+(?:[.,]\d+)?(?:\s*(?:%|‰|mg\/kg|mcg\/kg|g\/kg|kg|mg|mcg|µg|μg|g|mmHg|cm|mm|mL|ml|L|°C)(?![A-Za-z]))?/gi) || []).map((n) => n.replace(/\s+/g, '').replace('−', '-'));
const cites = (s) => (String(s || '').match(/\[\d{1,3}(?:\s*[,–-]\s*\d{1,3})*\]|\([A-Z][^()]{1,60}?\d{4}[a-z]?\)/g) || []).map((c) => c.replace(/\s+/g, ''));
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const strip = (s) => String(s || '').replace(/^\s*(here is|here's)[^\n]*:\s*\n/i, '').replace(/^```\w*\n?|\n?```\s*$/g, '').trim();

/**
 * True when a rewritten piece may replace the author's: the same numbers in the same
 * order, the same citations, and not much shorter (a cut-off answer).
 */
export function safeRewrite(before, after) {
  const b = String(before || '');
  const a = String(after || '');
  if (!a.trim()) return false;
  if (!same(nums(b), nums(a))) return false;
  if (!same(cites(b), cites(a))) return false;
  if (neverSuggest(b, a)) return false;
  // Preserve polarity/qualifiers of common scientific status statements, including
  // already-mentioned claims for which a mere presence check is insufficient.
  const caution = (x) => (x.match(/\b(?:not|no|never|without|non[- ]significant|(?:un|non-)adjusted|association|associated|may|might|could|simulated|synthetic|hypothetical|planned|proposed)\b/gi) || []).map(y => y.toLowerCase()).sort();
  if (!same(caution(b), caution(a))) return false;
  const causal = (x) => (x.match(/\b(?:causes?|caused|causal|prevents?|prevented|leads? to|led to|proves?|proved)\b/gi) || []).length;
  if (causal(a) > causal(b)) return false;
  // Keep clinical/statistical direction and status; a paraphrase must not turn
  // benefit into harm, increased risk into reduced risk, or an ineffective
  // intervention into an effective one. Conservative lexical guard, not a proof.
  const direction = (x) => [
    /\b(?:increas\w*|higher|greater|rose|rising|elevated)\b/gi,
    /\b(?:decreas\w*|lower|less|reduc\w*|fell|falling)\b/gi,
    /\b(?:benefit\w*|effective|efficacious|safe)\b/gi,
    /\b(?:harm\w*|ineffective|unsafe|contraindicated)\b/gi,
    /\b(?:significant|significance)\b/gi,
  ].map((re) => (x.match(re) || []).length);
  if (!same(direction(b), direction(a))) return false;
  return a.trim().length >= b.trim().length * 0.75;
}

/** The first line of a piece that names a part of a paper (Introduction, Discussion...), or ''. */
export function headingIn(piece, { last = false } = {}) {
  const lines = String(piece || '').split(/\n/);
  for (const line of last ? lines.reverse() : lines) {
    const t = line.trim();
    if (t && t.split(/\s+/).length <= 8 && !/[.;,]$/.test(t) && sectionId(t)) return t;
  }
  return '';
}

/**
 * Rewrites the whole text through one lens. `call(prompt)` asks the AI and returns text.
 * Returns { text, kept, pieces }: kept counts pieces left as written because the
 * rewrite changed a number or a citation, or the AI did not answer.
 */
export async function rewriteThrough(text, lens, { call, onProgress = () => {}, size = PIECE, ...opts } = {}) {
  const parts = pieces(text, size);
  const out = [];
  let kept = 0;
  // The part of the paper each piece stands in, for the writing model's brief: the last
  // heading before it, or its own first one.
  let at = opts.section || '';
  for (let i = 0; i < parts.length; i += 1) {
    const p = parts[i];
    onProgress(i + 1, parts.length);
    const own = headingIn(p);
    if (own) at = own;
    const section = at;
    at = headingIn(p, { last: true }) || at;
    if (p.trim().length > size) { out.push(p); kept += 1; continue; }
    if (!p.trim() || p.trim().split(/\s+/).length < 8) { out.push(p); continue; }
    let next = '';
    try { next = strip(await call(lensPrompt(p.trim(), lens, { ...opts, section }))); } catch (e) { if (parts.length === 1 || /consent|approved sending|identifiable patient/i.test(String(e?.message))) throw e; }
    if (safeRewrite(p, next)) {
      const lead = p.match(/^\s*/)[0];
      const tail = p.match(/\s*$/)[0];
      out.push(lead + next + tail);
    } else { out.push(p); kept += 1; }
  }
  return { text: out.join(''), kept, pieces: parts.length };
}
