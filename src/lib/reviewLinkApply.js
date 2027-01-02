// Owner-side, explicit text-only snapshot and careful application of a suggestion.
// No backend guest access to the live research document exists.
import { accept, changed, editPara } from './tracked.js';

const current = p => p.t === undefined ? p.o : p.t;
export function reviewSnapshot(doc, title) {
  return { title: String(title || 'Research document'), paragraphs: (doc?.paras || [])
    .map(p => ({ id: p.id, text: current(p) })).filter(p => typeof p.text === 'string' && p.text.trim()) };
}
export function validatePreview(snapshot) {
  if (!snapshot.title.trim() || snapshot.title.length > 240) return 'Enter a title of up to 240 characters.';
  if (!snapshot.paragraphs.length) return 'Select at least one paragraph.';
  if (snapshot.paragraphs.length > 600 || new TextEncoder().encode(JSON.stringify(snapshot)).length > 350000) return 'The selection is too large. Select a smaller excerpt (up to 600 paragraphs and 350 KB).';
  if (snapshot.paragraphs.some(p=>p.text.length>12000)) return 'A selected paragraph is too long. Exclude it or split it in the editor first.';
  return '';
}
/** Do not overwrite a pending local edit or apply to another (similar-looking) paragraph.
 * This is intentionally stricter than approximate matching: the owner receives a conflict
 * and can edit the document manually rather than lose a later change.
 */
export function planReviewApply(doc, feedback, status) {
  if (!doc || !feedback || feedback.kind !== 'edit' || !['accepted','imported'].includes(status)) throw Error('That is not an editable suggestion.');
  const p = doc.paras.find(q=>q.id===feedback.paragraphId);
  if (!p) throw Error('The paragraph no longer exists. The document was not changed. Review it manually.');
  const by = `Reviewer (self-declared): ${feedback.name}`;
  if (current(p) === feedback.replacement) {
    // An identical current sentence is idempotent. A different pending track
    // may still need the author's attention; don't turn it into acceptance.
    if (changed(p) && p.by !== by) throw Error('Another pending change exists in this paragraph. Review it before applying the suggestion.');
    if (status === 'accepted' && changed(p)) return { doc: accept(doc,p.id), by, changed: true };
    return { doc, by, changed: false };
  }
  if (current(p) !== feedback.base || changed(p)) throw Error('Conflict: this paragraph has changed since the shared snapshot or has an unresolved tracked change. Your text was not replaced.');
  const edited = editPara(doc,p.id,feedback.replacement,{by,why:feedback.comment || 'Shared review suggestion'});
  return { doc: status === 'accepted' ? accept(edited,p.id) : edited, by, changed: true };
}
