// Originality self-checks that run entirely on the device. Honest
// scope: this is not Turnitin — no app without a giant corpus can be.
// What it does well: (1) measure how much of your draft is copied
// word-for-word from texts you give it (your saved library, a source
// you paste), showing the exact matched passages; (2) pull out the
// draft's most distinctive phrases as ready-made quoted searches so
// you can check the open web yourself in one tap; (3) estimate how
// machine-written a text reads (sentence rhythm, stock AI phrases,
// vocabulary variety) so you can humanise it before anyone else
// judges it.

const STOP = new Set(('the of and a an in to is are was were be been being for with on at by from as it its this that these those or not no but if then than so such into over under between within without about after before during per via et al').split(' '));

// Arabic is compared without its short vowels and with its letter variants
// folded together, so that the same words written two ways still match.
const foldArabic = (text) => text
  .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
  .replace(/[إأآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي');

export const wordsOf = (text = '') =>
  foldArabic(String(text).toLowerCase().normalize('NFKC'))
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ').split(/\s+/).filter(Boolean);

/** Word shingles (n-grams) with their starting positions. */
export function shingles(words, n = 8) {
  const out = new Map();
  for (let i = 0; i + n <= words.length; i += 1) {
    const key = words.slice(i, i + n).join(' ');
    if (!out.has(key)) out.set(key, i);
  }
  return out;
}

/**
 * Containment similarity of a draft against one source text: the share
 * of the draft's 8-word runs that appear verbatim in the source, plus
 * the matched passages merged back into readable runs.
 */
export function similarity(draftText, sourceText, n = 8) {
  const draftWords = wordsOf(draftText);
  const sourceWords = wordsOf(sourceText);
  if (draftWords.length < n || sourceWords.length < n) {
    return { percent: 0, matchedWords: 0, totalWords: draftWords.length, passages: [] };
  }
  const sourceSet = new Set(shingles(sourceWords, n).keys());
  const covered = new Array(draftWords.length).fill(false);
  for (let i = 0; i + n <= draftWords.length; i += 1) {
    if (sourceSet.has(draftWords.slice(i, i + n).join(' '))) {
      for (let j = i; j < i + n; j += 1) covered[j] = true;
    }
  }
  const matchedWords = covered.filter(Boolean).length;
  const passages = [];
  let start = -1;
  for (let i = 0; i <= covered.length; i += 1) {
    if (covered[i] && start < 0) start = i;
    if (!covered[i] && start >= 0) {
      passages.push(draftWords.slice(start, i).join(' '));
      start = -1;
    }
  }
  return {
    percent: Math.round((matchedWords / draftWords.length) * 100),
    matchedWords,
    totalWords: draftWords.length,
    passages: passages.sort((a, b) => b.length - a.length).slice(0, 12),
  };
}

/** The draft's most distinctive phrases, as quoted web searches. */
export function distinctivePhrases(text, count = 6) {
  const sentences = text.split(/(?<=[.!?])\s+/).filter((s) => wordsOf(s).length >= 9);
  const scored = sentences.map((s) => {
    const w = wordsOf(s);
    const rare = w.filter((x) => !STOP.has(x) && x.length > 5).length;
    // A 7-word window from the middle of the sentence reads most distinctively.
    const mid = Math.max(0, Math.floor(w.length / 2) - 3);
    return { phrase: w.slice(mid, mid + 7).join(' '), score: rare };
  });
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, count)
    .map((x) => ({
      phrase: x.phrase,
      scholar: `https://scholar.google.com/scholar?q=${encodeURIComponent(`"${x.phrase}"`)}`,
      web: `https://www.google.com/search?q=${encodeURIComponent(`"${x.phrase}"`)}`,
    }));
}

const AI_PHRASES = [
  'delve', 'furthermore', 'moreover', 'in conclusion', 'it is important to note',
  'plays a crucial role', 'plays a vital role', 'in the realm of', 'landscape',
  'tapestry', 'underscore', 'pivotal', 'showcase', 'leverage', 'utilize',
  'comprehensive', 'robust', 'seamless', 'cutting-edge', 'game-changer',
  'when it comes to', 'in today\'s world', 'ever-evolving', 'foster', 'harness',
  'notably', 'additionally', 'consequently', 'nevertheless', 'in summary',
  'a wide range of', 'various', 'numerous', 'significant role',
];

/**
 * A rough "reads machine-written" estimate, 0 (very human) to 100
 * (very machine-like), with the reasons. Heuristics only: sentence
 * rhythm (humans vary, machines march), stock AI phrases, and
 * vocabulary repetition. A self-check, never a verdict.
 */
export function aiLikeness(text) {
  const sentences = text.split(/(?<=[.!?])\s+/).map((s) => wordsOf(s).length).filter((n) => n > 2);
  const words = wordsOf(text);
  if (sentences.length < 3 || words.length < 40) {
    return { score: null, reasons: ['Too short to judge — give it at least a paragraph.'] };
  }
  const mean = sentences.reduce((a, b) => a + b, 0) / sentences.length;
  const variance = sentences.reduce((a, b) => a + (b - mean) ** 2, 0) / sentences.length;
  const sd = Math.sqrt(variance);
  const lower = ` ${text.toLowerCase()} `;
  const hits = AI_PHRASES.filter((p) => lower.includes(p));
  const unique = new Set(words).size / words.length;

  let score = 30;
  const reasons = [];
  if (sd < 4) { score += 30; reasons.push(`Sentence lengths barely vary (spread ${sd.toFixed(1)} words) — human writing breathes more.`); }
  else if (sd < 6.5) { score += 14; reasons.push(`Sentence rhythm is fairly even (spread ${sd.toFixed(1)} words).`); }
  else reasons.push(`Healthy sentence rhythm (spread ${sd.toFixed(1)} words).`);
  if (hits.length) {
    score += Math.min(30, hits.length * 7);
    reasons.push(`Stock AI phrases found: ${hits.slice(0, 6).join(', ')}${hits.length > 6 ? '…' : ''}.`);
  } else reasons.push('No stock AI phrases found.');
  if (unique < 0.42) { score += 12; reasons.push('Vocabulary repeats a lot for its length.'); }
  if (mean > 26) { score += 10; reasons.push(`Sentences average ${Math.round(mean)} words — long and uniform reads generated.`); }
  return { score: Math.max(0, Math.min(100, Math.round(score))), reasons, hits };
}

/** The sentence of the paper that holds a matched passage (passages come back as lower-case words). */
export function locatePassage(text, passage) {
  const want = wordsOf(passage);
  if (want.length < 4) return '';
  const head = want.slice(0, 8).join(' ');
  const parts = String(text || '').split(/(?<=[.!?])\s+|\n+/);
  const hit = parts.find((p) => wordsOf(p).join(' ').includes(head));
  if (hit) return hit.trim();
  // A run that starts at the end of one sentence and goes on into the next.
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (wordsOf(`${parts[i]} ${parts[i + 1]}`).join(' ').includes(head)) return parts[i].trim();
  }
  return '';
}
