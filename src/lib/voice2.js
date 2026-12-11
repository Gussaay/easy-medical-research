// Developer's adopted ideas: style profile metrics, patchwriting
// alerts, plain-English checks, search deduplication. Pure — tested.

export function styleMetrics(text) {
  const sentences = text.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 2);
  const words = text.toLowerCase().replace(/[^a-z\s-]/g, ' ').split(/\s+/).filter(Boolean);
  const lengths = sentences.map((s) => s.split(/\s+/).length);
  const avgSentence = lengths.length
    ? lengths.reduce((a, b) => a + b, 0) / lengths.length : 0;
  const unique = new Set(words).size;
  const longWords = words.filter((w) => w.length >= 8).length;
  return {
    sentences: sentences.length,
    words: words.length,
    avgSentenceWords: Math.round(avgSentence * 10) / 10,
    vocabularyRichness: words.length ? Math.round((unique / words.length) * 100) : 0,
    longWordPercent: words.length ? Math.round((longWords / words.length) * 100) : 0,
    firstPerson: (text.match(/\b(I|we|our|my)\b/gi) || []).length,
    passiveHints: (text.match(/\b(was|were|is|are|been|be)\s+\w+(ed|en)\b/gi) || []).length,
  };
}

const FILLER = [
  'it is important to note that', 'it is worth noting that', 'in order to',
  'due to the fact that', 'a large number of', 'in the context of',
  'plays a crucial role', 'plays a vital role', 'delve into', 'furthermore,',
  'moreover,', 'in conclusion,', 'it should be noted', 'as a matter of fact',
  'in today\'s world', 'when it comes to', 'a wide range of',
];

export function plainEnglish(text) {
  const sentences = text.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 2);
  const longSentences = sentences
    .filter((s) => s.split(/\s+/).length > 28)
    .map((s) => s.trim()).slice(0, 8);
  const lower = text.toLowerCase();
  const filler = FILLER.filter((phrase) => lower.includes(phrase));
  const passive = sentences
    .filter((s) => /\b(was|were|is|are|been)\s+\w+(ed|en)\b/i.test(s))
    .map((s) => s.trim()).slice(0, 6);
  // Flesch reading ease (syllable estimate)
  const words = text.split(/\s+/).filter(Boolean);
  const syllables = words.reduce((sum, word) => {
    const groups = word.toLowerCase().replace(/[^a-z]/g, '').match(/[aeiouy]+/g);
    return sum + Math.max(1, groups ? groups.length : 1);
  }, 0);
  const flesch = words.length && sentences.length
    ? Math.round(206.835 - 1.015 * (words.length / sentences.length)
      - 84.6 * (syllables / words.length))
    : null;
  return { longSentences, filler, passive, flesch, sentenceCount: sentences.length };
}

/** Patchwriting: sentences sharing long word-runs with source texts. */
export function patchwriting(draft, sources, runLength = 6) {
  const normalise = (t) => t.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  const sourceRuns = new Set();
  for (const source of sources) {
    const words = normalise(source);
    for (let i = 0; i + runLength <= words.length; i += 1) {
      sourceRuns.add(words.slice(i, i + runLength).join(' '));
    }
  }
  const sentences = draft.split(/(?<=[.!?])\s+/).filter((s) => s.split(/\s+/).length >= runLength);
  const flags = [];
  for (const sentence of sentences) {
    const words = normalise(sentence);
    let longest = 0;
    let run = 0;
    for (let i = 0; i + runLength <= words.length; i += 1) {
      if (sourceRuns.has(words.slice(i, i + runLength).join(' '))) {
        run += 1;
        longest = Math.max(longest, run + runLength - 1);
      } else run = 0;
    }
    if (longest >= runLength) {
      flags.push({ sentence: sentence.trim(), sharedWords: longest });
    }
  }
  return flags.sort((a, b) => b.sharedWords - a.sharedWords).slice(0, 10);
}

/** Deduplicate papers by DOI, then normalised title. */
export function dedupePapers(papers) {
  const seen = new Set();
  return papers.filter((paper) => {
    const key = paper.doi
      ? `doi:${paper.doi.toLowerCase()}`
      : `title:${(paper.title || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 80)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
