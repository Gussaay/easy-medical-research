// ASReview-style active-learning screening, simplified for the
// browser: every include/exclude decision re-weights terms from
// titles+abstracts and re-ranks the unseen queue, so relevant
// papers surface early and the tail can be stopped with evidence.
import { wordsOf } from './originality.js';

const STOP = new Set(('the of and a an in to is are was were be been for with on at by from as it its this that these those or not no but if then than so such into over under between within without about after before during per via et al study studies patients group results conclusion background methods objective').split(' '));

export function termWeights(labelled) {
  const weights = new Map();
  const included = labelled.filter((x) => x.label === 'include');
  const excluded = labelled.filter((x) => x.label === 'exclude');
  const add = (paper, sign, total) => {
    const terms = new Set(wordsOf(`${paper.title} ${paper.abstract || ''}`).filter((w) => w.length > 3 && !STOP.has(w)));
    for (const t of terms) weights.set(t, (weights.get(t) || 0) + sign / Math.max(1, total));
  };
  included.forEach((x) => add(x.paper, 1, included.length));
  excluded.forEach((x) => add(x.paper, -1, excluded.length));
  return weights;
}

export function scorePaper(paper, weights) {
  const terms = new Set(wordsOf(`${paper.title} ${paper.abstract || ''}`).filter((w) => w.length > 3 && !STOP.has(w)));
  let score = 0;
  for (const t of terms) score += weights.get(t) || 0;
  return score;
}

/** Unseen papers, most-likely-relevant first. */
export function rankQueue(papers, labelled) {
  const seen = new Set(labelled.map((x) => x.paper.id));
  const weights = termWeights(labelled);
  return papers
    .filter((p) => !seen.has(p.id))
    .map((p) => ({ paper: p, score: scorePaper(p, weights) }))
    .sort((a, b) => b.score - a.score);
}

/**
 * Stopping guidance, ASReview-spirited: after at least 30 decisions,
 * if the last 20 contained no includes and the queue head scores
 * below zero, the tail is very likely irrelevant — say so, with the
 * numbers, and let the researcher decide.
 */
export function stoppingAdvice(labelled, queue) {
  if (labelled.length < 30) return null;
  const last20 = labelled.slice(-20);
  const recentIncludes = last20.filter((x) => x.label === 'include').length;
  const headScore = queue[0]?.score ?? -1;
  if (recentIncludes === 0 && headScore <= 0) {
    return `No relevant paper in your last 20 decisions and the queue head now scores below zero. ASReview-style stopping is defensible here — ${queue.length} unseen records remain, and you can export the decisions as your screening log.`;
  }
  return null;
}

/**
 * Why a paper sits where it does in the queue: the words from earlier
 * decisions that raised it most, strongest first. Empty before any include.
 */
export function whyRanked(paper, labelled, n = 4) {
  if (!labelled.some((x) => x.label === 'include')) return [];
  const weights = termWeights(labelled);
  const terms = new Set(wordsOf(`${paper.title} ${paper.abstract || ''}`).filter((w) => w.length > 3 && !STOP.has(w)));
  return [...terms].map((t) => [t, weights.get(t) || 0]).filter(([, w]) => w > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n).map(([t]) => t);
}
