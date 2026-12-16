// Alerts: saved topics that the app checks for new papers and new trials.
// Everything runs on the device when the user opens the Alerts page or presses
// Check now: no server job, no AI. "New" means not seen in an earlier check of
// the same alert. The ledger keeps one line per check, so the user can show
// when they last looked and what was new (the evidence ledger).

export const CHECK_EVERY_DAYS = 7;

/** One key per paper or trial, so the same item found twice counts once. */
export function itemKey(x = {}) {
  if (x.nctId) return `nct:${String(x.nctId).toUpperCase()}`;
  if (x.doi) return `doi:${String(x.doi).toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, '')}`;
  if (x.pmid) return `pmid:${x.pmid}`;
  const t = String(x.title || '').toLowerCase().replace(/[^a-z0-9؀-ۿ]+/g, ' ').trim();
  return t ? `title:${t}:${x.year || ''}` : '';
}

/** Items in found that are not in seen (a list of keys). Duplicates inside found count once. */
export function newItems(found = [], seen = []) {
  const known = new Set(seen);
  const out = [];
  for (const x of found) {
    const k = itemKey(x);
    if (!k || known.has(k)) continue;
    known.add(k);
    out.push(x);
  }
  return out;
}

/** Is the alert due for its weekly check? */
export function isDue(alert, now = Date.now(), days = CHECK_EVERY_DAYS) {
  if (!alert?.lastChecked) return true;
  return now - new Date(alert.lastChecked).getTime() >= days * 86400000;
}

/** The alert after a check: seen keys grow, the ledger gets one line. */
export function afterCheck(alert, { papers = [], trials = [], failed = [] } = {}, now = new Date()) {
  const freshPapers = newItems(papers, alert.seen || []);
  const freshTrials = newItems(trials, alert.seen || []);
  const first = !alert.lastChecked;
  const seen = [...new Set([...(alert.seen || []), ...[...papers, ...trials].map(itemKey).filter(Boolean)])].slice(-3000);
  const line = {
    at: now.toISOString(),
    papers: papers.length, trials: trials.length,
    newPapers: first ? 0 : freshPapers.length, newTrials: first ? 0 : freshTrials.length,
    failed,
  };
  return {
    alert: { ...alert, seen, lastChecked: line.at, ledger: [line, ...(alert.ledger || [])].slice(0, 52) },
    // The first check only learns what is already there, so nothing is called new.
    fresh: first ? { papers: [], trials: [] } : { papers: freshPapers, trials: freshTrials },
    first,
  };
}

/** The year to search from: last year and this year, so late-indexed papers are not missed. */
export function sinceYear(now = new Date()) { return now.getFullYear() - 1; }

/** The ledger as plain text, to copy or save. */
export function ledgerText(alert) {
  const lines = (alert.ledger || []).map((l) => `${l.at.slice(0, 10)}  ${l.papers} papers, ${l.trials} trials found; ${l.newPapers} new papers, ${l.newTrials} new trials${l.failed?.length ? `; did not answer: ${l.failed.join(', ')}` : ''}`);
  return [`Alert: ${alert.topic}`, `Search words: ${alert.query || alert.topic}`, '', ...lines].join('\n');
}
