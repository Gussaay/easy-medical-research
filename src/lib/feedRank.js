// Interest feed ranking (waiting list, 17 Dec). Each "Relevant" or "Not
// relevant" press is kept on this device with the title's words; new papers
// that share words with the ones marked relevant move up, and those that share
// words with the ones marked not relevant move down. Newer years break ties.
// Nothing leaves the device and no AI is used.
const STOP = new Set('with from that this were their there which among after before between into over under about than then them they have been also both such more most less other these those study studies trial patients children child among using based effect effects role'.split(' '));

export function titleWords(title) {
  return [...new Set(String(title || '').toLowerCase().replace(/<[^>]+>/g, ' ').match(/[a-z\u0600-\u06ff]{4,}/g) || [])].filter((w) => !STOP.has(w));
}

/** Word weights learnt from the presses: +1 for each relevant title holding the word, −1 for each not relevant. */
export function learnWeights(feedback = {}) {
  const w = {};
  for (const f of Object.values(feedback)) {
    if (!f || !f.v) continue;
    for (const word of f.words || []) w[word] = (w[word] || 0) + f.v;
  }
  return w;
}

/** The feed sorted for this person, each paper with its score and whether it was marked. */
export function rankFeed(items = [], feedback = {}, keyOf = (p) => p.title) {
  const w = learnWeights(feedback);
  const learnt = Object.keys(w).length > 0;
  return items
    .map((p, i) => {
      const mark = feedback[keyOf(p)]?.v || 0;
      const score = titleWords(p.title).reduce((s, word) => s + (w[word] || 0), 0);
      return { ...p, score, mark, i };
    })
    .sort((a, b) => (a.mark === -1) - (b.mark === -1) || (learnt ? b.score - a.score : 0) || (Number(b.year) || 0) - (Number(a.year) || 0) || a.i - b.i);
}
