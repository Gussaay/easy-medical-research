import { hasTerm } from './text.js';

/** Reciprocal rank fusion of ranked id lists. -> [{ id, score, ranks }] best first. */
export function rrf(lists, k = 60) {
  const by = new Map();
  lists.forEach((list, li) => {
    list.forEach((item, rank) => {
      const id = typeof item === 'string' ? item : item.id;
      const e = by.get(id) || { id, score: 0, ranks: {} };
      e.score += 1 / (k + rank + 1);
      e.ranks[li] = rank + 1;
      by.set(id, e);
    });
  });
  return [...by.values()].sort((a, b) => b.score - a.score);
}

/**
 * Doses, thresholds and acronyms in the question must appear in a passage
 * for it to come first. Passages with none of them keep their order after
 * those that have them. -> { list, missing: terms no passage carries }
 */
export function hardTermFilter(candidates, hard, textOf) {
  if (!hard.length) return { list: candidates, missing: [] };
  const hits = [];
  const rest = [];
  const seen = new Set();
  for (const c of candidates) {
    const t = textOf(c) || '';
    const got = hard.filter((h) => hasTerm(t, h));
    got.forEach((h) => seen.add(h));
    (got.length ? hits : rest).push({ ...c, hard: got });
  }
  return { list: [...hits.sort((a, b) => b.hard.length - a.hard.length), ...rest], missing: hard.filter((h) => !seen.has(h)) };
}
