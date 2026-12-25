// Editing assistant: language edits only. The AI proposes changes; the app keeps
// only those that quote the text exactly and keep every number and citation the
// same (none added, none dropped). The user accepts each change one by one.

import { neverSuggest } from './suggestguard.js';

export function editPrompt(text) {
  return 'You are a careful academic copy editor for a medical thesis written in English by a non-native writer. '
    + 'Edit ONLY for grammar, spelling, punctuation, clarity, concision and formal academic tone. Keep the meaning exactly. '
    + 'Never add or remove a fact, number, unit, claim, reference or citation, and never change a citation marker such as [3] or (Ahmed, 2020). '
    + 'Do not rewrite to sound different or to avoid detection; edit only what is wrong or unclear.\n\n'
    + 'Return one line per change, at most 25 lines, exactly in this form:\n'
    + 'ORIGINAL >>> EDITED >>> REASON\n'
    + 'ORIGINAL must be copied exactly, character for character, from the text (a sentence or a short phrase). REASON is under 8 words. '
    + 'If nothing needs editing, return NONE.\n\nTEXT:\n' + String(text).slice(0, 12000);
}

const NUMS = (s) => (String(s).match(/\d+(?:[.,]\d+)*/g) || []).sort().join('|');
const CITES = (s) => (String(s).match(/\[[\d,\s–-]+\]|\([A-Z][^()]{0,60}?\d{4}[a-z]?\)/g) || []).map((c) => c.replace(/\s+/g, '')).sort().join('|');

/** The AI's reply → { ok: [{ id, from, to, why }], dropped: [{ from, to, why: reason it was dropped }] } */
export function parseEdits(reply = '', text = '') {
  const ok = [];
  const dropped = [];
  const seen = new Set();
  for (const raw of String(reply).split('\n')) {
    const parts = raw.split('>>>').map((x) => x.trim().replace(/^["“]|["”]$/g, ''));
    if (parts.length < 2) continue;
    const [from, to, why = ''] = parts;
    if (!from || !to || from === to || seen.has(from)) continue;
    seen.add(from);
    if (!text.includes(from)) { dropped.push({ from, to, why: 'not found in your text' }); continue; }
    if (NUMS(from) !== NUMS(to)) { dropped.push({ from, to, why: 'it changed a number' }); continue; }
    if (CITES(from) !== CITES(to)) { dropped.push({ from, to, why: 'it changed a citation' }); continue; }
    if (neverSuggest(from, to, text)) { dropped.push({ from, to, why: 'it stated something your text does not say, or took a caution away' }); continue; }
    if (to.length > from.length * 1.6 + 20) { dropped.push({ from, to, why: 'it added too much new wording' }); continue; }
    ok.push({ id: `e${ok.length + 1}`, from, to, why });
  }
  return { ok, dropped };
}

/** Apply one accepted edit to the text (first exact match only). */
export function applyEdit(text, edit) {
  const i = String(text).indexOf(edit.from);
  return i < 0 ? text : text.slice(0, i) + edit.to + text.slice(i + edit.from.length);
}
