// Every number names where it came from (Musa's package, C1: "the required label
// on every number"). Citation counts and journal metrics differ between Google
// Scholar, Scopus, Web of Science, OpenAlex, Semantic Scholar, Crossref and
// Europe PMC, because each counts a different set of documents.

const NAMES = [
  [/semantic\s*scholar/i, 'Semantic Scholar'],
  [/openalex/i, 'OpenAlex'],
  [/crossref/i, 'Crossref'],
  [/europe\s*pmc/i, 'Europe PMC'],
  [/pubmed/i, 'PubMed'],
  [/scopus/i, 'Scopus'],
  [/web of science|\bwos\b/i, 'Web of Science'],
  [/google\s*scholar/i, 'Google Scholar'],
];

/** The plain name of a source, or '' when it is not one that counts citations. */
export function sourceName(text = '') {
  const hit = NAMES.find(([re]) => re.test(String(text)));
  return hit ? hit[1] : '';
}

/** Where a paper's citation count came from: the source that gave the count kept after merging. */
export function citedFrom(paper = {}) {
  return sourceName(paper.citationsFrom || paper.source || '');
}

/** "cited 12× (OpenAlex)", or null when there is no count. */
export function citedText(paper = {}) {
  if (paper.citations == null) return null;
  const from = citedFrom(paper);
  return `cited ${paper.citations}×${from ? ` (${from})` : ''}`;
}

export const METRICS_DIFFER = 'Counts differ between Google Scholar, Scopus, Web of Science and OpenAlex, because each indexes different journals and documents. Quote the source with the number.';
