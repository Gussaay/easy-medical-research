// Previous-studies track (waiting list, 17 Dec): the search starts from the
// study's own variables, not a free query. Each paper says which variables it
// was found under, so the chapter can be built axis by axis.
const q = (s) => String(s || '').trim();

/** One search for the two variables together and one for each alone, each with the population when given. */
export function variableQueries({ v1 = '', v2 = '', population = '' } = {}) {
  const pop = q(population);
  const withPop = (s) => (pop ? `${s} ${pop}` : s);
  const out = [];
  if (q(v1) && q(v2)) out.push({ id: 'both', query: withPop(`${q(v1)} ${q(v2)}`) });
  if (q(v1)) out.push({ id: 'v1', query: withPop(q(v1)) });
  if (q(v2)) out.push({ id: 'v2', query: withPop(q(v2)) });
  return out;
}

const key = (p) => (p.doi ? `doi:${String(p.doi).toLowerCase()}` : `t:${String(p.title || '').toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ').trim()}`);

/** Merge the result lists, one entry per paper, with every search it came from. Papers found for both variables first. */
export function mergeTagged(lists = []) {
  const map = new Map();
  for (const { id, papers } of lists) {
    for (const p of papers || []) {
      const k = key(p);
      const cur = map.get(k) || { ...p, found: [] };
      if (!cur.found.includes(id)) cur.found.push(id);
      map.set(k, cur);
    }
  }
  const rank = (p) => (p.found.includes('both') || (p.found.includes('v1') && p.found.includes('v2')) ? 0 : 1);
  return [...map.values()].sort((a, b) => rank(a) - rank(b) || (Number(b.year) || 0) - (Number(a.year) || 0));
}

export function axisOf(p) {
  return p.found.includes('both') || (p.found.includes('v1') && p.found.includes('v2')) ? 'both' : p.found.includes('v1') ? 'v1' : 'v2';
}

/** Markdown for Word: the references grouped by axis, formatted in the chosen style. */
export function previousStudiesMarkdown(papers, { v1, v2, population, format }) {
  const groups = [
    ['both', `Studies on ${q(v1)} and ${q(v2)} together`],
    ['v1', `Studies on ${q(v1)}`],
    ['v2', `Studies on ${q(v2)}`],
  ];
  const out = [`# Previous studies${q(population) ? `: ${q(population)}` : ''}`, '', 'Found in OpenAlex. Read each paper before you cite it; a search result is not a summary of its findings.'];
  for (const [id, title] of groups) {
    const list = papers.filter((p) => axisOf(p) === id);
    if (!list.length) continue;
    out.push('', `## ${title}`, '', ...list.map((p, i) => `${i + 1}. ${format(p)}`));
  }
  return out.join('\n');
}
