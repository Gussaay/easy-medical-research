// Sentence boundaries that keep numbers whole: "0.7 days", "p < 0.05", "1.5 mg/kg"
// and "et al." do not end a sentence. A sentence ends at . ! ? or ؟ followed
// by a space and a capital letter, a bracket, a digit-free Arabic word, or the end.

export function splitSentences(text = '') {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) return [];
  return t
    .split(/(?<=(?<!\bet al|\be\.g|\bi\.e|\bvs|\bFig)[.!?؟])\s+(?=[A-Z(\[“"؀-ۿ])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const fold = (s = '') => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const words = (s) => fold(s).match(/[a-z؀-ۿ]{4,}/g) || [];

/** The sentence of `text` that shares the most words with `about`, preferring result sentences; '' when none shares two words. */
export function closestSentence(about = '', text = '', max = 320) {
  const want = new Set(words(about));
  let best = '';
  let bestScore = 1;
  for (const s of splitSentences(text)) {
    const score = words(s).filter((w) => want.has(w)).length + (/\b(conclu|result|found|reduc|increas|shorten|improv|associat|no (significant )?difference)/i.test(s) ? 0.5 : 0);
    if (score > bestScore) { best = s; bestScore = score; }
  }
  return best.length > max ? `${best.slice(0, max).replace(/\s+\S*$/, '')}…` : best;
}
