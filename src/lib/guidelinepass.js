// Journal author guidelines: the requirements are in the guidelines, and most
// of them are a presence question against the manuscript.
//
// A guidelines page is a list: "Abstract: structured, 250 words maximum",
// "Ethics: state the approving committee and the reference number". Extracting
// those lines is rules. Whether the manuscript meets each one is a judgement,
// and it gets the same three states as the reporting checklist: adequate,
// partial (there, but not what the requirement asks), missing.

import { parseVerdicts } from './checklistpass.js';

const BULLET = /^\s*(?:[-*•–]|\d+[.)]|[a-z][.)])\s+(.{12,240})$/i;

/** The requirement lines in a guidelines page, as rules can read them. */
export function extractRequirements(guidelines = '') {
  const lines = String(guidelines || '').split('\n');
  const out = [];
  for (const line of lines) {
    const m = line.match(BULLET);
    if (!m) continue;
    const text = m[1].replace(/\s+/g, ' ').trim();
    if (!/[a-z]{3}/i.test(text)) continue;
    if (out.some((o) => o.text.toLowerCase() === text.toLowerCase())) continue;
    out.push({ n: String(out.length + 1), text });
  }
  return out;
}

const STOP = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'must', 'should', 'from', 'your', 'will', 'have', 'not', 'are', 'all', 'any', 'its', 'their', 'which', 'when', 'more', 'than', 'into', 'each', 'also', 'include', 'including', 'state', 'provide', 'give', 'use', 'used', 'using', 'please', 'manuscript', 'paper', 'article']);

const keywords = (text) => [...new Set(String(text).toLowerCase().match(/[a-z][a-z-]{3,}/g) || [])].filter((w) => !STOP.has(w));

/** Each requirement, with whether the manuscript mentions what it asks about. */
export function requirementSplit(requirements, manuscript) {
  const body = String(manuscript || '').toLowerCase();
  return requirements.map((r) => {
    const words = keywords(r.text);
    const hits = words.filter((w) => body.includes(w));
    return {
      ...r,
      found: words.length > 0 && hits.length >= Math.max(1, Math.ceil(words.length * 0.4)),
      hits,
      decidedBy: 'rules',
      verdict: words.length > 0 && hits.length >= Math.max(1, Math.ceil(words.length * 0.4)) ? 'found' : 'missing',
      evidence: '',
      model: '',
    };
  });
}

export function guidelinePrompt(requirements, split) {
  const found = split.filter((r) => r.found);
  const missing = split.filter((r) => !r.found);
  return `Check this manuscript against the journal's author guidelines.

Answer one line per requirement, in exactly this form and nothing else:
<number>. adequate — "the words in the manuscript" | <number>. partial — "the words" — missing: what the requirement asks that they do not say | <number>. missing — where it belongs

Requirements the manuscript seems to mention (judge whether they meet it, not whether the words appear):
${found.map((r) => `${r.n}. ${r.text}`).join('\n') || '(none)'}

Requirements the manuscript does not mention (say missing, or adequate with the words you find):
${missing.map((r) => `${r.n}. ${r.text}`).join('\n') || '(none)'}

End with the submission package checklist (files, declarations, forms) derived from the guidelines.`;
}

/** Fold the model's lines onto the requirements, keeping who decided each. */
export function guidelineMerge(split, modelText, model = '') {
  const said = parseVerdicts(modelText);
  return split.map((r) => {
    const s = said[String(r.n).toLowerCase()];
    if (!s) return r;
    return {
      ...r,
      verdict: s.verdict === 'adequate' ? 'adequate' : s.verdict === 'partial' ? 'partial' : 'missing',
      found: s.verdict !== 'missing',
      decidedBy: 'model',
      model,
      evidence: s.said,
    };
  });
}

export function guidelineLine(r, L = (en) => en) {
  const mark = r.verdict === 'adequate' || r.verdict === 'found' ? '✓' : r.verdict === 'partial' ? '~' : '✗';
  const who = r.decidedBy === 'model' ? L(`judged by ${r.model || 'the model'}`, `حكم ${r.model || 'النموذج'}`) : L('mentioned in the text', 'مذكور في النص');
  const partial = r.verdict === 'partial' ? L(' — mentioned, but does not meet the requirement', ' — مذكور، لكنه لا يستوفي الشرط') : '';
  return `${mark} ${r.n}. ${r.text} — ${who}${partial}${r.evidence ? `: "${r.evidence}"` : ''}`;
}
