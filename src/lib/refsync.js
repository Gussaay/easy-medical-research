// The paper's saved reference list and its checks, read again from the document after the list
// was reordered, shortened or added to, so every verdict stays with its own reference.
import { parseReferenceList, titleFit } from './verifier.js';
import { splitSections } from './manuscript.js';
import { docText } from './tracked.js';

const key = (raw) => String(raw || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 110);

/** The reference list as the document has it now, in the shape the saved analysis keeps. */
export function referencesOf(doc) {
  const text = splitSections(docText(doc)).references || '';
  return parseReferenceList(text).filter((r) => r.raw.length > 20)
    .map(({ number, raw, doi, year, pages }) => ({ number, raw: raw.slice(0, 600), doi, year, pages }));
}

/** The checks of the old list, placed beside the same references of the new one; null where there is none. */
export function carryChecks(oldRefs = [], oldChecks = [], newRefs = []) {
  const free = new Set(oldRefs.map((_, i) => i).filter((i) => oldChecks?.[i]?.state));
  const take = (test) => { for (const i of free) if (test(oldRefs[i], i)) { free.delete(i); return oldChecks[i]; } return null; };
  const out = newRefs.map((r) => take((o) => key(o.raw) === key(r.raw)));
  return newRefs.map((r, i) => out[i]
    || take((o) => Boolean(r.doi) && r.doi === o.doi)
    || take((o) => titleFit(o.raw, r.raw, r.raw) >= 0.9));
}
