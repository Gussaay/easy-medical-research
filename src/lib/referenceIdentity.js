// Identity of a source in a reference list. Never equate missing identifiers.
export const titleKey = (value) => String(value ?? '').normalize('NFKC')
  .toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim();

export const doiKey = (value) => String(value ?? '').trim().toLowerCase()
  .replace(/^doi:\s*/i, '').replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
  .replace(/[.,;]+$/, '').trim();

export function paperKey(paper) {
  const doi = doiKey(paper?.doi);
  const title = titleKey(paper?.title);
  return doi ? `doi:${doi}` : title ? `title:${title}` : '';
}

/** Prefer an exact DOI. When only one DOI exists, use a whole, sufficiently
 * distinctive title (not a prefix or punctuation-only match). */
export function referenceMatchesPaper(ref, paper) {
  const a = doiKey(ref?.doi);
  const b = doiKey(paper?.doi);
  if (a && b) return a === b;
  const title = titleKey(paper?.title);
  const raw = titleKey(ref?.raw);
  if (!title || !raw) return false;
  return raw === title || ((title.length >= 25 || (title.length >= 15 && title.split(' ').length >= 3)) && ` ${raw} `.includes(` ${title} `));
}

/** The exact bibliographic line, independent of list position or case/spacing.
 * Unlike a DOI/title identity this also protects a verdict on the draft's
 * actual authors, year and pages from being applied to altered wording. */
export const referenceTextKey = (value) => String(value ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
