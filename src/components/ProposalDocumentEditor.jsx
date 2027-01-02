import { useMemo, useState } from 'react';
import { Check, Eye, FileText, List, Pencil, X } from 'lucide-react';
import { Sheet } from './ui.jsx';
import DocView from './DocView.jsx';
import { getStore, useStore, writeSafe } from '../lib/store.js';
import { fullProposal, settle } from '../lib/proposalchain.js';
import { wordDiff } from '../lib/tracked.js';
import ReviewLinks from './review/ReviewLinks.jsx';
import { proposalSections, proposalSuggestion, proposalSuggestionCount, prepareSectionSuggestion, decideSectionSuggestion, proposalReviewDoc, applyProposalFeedback } from '../lib/proposalDocumentEditor.js';

const pageClass = 'min-w-0 max-w-[816px] mx-auto bg-white px-4 pb-12 pt-4 text-[#1b1b1b] sm:px-[72px] sm:py-[60px] sm:shadow-[0_1px_4px_rgba(0,0,0,.18)]';

/** Proposal-specific adapter into the same page-and-changes pattern as the manuscript
 * editor. Its accepted text is the existing canonical section, not a new manuscript.
 * Pending edits are explicit, survive closing/reopening, and are excluded from clean exports. */
export default function ProposalDocumentEditor({ proposal, project, papers = [], change, L = en => en }) {
  const [account] = useStore('account', null);
  const [open, setOpen] = useState(false);
  const [showOutline, setShowOutline] = useState(false);
  const [preview, setPreview] = useState(false);
  const [picked, setPicked] = useState('');
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');
  const sections = useMemo(() => proposalSections(proposal), [proposal]);
  const section = sections.find(x => x.key === picked) || sections[0];
  const suggestion = section ? proposalSuggestion(proposal, section.key) : null;
  const rawSuggestion = section && proposal.sectionReviews?.[section.key];
  const count = proposalSuggestionCount(proposal);
  const scopedAction = (fn) => {
    setError('');
    try {
      change((current, mine) => {
        if (current.id !== proposal.id || current.projectId !== proposal.projectId) throw Error('The proposal changed. Nothing was replaced.');
        return settle(fn(current), mine);
      });
      return true;
    } catch (e) { setError(e.message || String(e)); return false; }
  };
  const saveEdit = () => {
    if (!editing) return;
    const saved = scopedAction(current => prepareSectionSuggestion(current, editing.key, {
      base: editing.base, expected: editing.expected, draft: editing.draft, by: account?.name || 'You',
    }));
    if (saved) setEditing(null);
  };
  const pick = (key) => { setPicked(key); setShowOutline(false); setPreview(false); setError(''); };
  const decide = (accept) => { scopedAction(current => decideSectionSuggestion(current, section.key, rawSuggestion, accept)); };
  const visibleProposal = () => {
    const current = (getStore('proposals',[]) || []).find(x => x.id === proposal.id && x.projectId === project?.id);
    if (!current) throw Error('The current proposal is no longer available.');
    return current;
  };
  const applyReview = async (feedback, status) => {
    visibleProposal();
    change((current,mine) => {
      if (current.id !== proposal.id || current.projectId !== project?.id) throw Error('The current proposal is no longer available.');
      return settle(applyProposalFeedback(current, feedback, status), mine);
    });
    await writeSafe();
    if (getStore('saveTrouble', null)) throw Error('The device could not confirm saving the edit. Review your current text before retrying.');
  };
  const confirmClose = () => {
    if (editing && editing.draft !== (editing.expected?.draft ?? editing.base) && !window.confirm(L('Close without saving this typed suggestion?','إغلاق دون حفظ هذا الاقتراح؟'))) return;
    setOpen(false); setEditing(null);
  };
  if (!section) return null;
  return <section data-proposal-document-editor>
    <button type="button" className="btn-primary w-full min-h-[48px] justify-center text-[15px]" onClick={() => { setOpen(true); setPreview(false); setError(''); }}><FileText size={18} aria-hidden="true" />{L('Open proposal editor','افتح محرر المقترح')}{count > 0 && <span className="rounded-full bg-white/20 px-2 py-0.5 text-[12px]">{count} {L('changes','تعديلات')}</span>}</button>
    <Sheet open={open} onClose={confirmClose} title={L('Your document','مستندك')} size="full" actions={<span className="muted text-[12px]">{L('Proposal','المقترح')}</span>}>
      <div className="min-h-[60vh] bg-slate-100 dark:bg-slate-900">
        <div className="sticky top-0 z-10 flex flex-wrap items-center gap-1 border-b border-slate-300 bg-slate-100 px-2 py-1.5 text-slate-800">
          <button type="button" className="btn-soft min-h-[44px] px-3" disabled={Boolean(editing)} onClick={() => setShowOutline(!showOutline)} aria-expanded={showOutline}><List size={17} />{L('Sections','الأقسام')}</button>
          <button type="button" className="btn-soft min-h-[44px] px-3" disabled={Boolean(editing)} onClick={() => {setPreview(!preview);setShowOutline(false);}}><Eye size={17}/>{preview ? L('Edit sections','تحرير الأقسام') : L('Read full proposal','اقرأ المقترح الكامل')}</button>
          {project?.id && !editing && <ReviewLinks projectId={project.id} documentKey={`proposal:${proposal.id}`} title={proposal.title || 'Research proposal'} getCurrent={() => proposalReviewDoc(visibleProposal())} applyFeedback={applyReview} L={L} />}
          <span className="text-[12px] ms-auto px-2">{count} {L('pending changes','تعديلات معلّقة')}</span>
        </div>
        {showOutline && <nav aria-label={L('Sections','الأقسام')} className="divide-y divide-line border-b border-line bg-white text-slate-800 max-h-[55vh] overflow-auto">
          {sections.map(x => <button type="button" key={x.key} className="flex min-h-[44px] w-full items-center justify-between px-3 text-start text-[14px]" onClick={() => pick(x.key)}><span>{x.label}</span>{proposal.sectionReviews?.[x.key] && <span className="rounded-full bg-amber-100 px-2 text-[12px]">{L('Change','تعديل')}</span>}</button>)}
        </nav>}
        {preview ? <div className={pageClass}><DocView text={fullProposal(proposal, [], { papers })} label={L('Accepted proposal','المقترح المقبول')} page /></div> :
          <div className={pageClass}>
            <p className="text-[12px] text-slate-500">{sections.indexOf(section) + 1} / {sections.length}</p>
            <h2 className="mt-2 mb-4 border-b border-slate-200 pb-3 text-[19px] font-bold">{section.label}</h2>
            {error && <p role="alert" className="mb-3 rounded-lg bg-red-50 p-2 text-sm text-red-800">{error}</p>}
            {editing ? <div className="space-y-3">
              <p className="text-[13px] text-slate-600">{L('Your edit will be kept as a tracked change until you accept it.','سيُحفظ تعديلك كتعديل متتبّع حتى تقبله.')}</p>
              <textarea value={editing.draft} onChange={e => setEditing({ ...editing, draft: e.target.value })} aria-label={L('Edit section text','عدّل نص القسم')} dir="auto" rows={Math.min(20, Math.max(6, editing.draft.split('\n').length + 2))} className="w-full rounded-lg border border-slate-300 bg-white p-3 font-serif text-[16px] leading-[1.7] text-slate-900" />
              <div className="flex flex-wrap gap-2"><button type="button" className="btn-primary min-h-[44px] px-4" onClick={saveEdit}><Check size={16}/>{L('Save tracked change','احفظ التعديل المتتبّع')}</button><button type="button" className="btn-soft min-h-[44px] px-3" onClick={() => setEditing(null)}>{L('Cancel','إلغاء')}</button></div>
            </div> : suggestion && !suggestion.stale ? <div className="space-y-3">
              <div className="whitespace-pre-wrap font-serif text-[16px] leading-[1.7]" dir="auto">{wordDiff(suggestion.base, suggestion.draft).map(([op, value], i) => op === '+' ? <ins key={i} className="text-brand-700">{value}</ins> : op === '-' ? <del key={i} className="text-brand-700">{value}</del> : <span key={i}>{value}</span>)}</div>
              <div className="rounded-lg border border-line bg-slate-50 p-3"><p className="text-[13px] font-semibold">{suggestion.by || L('You','أنت')} · {L('Tracked change','تعديل متتبّع')}</p><p className="text-[12px] text-slate-600">{L('Accept to use the new wording in the proposal and its exports, or reject to keep the current text.','اقبل الصياغة الجديدة في المقترح وتنزيلاته أو ارفض للإبقاء على النص الحالي.')}</p>
                <div className="flex gap-2 pt-2"><button type="button" disabled={!suggestion.draft.trim()} className="btn-primary min-h-[44px] px-3" onClick={() => decide(true)}><Check size={16}/>{L('Accept','اقبل')}</button><button type="button" className="btn-soft min-h-[44px] px-3" onClick={() => decide(false)}><X size={16}/>{L('Reject','ارفض')}</button><button type="button" className="btn-ghost min-h-[44px] px-3" onClick={() => setEditing({ key: section.key, base: section.text, expected: rawSuggestion, draft: suggestion.draft })}>{L('Edit','حرّر')}</button></div>
              </div>
            </div> : <>
              <DocView page text={section.text || L('This section is empty.','هذا القسم فارغ.')} label={section.label} />
              {suggestion?.stale ? <div role="alert" className="my-3 rounded-lg bg-amber-50 p-3 text-[13px] text-amber-900"><p className="font-semibold">{L('The section changed since this suggestion. It will not overwrite the newer wording.','تغير القسم منذ هذا الاقتراح. لن يستبدل الصياغة الأحدث.')}</p><p className="my-2 whitespace-pre-wrap">{suggestion.draft}</p><div className="flex flex-wrap gap-2"><button type="button" className="btn-soft min-h-[44px] px-3" onClick={() => setEditing({ key: section.key, base: section.text, expected: rawSuggestion, draft: suggestion.draft })}>{L('Compare and edit draft','قارن وحرّر المسودة')}</button><button type="button" className="btn-ghost min-h-[44px] px-3" onClick={() => decide(false)}>{L('Discard old suggestion','تجاهل الاقتراح القديم')}</button></div></div>
                : <button type="button" className="btn-soft mt-3 min-h-[44px] px-4 text-[14px]" onClick={() => setEditing({ key: section.key, base: section.text, expected: null, draft: section.text })}><Pencil size={16}/>{L('Edit section','حرّر القسم')}</button>}
            </>}
            {!editing && <div className="mt-8 flex gap-2 justify-between"><button type="button" disabled={sections.indexOf(section) === 0} className="btn-ghost min-h-[44px] px-3" onClick={() => pick(sections[sections.indexOf(section)-1].key)}>{L('Previous section','القسم السابق')}</button><button type="button" disabled={sections.indexOf(section) === sections.length-1} className="btn-soft min-h-[44px] px-3" onClick={() => pick(sections[sections.indexOf(section)+1].key)}>{L('Next section','القسم التالي')}</button></div>}
          </div>}
      </div>
      <p className="muted p-3 text-[12px]">{L('Clean exports include accepted wording. Pending changes and possible conflicts stay here until reviewed.','تشمل التنزيلات النظيفة الصياغة المقبولة. تبقى التعديلات المعلقة هنا حتى تراجعها.')}</p>
    </Sheet>
  </section>;
}
