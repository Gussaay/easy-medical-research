// The child health library, search only (owner, 2026-12-15): the version that
// returns papers and passages ships now; the version that writes answers waits
// until the library holds the guidelines it is missing. While this is false the
// app never writes an answer, on the server or on the device: it shows the
// passages the library found, each under its paper, with the kind of source.
// Switched on for testing on the owner's word, 2026-12-16 ("افتح ask"): answers use the same
// floor and register rule as the search, and every sentence keeps its checked quote.
export const LIBRARY_ANSWERS_ON = true;
/** The search-only release: no page writes an answer while answers are off. */
export const SEARCH_ONLY = !LIBRARY_ANSWERS_ON;

// How close a passage must be to the question before it is shown (cosine
// similarity). 0.74 is a starting point, not a fixed number (owner,
// 2026-12-15): it is to be measured on Arabic and English questions, in and
// out of the library's scope, so that fitting papers are not lost while wrong
// ones are kept out. The server applies the same floor, and also hides
// passages about another condition or another age group
// (agent-functions/core/fit.js); this is the app's own guard on top.
// 23 Dec 2026: 0.74 belongs to the retired Gemini vectors. The server now measures with
// local Gemma, whose floors are 0.60 (English) and 0.55 (Arabic), and it says which floor
// it used. The app follows that number; 0.74 is only for a reply that names no floor.
export const LIBRARY_MATCH_FLOOR = 0.74;

/**
 * Group what agentSearch returned by paper, in the order the papers first
 * appear in the results (no new ranking). Each paper keeps its passages.
 * found: { library, passages: [{ id, paperId, section, text, translate, sourceClass, effectiveDate, dateSource, ... }], papers: { [paperId]: paper } }
 */
export function groupBySource(found = {}) {
  const papers = found.papers || {};
  const floor = typeof found.floor === 'number' ? found.floor : LIBRARY_MATCH_FLOOR;
  const out = [];
  const at = new Map();
  for (const p of found.passages || []) {
    if (!p || !p.paperId || !String(p.text || '').trim()) continue;
    // register entries wait for Ghassan's audit and the owner's approval (2026-12-15)
    if (papers[p.paperId]?.register || String(p.paperId).startsWith('REG-')) continue;
    // a passage the server measured below the floor is not shown (its number is rounded to 3 places)
    if (typeof p.similarity === 'number' && p.similarity < floor - 0.0005) continue;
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
  const bestSim = Number(found.bestSim) || 0;
  // A server that checks each passage (it says its floor) has already hidden what does not fit.
  const strong = out.length > 0 && (found.floor != null || bestSim >= LIBRARY_MATCH_FLOOR);
  // below the floor nothing is shown: "no suitable results" (owner's review, 2026-12-15)
  const hidden = found.hidden && typeof found.hidden === 'object' ? { floor: Number(found.hidden.floor) || 0, condition: Number(found.hidden.condition) || 0, age: Number(found.hidden.age) || 0 } : null;
  return { library: found.library || '', missing: found.missing || '', sources: strong ? out : [], noEvidence: !strong, bestSim, strong, hidden };
}

/** Plain text for the Copy button: each paper, its link, and its passages. */
export function sourcesText(result) {
  return (result?.sources || []).map((s, i) => {
    const link = s.doi ? `https://doi.org/${s.doi}` : s.url || '';
    const head = `${i + 1}. ${s.title}. ${[s.journal, s.year].filter(Boolean).join(', ')}${link ? `. ${link}` : ''}`;
    return [head, ...s.passages.map((p) => `   "${p.text}"`)].join('\n');
  }).join('\n\n');
}

/**
 * Library first, then the web (owner, 2026-12-15): when a sentence needs a
 * source, papers from the library come first, each with the passage that
 * matched; web papers follow, without those the library already gave.
 * Only a library result that clears the match floor is offered, and only
 * papers with a DOI, since a citation needs the paper's full record.
 */
export function libraryFirst(result, web = [], max = 3) {
  const library = result?.strong ? result.sources.filter((s) => s.doi).slice(0, max) : [];
  const doiOf = (p) => String(p?.doi || '').toLowerCase().replace(/^https?:\/\/doi\.org\//, '');
  const taken = new Set(library.map(doiOf));
  return { library, web: (web || []).filter((p) => !doiOf(p) || !taken.has(doiOf(p))) };
}
