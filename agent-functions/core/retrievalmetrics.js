// Retrieval scores. `got` is the ranked list of passage ids a search returned; `rel`
// maps id -> grade (2 answers the question, 1 on the subject and useful, 0 not).
// Recall is against every relevant passage found by ANY variant that was judged
// (pooled judgments), so it compares variants; it is not recall of the whole library.
const good = (rel, id, min) => (rel[id] || 0) >= min;

export function precisionAt(got, rel, k, min = 1) {
  const top = got.slice(0, k);
  return top.length ? top.filter((id) => good(rel, id, min)).length / top.length : null;
}
export function recallAt(got, rel, k, min = 1) {
  const all = Object.keys(rel).filter((id) => good(rel, id, min)).length;
  return all ? got.slice(0, k).filter((id) => good(rel, id, min)).length / Math.min(all, k) : null;
}
export function reciprocalRank(got, rel, min = 1) {
  const i = got.findIndex((id) => good(rel, id, min));
  return i < 0 ? 0 : 1 / (i + 1);
}
export function ndcgAt(got, rel, k) {
  const dcg = (gs) => gs.reduce((s, g, i) => s + (2 ** g - 1) / Math.log2(i + 2), 0);
  const ideal = dcg(Object.values(rel).sort((a, b) => b - a).slice(0, k));
  return ideal ? dcg(got.slice(0, k).map((id) => rel[id] || 0)) / ideal : null;
}
const mean = (xs) => { const v = xs.filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };

/** rows: [{ got, rel }] -> averages over the questions the library can answer. */
export function summarise(rows, k = 8) {
  const able = rows.filter((r) => Object.values(r.rel).some((g) => g >= 1));
  return {
    questions: rows.length, answerable: able.length,
    answered: able.filter((r) => r.got.slice(0, k).some((id) => good(r.rel, id, 1))).length,
    recall: mean(able.map((r) => recallAt(r.got, r.rel, k))),
    precision: mean(able.map((r) => precisionAt(r.got, r.rel, k))),
    precision3: mean(able.map((r) => precisionAt(r.got, r.rel, 3))),
    mrr: mean(able.map((r) => reciprocalRank(r.got, r.rel))),
    ndcg: mean(able.map((r) => ndcgAt(r.got, r.rel, k))),
  };
}
