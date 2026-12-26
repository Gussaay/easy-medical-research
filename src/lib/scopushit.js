// Whether the journal of a reference is one Scopus stopped indexing. Apart from the screen, so the
// check of the document can run away from it (checkworker.js). Pure.
import { findJournal } from './scopus.js';
import { guessParts } from './refs.js';

/** The journal of one reference, from the published record when it is the same paper. */
export function refJournal(r) {
  const rec = r.record;
  const same = rec && (r.state === 'verified' || r.state === 'partially-verified' || rec.titleMatched);
  return {
    issns: same ? rec.issns || [] : [],
    title: (same && rec.journal) || guessParts(r.raw).journal,
  };
}

export const scopusHit = (index, r) => (index ? findJournal(index, refJournal(r)) : null);
