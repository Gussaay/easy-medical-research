// Research team: Scout finds papers, Synthesis writes from those papers only,
// Critic checks the synthesis against them. Critic's checks here run on the
// device and need no AI: every citation must point to a paper the Scout found,
// every number must appear in a cited abstract, and a sentence with no citation
// is marked as unsupported.

export function synthesisPrompt(topic, papers) {
  return `A researcher in paediatrics asks: "${topic}"\n\nWrite a short evidence synthesis (150 to 250 words) using ONLY the numbered papers below. `
    + 'After every sentence that states a finding, cite the paper numbers in square brackets, like [P2] or [P1, P4]. '
    + 'Use a number only if it is written in that paper\'s abstract. Never use outside knowledge and never invent a paper, number or finding. '
    + 'End with one sentence on what the papers do not answer.\n\n'
    + papers.map((p, i) => `[P${i + 1}] ${p.title} (${p.year || 'n.d.'}${p.kindLabel ? `, ${p.kindLabel}` : ''})\n${String(p.abstract || '').slice(0, 1800)}`).join('\n\n');
}

const sentences = (text) => String(text).replace(/\s+/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z(])/).map((s) => s.trim()).filter(Boolean);
const citedIn = (s) => [...String(s).matchAll(/\[(P\d+(?:\s*,\s*P\d+)*)\]/g)].flatMap((m) => m[1].split(',').map((x) => Number(x.trim().slice(1))));
const numbersIn = (s) => (String(s).replace(/\[P[\d,\sP]+\]/g, '').match(/\d+(?:\.\d+)?/g) || []);

/** → { lines: [{ text, cites, problems: [] }], unknownCites, unsupported, badNumbers, ok } */
export function critique(synthesis, papers) {
  const lines = sentences(synthesis).map((text) => {
    const cites = citedIn(text);
    const problems = [];
    const unknown = cites.filter((n) => n < 1 || n > papers.length);
    if (unknown.length) problems.push(`cites a paper the Scout did not find (${unknown.map((n) => `P${n}`).join(', ')})`);
    const known = cites.filter((n) => n >= 1 && n <= papers.length);
    if (!cites.length && !/do not answer|does not answer|not answer|unclear|no paper|none of the papers/i.test(text)) problems.push('no citation');
    const pool = known.map((n) => `${papers[n - 1].abstract || ''} ${papers[n - 1].title || ''}`).join(' ');
    const loose = numbersIn(text).filter((x) => !(known.length ? pool.includes(x) : false));
    if (loose.length && known.length) problems.push(`number not in the cited abstracts: ${loose.join(', ')}`);
    return { text, cites: known, problems };
  });
  const count = (re) => lines.filter((l) => l.problems.some((p) => re.test(p))).length;
  const out = { lines, unknownCites: count(/did not find/), unsupported: count(/no citation/), badNumbers: count(/number not/) };
  return { ...out, ok: !out.unknownCites && !out.unsupported && !out.badNumbers };
}
