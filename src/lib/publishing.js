// Journal finder: DOAJ (open-access directory with APC + waiver
// data) enriched with OpenAlex quality signals (2-year citedness,
// h-index) when reachable. Sorting by quality, price, waiver, speed.

export async function searchJournals(keywords) {
  const query = keywords.trim().split(/\s+/).slice(0, 6).join(' ');
  const res = await fetch(
    `https://doaj.org/api/search/journals/${encodeURIComponent(query)}?pageSize=50`,
  );
  if (!res.ok) throw new Error('DOAJ could not be reached — check your connection.');
  const data = await res.json();
  const journals = (data.results || []).map((row) => {
    const b = row.bibjson || {};
    const apcMax = b.apc?.max || [];
    const usd = apcMax.find((a) => a.currency === 'USD');
    return {
      title: b.title || 'Untitled journal',
      publisher: b.publisher?.name || '',
      country: b.publisher?.country || '',
      issns: (b.identifier || []).map((i) => i.id),
      hasApc: Boolean(b.apc?.has_apc),
      apcUsd: b.apc?.has_apc ? (usd ? usd.price : null) : 0,
      apcText: b.apc?.has_apc
        ? apcMax.map((a) => `${a.price.toLocaleString()} ${a.currency}`).join(' / ') || 'APC applies'
        : 'No APC — free to publish',
      hasWaiver: Boolean(b.waiver?.has_waiver),
      weeks: b.publication_time_weeks || null,
      subjects: (b.subject || []).map((s) => s.term).slice(0, 3),
      license: (b.license || []).map((l) => l.type).join(', '),
      url: (b.ref?.journal) || '',
      citedness: null,
      hIndex: null,
      worksCount: null,
      inDoaj: true,
    };
  });
  await enrichWithOpenAlex(journals, query);
  return journals;
}

async function enrichWithOpenAlex(journals, query) {
  try {
    const res = await fetch(
      `https://api.openalex.org/sources?search=${encodeURIComponent(query)}&per-page=50&select=display_name,issn_l,issn,summary_stats,works_count`,
    );
    if (!res.ok) return; // quality signals are a bonus, never a blocker
    const data = await res.json();
    const byIssn = new Map();
    for (const source of data.results || []) {
      for (const issn of [source.issn_l, ...(source.issn || [])].filter(Boolean)) {
        byIssn.set(issn.replace('-', ''), source);
      }
    }
    for (const journal of journals) {
      const match = journal.issns
        .map((issn) => byIssn.get(String(issn).replace('-', '')))
        .find(Boolean);
      if (match) {
        journal.citedness = match.summary_stats?.['2yr_mean_citedness'] ?? null;
        journal.hIndex = match.summary_stats?.h_index ?? null;
        journal.worksCount = match.works_count ?? null;
      }
    }
  } catch { /* offline or rate-limited: DOAJ data still stands */ }
}

/** Quality score 0–100 from citation signals; DOAJ listing is the floor. */
export function qualityScore(journal) {
  let score = 30; // vetted by DOAJ
  if (journal.citedness != null) score += Math.min(45, journal.citedness * 12);
  if (journal.hIndex != null) score += Math.min(20, journal.hIndex / 4);
  if (journal.worksCount != null && journal.worksCount > 500) score += 5;
  return Math.round(Math.min(100, score));
}

export function sortJournals(journals, mode) {
  const list = journals.map((j) => ({ ...j, score: qualityScore(j) }));
  const price = (j) => (j.apcUsd === null ? Number.MAX_SAFE_INTEGER : j.apcUsd);
  switch (mode) {
    case 'price':
      return list.sort((a, b) => price(a) - price(b) || b.score - a.score);
    case 'waiver':
      return list.sort((a, b) =>
        (b.hasWaiver - a.hasWaiver) || price(a) - price(b) || b.score - a.score);
    case 'fastest':
      return list.sort((a, b) => (a.weeks ?? 999) - (b.weeks ?? 999) || b.score - a.score);
    case 'quality':
    default:
      return list.sort((a, b) => b.score - a.score || price(a) - price(b));
  }
}

/** Heuristic caution flags for a journal someone is considering. */
export function cautionFlags(journal) {
  const flags = [];
  if (!journal.inDoaj) flags.push('Not listed in DOAJ — verify indexing (Scopus/Web of Science) yourself');
  if (journal.hasApc && journal.apcUsd !== null && journal.apcUsd > 3000) flags.push('Very high APC — confirm the journal is worth it');
  if (journal.weeks && journal.weeks <= 2) flags.push('Promises publication in ≤2 weeks — a predatory hallmark');
  if (!journal.issns?.length) flags.push('No ISSN found');
  if (!journal.publisher) flags.push('Publisher not clearly identified');
  return flags;
}
