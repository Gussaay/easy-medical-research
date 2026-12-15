// The child health library, search only (owner, 2026-12-15): the version that
// returns papers and passages ships now; the version that writes answers waits
// until the library holds the guidelines it is missing. While this is false the
// app never writes an answer, on the server or on the device: it shows the
// passages the library found, each under its paper, with the kind of source.
export const LIBRARY_ANSWERS_ON = false;

/**
 * Group what agentSearch returned by paper, in the order the papers first
 * appear in the results (no new ranking). Each paper keeps its passages.
 * found: { library, passages: [{ id, paperId, section, text, translate, sourceClass, effectiveDate, dateSource, ... }], papers: { [paperId]: paper } }
 */
export function groupBySource(found = {}) {
  const papers = found.papers || {};
  const out = [];
  const at = new Map();
  for (const p of found.passages || []) {
    if (!p || !p.paperId || !String(p.text || '').trim()) continue;
    // register entries wait for Ghassan's audit and the owner's approval (2026-12-15)
    if (papers[p.paperId]?.register || String(p.paperId).startsWith('REG-')) continue;
    if (!at.has(p.paperId)) {
      const paper = papers[p.paperId] || {};
      at.set(p.paperId, out.length);
      out.push({
        paperId: p.paperId,
        title: paper.title || p.paperTitle || p.title || '',
        journal: paper.journal || p.journal || '',
        year: paper.year || p.year || '',
        doi: paper.doi || '',
        url: paper.url || '',
        sourceClass: p.sourceClass || paper.sourceClass || 'OTHER',
        effectiveDate: p.effectiveDate || paper.effectiveDate || '',
        dateSource: p.dateSource || paper.dateSource || '',
        register: Boolean(paper.register),
        passages: [],
      });
    }
    const g = out[at.get(p.paperId)];
    if (!g.passages.some((x) => x.id === p.id)) g.passages.push({ id: p.id, section: p.section || '', text: String(p.text).trim() });
  }
  return { library: found.library || '', missing: found.missing || '', sources: out, noEvidence: out.length === 0 };
}

/** Plain text for the Copy button: each paper, its link, and its passages. */
export function sourcesText(result) {
  return (result?.sources || []).map((s, i) => {
    const link = s.doi ? `https://doi.org/${s.doi}` : s.url || '';
    const head = `${i + 1}. ${s.title}. ${[s.journal, s.year].filter(Boolean).join(', ')}${link ? `. ${link}` : ''}`;
    return [head, ...s.passages.map((p) => `   "${p.text}"`)].join('\n');
  }).join('\n\n');
}
