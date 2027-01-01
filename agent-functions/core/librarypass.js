// The library search after the question has its vector: one path for the deployed
// search and for the quality measurement (scripts/library/retrieval-eval.mjs), so a
// score is always a score of what people get.
//
//   vector list + keyword list + guideline lane -> RRF (agent.js retrieve)
//   -> the fit check (closeness floor, same condition, same age group)
//   -> optional local reranker -> best 8
//
// The fit check runs BEFORE the cut to 8 (23 Dec 2026). It used to run after: the best
// 8 of the fused list were taken first, and the ones that did not fit were then thrown
// away, so a fitting passage in 9th place was never shown and the page said "nothing".
import { retrieve, LIMITS } from './agent.js';
import { fitFilter } from './fit.js';

/**
 * deps: { index, papers, getPassages(ids), vectorSearch(q, k), scorer?(question, passages) -> number[] }
 * -> { shown, hidden, found }
 */
export async function searchPassages(question, deps, { floor, filterFirst = true, bridgeMode = 'off' } = {}) {
  const papers = deps.papers || {};
  // Register entries (programme summaries) are not shown until Ghassan has
  // audited them and the owner has approved them for people to read (2026-12-15).
  const open = (list) => list.filter((p) => !papers[p.paperId]?.register);
  if (!filterFirst) {
    const found = await retrieve(question, deps, { rerank: false });
    const { shown, hidden } = fitFilter(question, open(found.passages), papers, floor);
    return { shown, hidden, found };
  }
  let hidden = { floor: 0, condition: 0, age: 0 };
  const keepOnly = (cands) => {
    const list = open(cands);
    // The "found but hid" counts stay about the leading results, as before, not
    // about every candidate the wider pool brings in.
    hidden = fitFilter(question, list.slice(0, LIMITS.keep), papers, floor).hidden;
    return fitFilter(question, list, papers, floor).shown;
  };
  const found = await retrieve(question, { ...deps, keepOnly }, { rerank: false, bridgeMode });
  return { shown: found.passages, hidden, found };
}
