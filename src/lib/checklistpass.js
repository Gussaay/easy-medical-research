// Reporting checklists: rules decide what is there, a model judges what it says.
//
// runChecklist (fixes.js) already finds each guideline item by pattern, scoped
// to the section the item belongs in, and returns the words that showed it. On
// the app's own fixtures that settles 39 of 190 items (21%) - the size of the
// rules' share, not a disagreement rate.
//
// A keyword hit is not proof an item is properly reported: "bias" appears in a
// manuscript and that is not "efforts to address bias". So a found item is not
// a pass. Every item ends in one of three states, and the third is the one that
// matters most:
//   adequate  found, and the sentence says what the item asks
//   partial   found, but the sentence does not say what the item asks
//   missing   not found, and the model may say where it would expect it
// Each line carries who decided it and, when a model decided, which model
// (18 Dec 2026).

import { runChecklist } from './fixes.js';

/** The rules pass, split into what is there and what is not. */
export function checklistSplit(name, text, split) {
  const items = runChecklist(name, text, split);
  const found = items.filter((i) => i.found);
  const missing = items.filter((i) => !i.found);
  return {
    guideline: name,
    items,
    found,
    missing,
    share: items.length ? Math.round((found.length / items.length) * 100) : 0,
  };
}

/** What the model is asked, and nothing more. */
export function checklistPrompt(name, split) {
  const { found, missing } = split;
  const quoted = found.map((i) => `${i.n}. ${i.text} — the text says: "${i.where}"`).join('\n');
  const absent = missing.map((i) => `${i.n}. ${i.text}`).join('\n');
  return `Check this manuscript against the ${name} reporting guideline.

Some items were already found in the text by rule; their quotes are given. For those, judge the quote itself: the words being present is not the same as the item being met. For the rest, say whether the item is reported and quote the words if it is.

Answer one line per item, in exactly this form and nothing else:
<item>. adequate — "the quote" | <item>. partial — "the quote" — missing: what the sentence does not say | <item>. missing — where it belongs

Items found by rule (judge the quote: adequate, or partial with what is missing):
${quoted || '(none found by rule)'}

Items not found by rule (say missing, or adequate with the words you find):
${absent || '(none)'}

End with the five most important gaps to fix before submission.`;
}

const VERDICT_LINE = /^\s*(\d+[a-z]?)\s*[.):-]?\s*(adequate|partial|missing|unclear)\b\s*[—:-]*\s*([^\n]*)$/i;

/** The model's answer, item by item, without trusting anything it did not say. */
export function parseVerdicts(modelText) {
  const out = {};
  for (const line of String(modelText || '').split('\n')) {
    const m = line.match(VERDICT_LINE);
    if (m) out[m[1].toLowerCase()] = { verdict: m[2].toLowerCase(), said: m[3].trim() };
  }
  return out;
}

/**
 * Fold the model's lines onto the rules' items, keeping who decided each and
 * which model. An item the model did not address keeps the rules' answer.
 */
export function checklistMerge(split, modelText, model = '') {
  const said = parseVerdicts(modelText);
  return split.items.map((it) => {
    const s = said[String(it.n).toLowerCase()];
    if (s) {
      return {
        ...it,
        found: s.verdict !== 'missing',
        verdict: s.verdict === 'adequate' ? 'adequate' : s.verdict === 'partial' ? 'partial' : 'missing',
        decidedBy: 'model',
        model,
        evidence: it.found ? it.where : s.said,
        modelSaid: s.said,
      };
    }
    return {
      ...it,
      verdict: it.found ? 'found' : 'missing',
      decidedBy: 'rules',
      model: '',
      evidence: it.found ? it.where : '',
      modelSaid: '',
    };
  });
}

const MARKS = { adequate: '✓', found: '✓', partial: '~', missing: '✗', unclear: '?' };

/** One line for the screen, saying who decided it, and which model if one did. */
export function checklistLine(it, L = (en) => en) {
  const mark = MARKS[it.verdict] || '?';
  const who = it.decidedBy === 'model'
    ? L(`judged by ${it.model || 'the model'}`, `حكم ${it.model || 'النموذج'}`)
    : L('found in the text', 'موجود في النص');
  const partial = it.verdict === 'partial'
    ? L(' — found, but the sentence does not say what the item asks', ' — موجود، لكن الجملة لا تقول ما يطلبه البند')
    : '';
  const evidence = it.evidence ? `: "${it.evidence}"` : '';
  return `${mark} ${it.n}. ${it.text} — ${who}${partial}${evidence}`;
}
