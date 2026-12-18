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

// The wording of one item. runChecklist gives it as `en`; older callers passed
// `text`. Reading only `text` put the word "undefined" in the prompt and on the
// screen, so both are accepted here and one function decides it.
export const itemText = (item) => String(item?.en || item?.text || '');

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
  const quoted = found.map((i) => `${i.n}. ${itemText(i)} — the text says: "${i.where}"`).join('\n');
  const absent = missing.map((i) => `${i.n}. ${itemText(i)}`).join('\n');
  return `Check this manuscript against the ${name} reporting guideline.

Some items were already found in the text by rule; their quotes are given. For those, judge the quote itself: the words being present is not the same as the item being met. For the rest, say whether the item is reported and quote the words if it is.

Answer one line per item, in exactly this form and nothing else:
<item>. adequate — "the quote" | <item>. partial — "the quote" — missing: what the sentence does not say | <item>. missing — where it belongs

Items found by rule (judge the quote: adequate, or partial missing: <element>):
A partial line MUST end with the element the item's own wording asks for and the
sentence lacks, written as "partial missing: <element>". A partial line without
that element is not accepted and is read as unclear.
${quoted || '(none found by rule)'}

Items not found by rule (say missing, or adequate with the words you find):
${absent || '(none)'}

End with the five most important gaps to fix before submission.`;
}

const VERDICT_LINE = /^\s*(\d+[a-z]?)\s*[.):-]?\s*(adequate|partial|missing|unclear)\b\s*[—:-]*\s*([^\n]*)$/i;
// "partial missing: <element>" is the only accepted shape of a partial line.
const MISSING_ELEMENT = /\bmissing\s*[:\-–—]\s*(.+)$/i;

/** The model's answer, item by item, without trusting anything it did not say. */
export function parseVerdicts(modelText) {
  const out = {};
  for (const line of String(modelText || '').split('\n')) {
    const m = line.match(VERDICT_LINE);
    if (!m) continue;
    const said = m[3].trim();
    const element = (said.match(MISSING_ELEMENT) || [])[1] || '';
    out[m[1].toLowerCase()] = { verdict: m[2].toLowerCase(), said, element: element.trim() };
  }
  return out;
}

const STOP = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'must', 'should', 'from', 'your', 'will', 'have', 'not', 'are', 'all', 'any', 'its', 'their', 'which', 'when', 'more', 'than', 'into', 'each', 'also', 'was', 'were', 'been', 'says', 'sentence', 'does', 'what', 'asks', 'item', 'found', 'but']);
const contentWords = (text) => [...new Set(String(text || '').toLowerCase().match(/[a-z][a-z-]{3,}/g) || [])].filter((w) => !STOP.has(w));

/**
 * A partial verdict must name an element of the item's own wording. An opinion
 * with no element ("the sentence does not say what the item asks") is not
 * accepted: it says nothing a writer can act on (owner, 19 Dec 2026).
 */
export function partialElementOk(item, element) {
  const asked = contentWords(itemText(item));
  const named = contentWords(element);
  if (!named.length) return false;
  const shared = named.filter((w) => asked.includes(w));
  return shared.length > 0;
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
      // "present but insufficient" is only accepted with the element the item's
      // own wording asks for; without it the line is unclear, and says why.
      const partialRejected = s.verdict === 'partial' && !partialElementOk(it, s.element);
      const verdict = partialRejected
        ? 'unclear'
        : s.verdict === 'adequate' ? 'adequate' : s.verdict === 'partial' ? 'partial' : 'missing';
      return {
        ...it,
        found: s.verdict !== 'missing',
        verdict,
        decidedBy: 'model',
        model,
        element: s.element || '',
        rejected: partialRejected ? 'partial-without-element' : '',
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
    ? L(` — found, but the sentence does not say what the item asks: missing ${it.element}`,
      ` — موجود، لكن الجملة لا تقول ما يطلبه البند: ناقص ${it.element}`)
    : it.verdict === 'unclear' && it.rejected === 'partial-without-element'
      ? L(' — unclear: the judgement named no element of the item, so it was not accepted',
        ' — غير واضح: الحكم لم يسمِّ عنصرًا من البند، فلم يُقبل')
      : '';
  const evidence = it.evidence ? `: "${it.evidence}"` : '';
  return `${mark} ${it.n}. ${itemText(it)} — ${who}${partial}${evidence}`;
}


/**
 * The state of one item, as a word a run can be compared on. Two runs over the
 * same text and the same item must produce the same word: a state that flips is
 * a defect in the judgement, not a difference of opinion (owner, 19 Dec 2026).
 */
export const stateOf = (it) => String(it?.verdict || 'unclear');

/** Every item's state, keyed by item number, ready to compare with the next run. */
export const stateMap = (items = []) => Object.fromEntries(items.map((it) => [String(it.n), stateOf(it)]));

/**
 * Which items changed state between two runs of the same text. `flips` is what
 * the decision log shows: a flip on the same text is the instability to fix.
 */
export function stabilityOf(previous = {}, current = {}) {
  const flips = [];
  for (const [n, state] of Object.entries(current || {})) {
    if (previous && previous[n] && previous[n] !== state) flips.push({ n, from: previous[n], to: state });
  }
  return { stable: flips.length === 0, flips };
}
