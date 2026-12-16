// Free legal copies for many papers at once (waiting list, Dec 2026: "bulk
// open-access PDFs"). Uses the same lookup as one paper's "Free PDF?" button:
// OpenAlex's best open location, then Europe PMC. Only legal open copies are
// listed; a paper with none is said to have none, never routed elsewhere.

import { openCopyOf } from './sources.js';

export const pmcLink = (pmcid = '') => (pmcid ? `https://europepmc.org/article/PMC/${String(pmcid).replace(/^PMC/i, '')}` : '');

/** One paper's result: status pdf | page | pmc | none | skip, with the link to open. */
export function copyStatus(paper, found) {
  if (!paper.doi && !paper.pmid) return { status: 'skip', url: '' };
  if (!found) return { status: 'none', url: '' };
  if (found.pdf) return { status: 'pdf', url: found.pdf };
  if (found.pmcid) return { status: 'pmc', url: pmcLink(found.pmcid) };
  if (found.page) return { status: 'page', url: found.page };
  return { status: 'none', url: '' };
}

/**
 * Looks up free copies for the papers, three at a time, up to `limit`.
 * Papers that already have a free PDF are reported without a new lookup.
 */
export async function findOpenCopies(papers, { limit = 60, lookup = openCopyOf, onProgress = () => {} } = {}) {
  const list = papers.slice(0, limit);
  const out = new Array(list.length);
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < list.length) {
      const i = next; next += 1;
      const paper = list[i];
      let result;
      if (paper.oaPdf) result = { status: 'pdf', url: paper.oaPdf };
      else if (!paper.doi && !paper.pmid) result = copyStatus(paper, null);
      else {
        let found = null;
        try { found = await lookup(paper); } catch { found = null; }
        result = copyStatus(paper, found);
      }
      out[i] = { id: paper.id, title: paper.title, ...result };
      done += 1;
      onProgress(done, list.length);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return { results: out, skipped: Math.max(0, papers.length - list.length) };
}

/** Counts by status, for the summary line. */
export function copyCounts(results = []) {
  const c = { pdf: 0, pmc: 0, page: 0, none: 0, skip: 0 };
  for (const r of results) c[r.status] = (c[r.status] || 0) + 1;
  return c;
}

export function copySummary(results = [], ar = false) {
  const c = copyCounts(results);
  const free = c.pdf + c.pmc + c.page;
  if (ar) {
    return `نسخة مجانية قانونية لـ ${free} من ${results.length}: ‏${c.pdf} ملف PDF، ‏${c.pmc} في Europe PMC، ‏${c.page} صفحة مفتوحة. ‏${c.none} بلا نسخة مجانية${c.skip ? `، و${c.skip} بلا DOI أو PMID` : ''}.`;
  }
  return `Free legal copy for ${free} of ${results.length}: ${c.pdf} PDF${c.pdf === 1 ? '' : 's'}, ${c.pmc} in Europe PMC, ${c.page} open page${c.page === 1 ? '' : 's'}. ${c.none} with no free copy${c.skip ? `, ${c.skip} without a DOI or PMID` : ''}.`;
}

/** The links as plain text, one per line, to paste into a download manager or a note. */
export function copyLinks(results = []) {
  return results.filter((r) => r.url).map((r) => `${r.title}\n${r.url}`).join('\n\n');
}
