// One intake path for full research text. Never analyse the full paper and
// save only a prefix. Every write is bound to the project that was selected.
import { analyseManuscript } from './manuscript.js';
import { figuresKey } from './figures.js';
import { dropDoc, ensureDoc, getManuscriptText, keepDraft, textKey } from './manudoc.js';
import { getStore, setStore, writeSafe } from './store.js';

export function prepareManuscript(text, name, L = en => en) {
  const clean = String(text || '').trim();
  if (clean.split(/\s+/).length < 80) throw Error(L('That is too short to review. Upload the whole document.', 'النص قصير جدًا للمراجعة. ارفع المستند كاملًا.'));
  return { text: clean, analysis: analyseManuscript(clean, {name}) };
}
const ownerNow = () => getStore('account', null)?.uid || '';
export function intakeScope(projectId) {
  const live = (getStore('projects', []) || []).find(p=>p?.id===projectId);
  if (!live) throw Error('This project is no longer available.');
  return { projectId, owner: ownerNow(), uploadedAt: live.manuscript?.at || 0 };
}
export function checkIntakeScope(scope) {
  const live = (getStore('projects',[]) || []).find(p=>p?.id===scope.projectId);
  if (!live || ownerNow()!==scope.owner || (live.manuscript?.at || 0)!==scope.uploadedAt) {
    throw Error('The project or account changed while reading the file. Nothing was replaced.');
  }
  return live;
}
/** Replace only after all text is prepared; old drafts stay recoverable. */
export function installManuscript(scope, prepared, figures = {}) {
  checkIntakeScope(scope);
  setStore(textKey(scope.projectId), prepared.text);
  setStore(figuresKey(scope.projectId), figures || {});
  dropDoc(scope.projectId);
}
export async function retainPreviousManuscript(scope) {
  checkIntakeScope(scope);
  const text = getManuscriptText(scope.projectId);
  if (!text) return;
  const draft = await keepDraft(scope.projectId, 'Before replacing uploaded document', text);
  checkIntakeScope(scope);
  if (!draft) throw Error('Could not retain the previous manuscript. Nothing was replaced.');
  await writeSafe();
  checkIntakeScope(scope);
  if (getStore('saveTrouble',null)) throw Error('The device could not save the previous draft. Download a backup before replacing the document.');
}
