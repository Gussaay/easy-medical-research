// Dual screening: two reviewers screen the same records on their own, then
// compare. Cohen's kappa says how far they agree beyond chance; the conflicts
// list is what they still have to talk through. Decisions move between the
// two phones as a small JSON file, so no account or server is needed.

const norm = (s = '') => String(s).toLowerCase().replace(/<[^>]+>/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** One stable key per record: DOI, then PMID, then the cleaned title. */
export function recordKey(paper = {}) {
  if (paper.doi) return `doi:${String(paper.doi).toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, '').trim()}`;
  if (paper.pmid) return `pmid:${String(paper.pmid).trim()}`;
  return `title:${norm(paper.title).slice(0, 160)}`;
}

/** Cohen's kappa for two raters over the same items, any set of categories. */
export function cohenKappa(pairs) {
  const n = pairs.length;
  if (!n) return null;
  const cats = [...new Set(pairs.flatMap((p) => [p.a, p.b]))];
  let agree = 0;
  const countA = {}; const countB = {};
  for (const { a, b } of pairs) {
    if (a === b) agree += 1;
    countA[a] = (countA[a] || 0) + 1;
    countB[b] = (countB[b] || 0) + 1;
  }
  const po = agree / n;
  const pe = cats.reduce((sum, c) => sum + ((countA[c] || 0) / n) * ((countB[c] || 0) / n), 0);
  if (pe === 1) {
    // Both reviewers used one category for everything: kappa is undefined.
    return { n, po, pe, kappa: null, se: null, low: null, high: null, label: 'Not defined: every decision was the same' };
  }
  const kappa = (po - pe) / (1 - pe);
  const se = Math.sqrt((po * (1 - po)) / (n * (1 - pe) ** 2));
  const clamp = (x) => Math.max(-1, Math.min(1, x));
  return { n, po, pe, kappa, se, low: clamp(kappa - 1.96 * se), high: clamp(kappa + 1.96 * se), label: kappaLabel(kappa) };
}

/** Landis and Koch's words for a kappa value. */
export function kappaLabel(k) {
  if (k == null || Number.isNaN(k)) return '';
  if (k < 0) return 'Poor (worse than chance)';
  if (k <= 0.2) return 'Slight';
  if (k <= 0.4) return 'Fair';
  if (k <= 0.6) return 'Moderate';
  if (k <= 0.8) return 'Substantial';
  return 'Almost perfect';
}

export const DECISIONS_KIND = 'era-screening-decisions';

/** The file a reviewer sends to the other one. */
export function decisionsFile(labelled, reviewer = '', topic = '') {
  return {
    kind: DECISIONS_KIND, version: 1, reviewer: reviewer.trim() || 'Reviewer', topic, at: new Date().toISOString(),
    decisions: labelled.map(({ paper, label, reason }) => ({
      key: recordKey(paper), title: paper.title || '', doi: paper.doi || '', pmid: paper.pmid || '',
      year: paper.year || '', label, reason: reason || '',
    })),
  };
}

/** Reads a decisions file; throws a plain-words error when it is not one. */
export function parseDecisionsFile(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('That file is not a screening decisions file.'); }
  if (data?.kind !== DECISIONS_KIND || !Array.isArray(data.decisions)) {
    throw new Error('That file is not a screening decisions file.');
  }
  const decisions = data.decisions
    .filter((d) => d && typeof d.key === 'string' && ['include', 'exclude'].includes(d.label))
    .map((d) => ({ key: d.key, title: String(d.title || ''), doi: String(d.doi || ''), pmid: String(d.pmid || ''), year: String(d.year || ''), label: d.label, reason: String(d.reason || '') }));
  return { reviewer: String(data.reviewer || 'Reviewer').slice(0, 80), topic: String(data.topic || '').slice(0, 200), at: String(data.at || ''), decisions };
}

/** Lines up my decisions with the other reviewer's. */
export function compareDecisions(mine, theirs) {
  const other = new Map(theirs.map((d) => [d.key, d]));
  const pairs = []; const conflicts = []; const onlyMine = [];
  const seen = new Set();
  for (const d of mine) {
    const t = other.get(d.key);
    if (!t) { onlyMine.push(d); continue; }
    seen.add(d.key);
    pairs.push({ key: d.key, a: d.label, b: t.label });
    if (d.label !== t.label) conflicts.push({ key: d.key, title: d.title || t.title, mine: d, theirs: t });
  }
  const onlyTheirs = theirs.filter((d) => !seen.has(d.key));
  return { pairs, conflicts, onlyMine, onlyTheirs, stats: cohenKappa(pairs) };
}

/** Final decisions once conflicts are resolved: agreed ones plus each resolution. */
export function finalDecisions(comparison, resolutions = {}) {
  const conflictKeys = new Set(comparison.conflicts.map((c) => c.key));
  const agreed = comparison.pairs.filter((p) => !conflictKeys.has(p.key)).map((p) => ({ key: p.key, label: p.a, how: 'agreed' }));
  const resolved = comparison.conflicts.filter((c) => resolutions[c.key]).map((c) => ({ key: c.key, label: resolutions[c.key], how: 'resolved' }));
  return { decisions: [...agreed, ...resolved], open: comparison.conflicts.length - resolved.length };
}
