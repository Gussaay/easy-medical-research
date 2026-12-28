// Editing assistant: language edits only. The AI proposes changes; the app keeps
// only those that quote the text exactly and keep every number and citation the
// same (none added, none dropped). The user accepts each change one by one.

import { neverSuggest } from './suggestguard.js';
import { pieces, safeRewrite } from './textEngine.js';

export function editPrompt(text) {
  return 'You are a careful academic copy editor for a medical thesis written in English by a non-native writer. '
    + 'Edit ONLY for grammar, spelling, punctuation, clarity, concision and formal academic tone. Keep the meaning exactly. '
    + 'Never add or remove a fact, number, unit, claim, reference or citation, and never change a citation marker such as [3] or (Ahmed, 2020). '
    + 'Do not rewrite to sound different or to avoid detection; edit only what is wrong or unclear.\n\n'
    + 'Return one line per change, at most 25 lines, exactly in this form:\n'
    + 'ORIGINAL >>> EDITED >>> REASON\n'
    + 'ORIGINAL must be copied exactly, character for character, from the text (a sentence or a short phrase). REASON is under 8 words. '
    + 'If nothing needs editing, return NONE.\n\nTEXT:\n' + String(text);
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
    if (!uniqueMatch(text, from)) { dropped.push({ from, to, why: 'not uniquely found in your text' }); continue; }
    if (NUMS(from) !== NUMS(to)) { dropped.push({ from, to, why: 'it changed a number' }); continue; }
    if (CITES(from) !== CITES(to)) { dropped.push({ from, to, why: 'it changed a citation' }); continue; }
    if (!safeRewrite(from, to) || neverSuggest(from, to, text)) { dropped.push({ from, to, why: 'it stated something your text does not say, or took a caution away' }); continue; }
    if (to.length > from.length * 1.6 + 20) { dropped.push({ from, to, why: 'it added too much new wording' }); continue; }
    ok.push({ id: `e${ok.length + 1}`, from, to, why });
  }
  return { ok, dropped };
}

// An accepted change must identify one exact passage in the current chapter.
const uniqueMatch = (text, from) => {
  if (!from) return false;
  const source = String(text);
  const at = source.indexOf(from);
  return at >= 0 && source.indexOf(from, at+from.length) < 0;
};

/** Review every bounded piece; oversized paragraphs are explicitly reported,
 * not silently cut. A stopped run never applies any text. */
export async function collectEdits(text, {call, onProgress = () => {}, size = 6000} = {}) {
  const source = String(text || '');
  const chunks = pieces(source, size);
  const ok = [], dropped = [], seen = new Set();
  let skipped = 0, reviewed = 0;
  for (let i=0;i<chunks.length;i++) {
    const part = chunks[i];
    onProgress(i+1,chunks.length);
    if (!part.trim()) continue;
    if (part.length > size) { skipped++; continue; }
    const reply = await call(editPrompt(part));
    reviewed++;
    const parsed = parseEdits(/^\s*NONE\s*$/i.test(reply) ? '' : reply, part);
    dropped.push(...parsed.dropped);
    for (const edit of parsed.ok) {
      if (seen.has(edit.from)) continue;
      seen.add(edit.from);
      if (!uniqueMatch(source,edit.from)) { dropped.push({...edit,why:'passage occurs in more than one location'}); continue; }
      ok.push({...edit,id:'e'+(ok.length+1)});
    }
  }
  return {ok,dropped,reviewed,skipped};
}

/** Apply/reverse one accepted change only if the exact passage remains unique. */
export function applyEdit(text, edit, { undo = false } = {}) {
  const from = undo ? edit.to : edit.from, to = undo ? edit.from : edit.to;
  if (!uniqueMatch(text,from)) return text;
  if (!undo && (!safeRewrite(from,to) || neverSuggest(from,to,text))) return text;
  const i = String(text).indexOf(from);
  return text.slice(0,i)+to+text.slice(i+from.length);
}
