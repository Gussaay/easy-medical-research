// The accepted proposal is always proposal.sections + proposal.guideParts.
// Pending text lives only as a tracked suggestion tied to an exact source section,
// and never silently replaces a generated section or an imported original.
import { templateOf, retainedProposalSections } from './proposalchain.js';

export function proposalSections(proposal) {
  if (!proposal) return [];
  return [
    ...templateOf(proposal).sections.filter(s => s.id !== 'title').map(s => ({ id: s.id, key: `section:${s.id}`, label: s.name, text: String(proposal.sections?.[s.id] || ''), guide: false })),
    ...retainedProposalSections(proposal).map(s=>({id:s.id,key:`section:${s.id}`,label:`Retained earlier section — ${s.name} (not in current export)`,text:String(s.text),guide:false,retained:true})),
    ...(proposal.guideParts || []).filter(x => x?.id).map(s => ({ id: s.id, key: `guide:${s.id}`, label: s.name, text: String(s.text || ''), guide: true })),
  ];
}
export const sectionOf = (p, key) => proposalSections(p).find(x => x.key === key) || null;
export function proposalSuggestion(p, key) {
  const section = sectionOf(p, key);
  const review = p?.sectionReviews?.[key];
  return section && review ? { ...review, stale: review.base !== section.text } : null;
}
export const proposalSuggestionCount = p => proposalSections(p).filter(x => p.sectionReviews?.[x.key]).length;

export function prepareSectionSuggestion(p, key, { base, expected = null, draft, by = 'You', now = Date.now() }) {
  const section = sectionOf(p, key);
  if (!section || section.text !== base) throw Error('This section has changed. Keep your draft and compare it with the current wording.');
  const found = p.sectionReviews?.[key] || null;
  if (JSON.stringify(found) !== JSON.stringify(expected)) throw Error('A newer suggestion exists for this section. Review it before making another change.');
  const reviews = { ...(p.sectionReviews || {}) };
  if (String(draft) === base) delete reviews[key];
  else reviews[key] = { base, draft: String(draft), by, at: now };
  return { ...p, sectionReviews: reviews };
}

export function decideSectionSuggestion(p, key, expected, accept) {
  const section = sectionOf(p, key);
  const found = p.sectionReviews?.[key];
  if (!section || !found || JSON.stringify(found) !== JSON.stringify(expected)) throw Error('This suggestion changed since you opened it. Review the latest wording.');
  if (accept && found.base !== section.text) throw Error('The section changed after this suggestion was created. It cannot be accepted automatically.');
  if (accept && !found.draft.trim()) throw Error('An empty section cannot replace the proposal wording here. Update its requirements first.');
  const reviews = { ...(p.sectionReviews || {}) };
  delete reviews[key];
  if (!accept) return { ...p, sectionReviews: reviews };
  // The same section source used by fullProposal(), criteria, exports and the
  // rest of the proposal; no new manuscript or duplicate project is made.
  if (section.guide) return { ...p, sectionReviews: reviews, guideParts: p.guideParts.map(x => x.id === section.id ? { ...x, text: found.draft } : x) };
  return { ...p, sectionReviews: reviews, sections: { ...p.sections, [section.id]: found.draft } };
}

// A stable section anchor for the passwordless reviewer: a whole section is
// one editable block so repeated paragraphs cannot accidentally match after
// insertion/reordering. The heading is shown in the shared snapshot but its
// identity is structural, never renamed by an edit to the section's body.
const reviewId = s => 'sec-' + Array.from(new TextEncoder().encode(s.key)).map(b => b.toString(16).padStart(2,'0')).join('');
const headerOf = s => s.label + '\n\n';
export function proposalReviewDoc(p) {
  return { paras: proposalSections(p).filter(s => !s.retained && s.text.trim()).map(s => ({ id: reviewId(s), o: headerOf(s) + s.text })) };
}
export function applyProposalFeedback(p, feedback, status) {
  const section = proposalSections(p).find(s => reviewId(s) === feedback.paragraphId);
  if (!section || section.retained || feedback.kind !== 'edit' || !['accepted','imported'].includes(status)) throw Error('That proposal section is no longer editable.');
  const prefix = headerOf(section);
  if (!feedback.base.startsWith(prefix) || !feedback.replacement.startsWith(prefix)) throw Error('The heading was changed. Review the section title manually before applying this suggestion.');
  const base = feedback.base.slice(prefix.length);
  const draft = feedback.replacement.slice(prefix.length);
  const by = 'Reviewer (self-declared): ' + feedback.name;
  const pending = p.sectionReviews?.[section.key] || null;
  if (!pending && section.text === draft && status === 'accepted') return p;
  if (pending) {
    if (pending.base !== base || pending.draft !== draft || pending.by !== by) throw Error('Another pending change exists in this section. Resolve it first.');
    return status === 'accepted' ? decideSectionSuggestion(p, section.key, pending, true) : p;
  }
  const prepared = prepareSectionSuggestion(p, section.key, { base, expected: null, draft, by });
  return status === 'accepted' ? decideSectionSuggestion(prepared, section.key, prepared.sectionReviews[section.key], true) : prepared;
}
