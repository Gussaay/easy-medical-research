// Turnitin-style similarity report (honest version): overall index,
// per-source breakdown, highlighted passages, exclusion filters.
// Sources are only what the user provides (library + pasted text) —
// the report states its coverage. Pure — tested.
import { wordsOf, shingles } from './originality.js';

export function similarityReport(draft, sources, options = {}) {
  const {
    excludeQuotes = false,
    excludeBibliography = false,
    minMatchWords = 8,
  } = options;

  let text = draft;
  if (excludeBibliography) {
    text = text.split(/\n\s*(references|bibliography)\s*\n/i)[0];
  }
  if (excludeQuotes) {
    text = text.replace(/["“][^"”]{20,}["”]/g, ' ');
  }

  const draftWords = wordsOf(text);
  const totalWords = draftWords.length;
  const owner = new Array(totalWords).fill(-1); // source index per word

  const perSource = sources.map((source, sourceIndex) => {
    const sourceWords = wordsOf(source.text);
    if (sourceWords.length < minMatchWords || totalWords < minMatchWords) {
      return { ...source, matchedWords: 0, percent: 0, passages: [] };
    }
    const sourceSet = new Set(shingles(sourceWords, minMatchWords).keys());
    const covered = new Array(totalWords).fill(false);
    for (let i = 0; i + minMatchWords <= totalWords; i += 1) {
      if (sourceSet.has(draftWords.slice(i, i + minMatchWords).join(' '))) {
        for (let j = i; j < i + minMatchWords; j += 1) {
          covered[j] = true;
          if (owner[j] === -1) owner[j] = sourceIndex;
        }
      }
    }
    const matchedWords = covered.filter(Boolean).length;
    const passages = [];
    let start = -1;
    for (let i = 0; i <= totalWords; i += 1) {
      if (covered[i] && start < 0) start = i;
      if (!covered[i] && start >= 0) {
        passages.push(draftWords.slice(start, i).join(' '));
        start = -1;
      }
    }
    return {
      ...source,
      matchedWords,
      percent: totalWords ? Math.round((matchedWords / totalWords) * 1000) / 10 : 0,
      passages: passages.sort((a, b) => b.length - a.length).slice(0, 10),
    };
  }).sort((a, b) => b.matchedWords - a.matchedWords);

  const matchedTotal = owner.filter((o) => o !== -1).length;
  const index = totalWords ? Math.round((matchedTotal / totalWords) * 1000) / 10 : 0;

  // Highlighted segments: runs of same owner
  const segments = [];
  let start = 0;
  for (let i = 1; i <= totalWords; i += 1) {
    if (i === totalWords || owner[i] !== owner[start]) {
      segments.push({
        text: draftWords.slice(start, i).join(' '),
        source: owner[start],
      });
      start = i;
    }
  }

  const band = index === 0 ? ['No matches', '#2563EB']
    : index < 10 ? ['Low', '#16A34A']
      : index < 25 ? ['Moderate', '#D97706']
        : index < 50 ? ['High', '#EA580C']
          : ['Very high', '#DC2626'];

  return {
    index,
    band: band[0],
    bandColor: band[1],
    totalWords,
    matchedWords: matchedTotal,
    perSource: perSource.filter((s) => s.matchedWords > 0),
    segments,
    coverage: `Checked against ${sources.length} source(s) you provided `
      + '(saved library abstracts + pasted text). This screen cannot see '
      + 'student papers or paywalled publisher text, so a commercial '
      + 'checker may report a higher index.',
    filters: { excludeQuotes, excludeBibliography, minMatchWords },
  };
}

export function reportToText(report, title = 'Similarity screen report') {
  const lines = [
    `# ${title}`,
    '',
    `Overall matched text: ${report.index}% (${report.band}) — `
      + `${report.matchedWords} of ${report.totalWords} words`,
    `Filters: quotes ${report.filters.excludeQuotes ? 'excluded' : 'included'}, `
      + `bibliography ${report.filters.excludeBibliography ? 'excluded' : 'included'}, `
      + `minimum match ${report.filters.minMatchWords} words`,
    '',
    '## Match overview',
    ...report.perSource.map((s, i) => `${i + 1}. ${s.percent}% — ${s.name}`),
    '',
    '## Matched passages',
    ...report.perSource.flatMap((s) => [
      `### ${s.name} (${s.percent}%)`,
      ...s.passages.map((p) => `- "${p}"`),
    ]),
    '',
    '## Coverage and limits',
    report.coverage,
    'This is a similarity screen, not a plagiarism verdict. '
      + 'Matched text may be correctly quoted and cited; judgement is yours.',
  ];
  return lines.join('\n');
}
