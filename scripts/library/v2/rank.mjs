// v2: the ranking and the per-topic cap.
//
// Open acceptance is off (owner, 17 Dec 2026): a library that keeps every paper
// its queries return lowers retrieval precision. Every topic has a cap, 400
// papers unless the run file says otherwise, and the cap binds by rank, never by
// arrival order, so the same corpus re-ranks identically and raising a cap later
// needs no re-harvest (the papers that lost the cut are written to
// capped-<topic>.json).
//
// Rank, highest first:
//   1. topic hits in the title
//   2. topic hits in the abstract
//   3. evidence type: systematic review/meta-analysis, then guideline/consensus,
//      then randomised trial, then cohort/case-control, then other
//   4. recency inside the same evidence type
//   5. Europe PMC cited-by count
//   6. PMCID, ascending, as the final tie-break
export const DEFAULT_CAP = 400;

export const EVIDENCE_RANK = {
  'systematic-review': 5,
  guideline: 4,
  rct: 3,
  observational: 2,
  other: 1,
};

/** Europe PMC publication types and the title -> one evidence type. */
export function evidenceType(pubTypes = [], title = '') {
  const t = String(title || '');
  const p = (Array.isArray(pubTypes) ? pubTypes : [pubTypes]).join(' ').toLowerCase();
  if (/systematic review|meta-analy/.test(p) || /systematic review|meta-analy/.test(t)) return 'systematic-review';
  if (/guideline|consensus development|practice guideline|position statement/.test(p) || /guideline|consensus|recommendation|position statement/.test(t)) return 'guideline';
  if (/randomi[sz]ed controlled trial|randomised controlled trial/.test(p) || /randomi[sz]ed|randomi[sz]ed controlled trial|\brct\b/.test(t)) return 'rct';
  if (/observational study/.test(p) || /cohort|case[- ]control|cross[- ]sectional|prospective|retrospective|surveillance/.test(t)) return 'observational';
  return 'other';
}

/** How many times a topic's words appear in a text. */
export function hits(re, text) {
  if (!re) return 0;
  const m = String(text || '').match(new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`));
  return m ? m.length : 0;
}

/** The ranking inputs for one paper, written into the report so the order is reproducible. */
export function rankInputs(paper, topicRe) {
  const titleHits = hits(topicRe, paper.title);
  const abstractHits = hits(topicRe, Array.isArray(paper.abstract) ? paper.abstract.join(' ') : paper.abstract);
  const evidence = paper.evidence || evidenceType(paper.pubTypes, paper.title);
  return {
    titleHits,
    abstractHits,
    evidence,
    evidenceRank: EVIDENCE_RANK[evidence] ?? 1,
    year: Number(paper.year) || 0,
    cites: Number(paper.cites) || 0,
    pmcid: String(paper.id || ''),
  };
}

/** Highest first. The last key is the PMCID, so the order is total and stable. */
export function compareRank(a, b) {
  return (b.rank.titleHits - a.rank.titleHits)
    || (b.rank.abstractHits - a.rank.abstractHits)
    || (b.rank.evidenceRank - a.rank.evidenceRank)
    || (b.rank.year - a.rank.year)
    || (b.rank.cites - a.rank.cites)
    || (a.rank.pmcid < b.rank.pmcid ? -1 : a.rank.pmcid > b.rank.pmcid ? 1 : 0);
}

/** Papers with their rank attached, sorted. Never mutates the input. */
export function rankPapers(papers, { topicRe } = {}) {
  return papers
    .map((p) => ({ ...p, rank: rankInputs(p, topicRe || p.topicRe) }))
    .sort(compareRank);
}

/**
 * Apply one topic's cap. Returns the papers kept and the ones that lost the cut,
 * with the reason and the rank they lost on. `cap` of Infinity keeps everything.
 */
export function applyCap(papers, cap = DEFAULT_CAP, { topic = '', topicRe } = {}) {
  const ranked = rankPapers(papers, { topicRe });
  const n = Number.isFinite(cap) ? Math.max(0, Math.floor(cap)) : ranked.length;
  const kept = ranked.slice(0, n);
  const cut = ranked.slice(n).map((p, i) => ({
    id: p.id, title: p.title, doi: p.doi || null, year: p.year || null,
    rank: p.rank, position: n + i + 1, why: `below the cap of ${n} for ${topic}`,
  }));
  return { kept, cut, cap: n, ranked };
}

/** The file a topic's cut list is written to, inside the library folder. */
export function cappedFile(out, topic) {
  return `${out}/capped-${topic}.json`;
}

/** Caps from the run file, with the default for a topic it does not name. */
export function capsFor(topics, run = {}) {
  const given = run?.caps && typeof run.caps === 'object' ? run.caps : {};
  const out = {};
  for (const t of topics) {
    const v = Number(given[t]);
    out[t] = Number.isFinite(v) && v >= 0 ? v : DEFAULT_CAP;
  }
  return out;
}
