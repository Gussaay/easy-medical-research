// ASReview-style active-learning screening, simplified for the
// browser: every include/exclude decision re-weights terms from
// titles+abstracts and re-ranks the unseen queue, so relevant
// papers surface early and the tail can be stopped with evidence.
import { wordsOf } from './originality.js';

// Words that every study uses, so they say nothing about whether a record fits the review
// (Dr Qusay's round 19: "assessed, associated, estimates, factors" were given as the reason for a rank).
const STOP = new Set(('the of and a an in to is are was were be been for with on at by from as it its this that these those or not no but if then than so such into over under between within without about after before during per via et al study studies patients group results conclusion background methods objective '
  + 'associated association factors factor assessed assess assessment estimates estimated estimate among using used based data analysis analyses total included include including compared comparison significant significantly increased decreased higher lower level levels years year aged participants found showed shown also however both each other which their there have more most less were respectively overall present current purpose aims finding findings').split(' '));

// Every decision re-ranks the whole search, so a record's words are worked out once.
const known = new Map();
function termsOf(paper) {
  const text = `${paper.title} ${paper.abstract || ''}`;
  let terms = known.get(text);
  if (!terms) {
    if (known.size > 6000) known.clear();
    terms = new Set(wordsOf(text).filter((w) => w.length > 3 && !STOP.has(w)));
    known.set(text, terms);
  }
  return terms;
}

/**
 * How much each word points to a record being kept: smoothed log-odds of the word among the
 * included records against the excluded ones, with the records not yet screened counted as
 * half-weight background (most of a search is not relevant). Words common to the whole
 * search weigh about zero, and one more exclude moves the weights only a little.
 */
export function termWeights(labelled, pool = []) {
  const included = labelled.filter((x) => x.label === 'include').map((x) => termsOf(x.paper));
  const excluded = labelled.filter((x) => x.label === 'exclude').map((x) => termsOf(x.paper));
  const seen = new Set(labelled.map((x) => x.paper.id));
  const unseen = (pool || []).filter((p) => !seen.has(p.id)).map(termsOf);
  const count = (docs) => {
    const c = new Map();
    for (const d of docs) for (const t of d) c.set(t, (c.get(t) || 0) + 1);
    return c;
  };
  const inc = count(included);
  const exc = count(excluded);
  const bg = count(unseen);
  const nInc = included.length;
  const nNeg = excluded.length + 0.5 * unseen.length;
  const weights = new Map();
  for (const t of new Set([...inc.keys(), ...exc.keys()])) {
    const neg = (exc.get(t) || 0) + 0.5 * (bg.get(t) || 0);
    weights.set(t, Math.log(((inc.get(t) || 0) + 0.5) / (nInc + 1)) - Math.log((neg + 0.5) / (nNeg + 1)));
  }
  return weights;
}

/** The record's words, weighed; divided by the root of its length so long abstracts do not win by length alone. */
export function scorePaper(paper, weights) {
  const terms = termsOf(paper);
  let score = 0;
  let used = 0;
  for (const t of terms) {
    const w = weights.get(t);
    if (w) { score += w; used += 1; }
  }
  return used ? score / Math.sqrt(used) : 0;
}

/** Unseen papers, most-likely-relevant first. */
export function rankQueue(papers, labelled) {
  const seen = new Set(labelled.map((x) => x.paper.id));
  const weights = termWeights(labelled, papers);
  return papers
    .filter((p) => !seen.has(p.id))
    .map((p) => ({ paper: p, score: scorePaper(p, weights) }))
    .sort((a, b) => b.score - a.score);
}

/**
 * The stop rule, shown from the first decision: stop once this many records in a row were
 * excluded after the last include. One tenth of the search, at least 5 and at most 50
 * (the "50 irrelevant in a row" heuristic used with ASReview on large searches).
 */
export function stopPoint(labelled, queue, total) {
  const size = Math.max(total || 0, labelled.length + (queue?.length || 0));
  const needed = Math.min(50, Math.max(5, Math.ceil(size / 10)));
  let streak = 0;
  for (let i = labelled.length - 1; i >= 0 && labelled[i].label !== 'include'; i -= 1) streak += 1;
  const included = labelled.filter((x) => x.label === 'include').length;
  const reached = included > 0 && streak >= needed;
  const left = queue?.length || 0;
  const nextScore = queue?.[0]?.score ?? null;
  return {
    needed, streak, included, reached, left, screened: labelled.length, total: size, nextScore,
    methods: `Screening was stopped after ${Math.max(streak, needed)} consecutive irrelevant records (${labelled.length} of ${size} records screened, ${included} included, ${left} not screened; stopping rule set at ${needed} in a row, one tenth of the records within 5 to 50), with records ranked by active learning after every decision.`,
  };
}

/** The stop rule in one sentence, or null while it is not reached. */
export function stoppingAdvice(labelled, queue, total) {
  const s = stopPoint(labelled, queue, total);
  if (!s.reached) return null;
  return `You can stop here: the last ${s.streak} records were all excluded, and the rule for ${s.total} records is ${s.needed} in a row. ${s.left} records stay unscreened.`;
}

/**
 * Why a paper sits where it does in the queue: the words from earlier
 * decisions that raised it most, strongest first. Empty before any include.
 */
export function whyRanked(paper, labelled, n = 4, pool = []) {
  if (!labelled.some((x) => x.label === 'include')) return [];
  const weights = termWeights(labelled, pool);
  const terms = termsOf(paper);
  return [...terms].map((t) => [t, weights.get(t) || 0]).filter(([, w]) => w > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n).map(([t]) => t);
}
