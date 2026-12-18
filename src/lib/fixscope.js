// Which text a set of readiness findings belongs to.
//
// The fix panel used to build its list from the project's document while the
// box on screen held something else, so a 103-word text in the box showed the
// paper's 93 findings and "Show the change" printed the paper. Then Apply wrote
// a fix from that list into the research document. A finding belongs to the
// exact text it was computed from, and to nothing else: these helpers say which
// text that is, and refuse a fix whose source is not the text in the editor.
// Pure and tested.

/** The text, with every run of whitespace treated as one space. */
export const squash = (t) => String(t || '').replace(/\s+/g, ' ').trim();

export const sameText = (a, b) => squash(a) === squash(b);

import { countWords as wordCount } from './wordcount.js';
export { wordCount };

/** A short, stable name for one exact text, so a list can say what it was made from. */
export function textKey(t) {
  const s = squash(t);
  let h = 0;
  for (let i = 0; i < s.length; i += 1) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
  return `${wordCount(s)}w-${(h >>> 0).toString(36)}`;
}

/**
 * Where the fixes for this list may go.
 *   mode 'document'  the document and the box hold the same text, so a fix is
 *                    written into the document as a tracked change
 *   mode 'box'       they differ (or there is no document): the findings are
 *                    the box's, and nothing is written into the document
 * Returns the two texts' word counts so the panel can say which is which.
 */
export function fixScope({ projectId = null, editorText = '', documentText = null } = {}) {
  const hasDoc = Boolean(projectId && typeof documentText === 'string' && documentText.length > 0);
  const belongsToDoc = hasDoc && sameText(documentText, editorText);
  return {
    mode: belongsToDoc ? 'document' : 'box',
    belongsToDoc,
    docDiffers: hasDoc && !belongsToDoc,
    key: textKey(editorText),
    words: wordCount(editorText),
    documentWords: hasDoc ? wordCount(documentText) : 0,
  };
}

/**
 * Is this finding still about the text in the editor? A finding is refused when
 * the editor's text is not the text the list was made from, or when the words
 * the fix would replace are no longer there.
 */
export function fixStillApplies({ editorText = '', listSource = '', item = null } = {}) {
  if (!sameText(editorText, listSource)) {
    return { ok: false, reason: 'The text in the box changed after these findings were made, so nothing was changed. Run the scan again and the fixes will match what is there now.' };
  }
  const before = String(item?.before || '');
  if (before && !String(editorText).includes(before)) {
    return { ok: false, reason: 'This finding was made from text that is no longer in the editor, so it was refused. Run the scan again.' };
  }
  return { ok: true, reason: '' };
}
