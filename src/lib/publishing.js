// Journal finder: DOAJ (open-access directory with APC + waiver
// data) enriched with OpenAlex quality signals (2-year citedness,
// h-index) when reachable. Sorting by quality, price, waiver, speed.

import { SAME_FIELD, groupsOf, wordsMatch } from './publishing2.js';

function journalFrom(row) {
  const b = row.bibjson || {};
  const apcMax = b.apc?.max || [];
  const usd = apcMax.find((a) => a.currency === 'USD');
  // DOAJ's current API keeps the ISSNs in pissn and eissn; older records used identifier.
  const issns = [b.pissn, b.eissn, ...(b.identifier || []).filter((i) => /issn/i.test(i.type || 'issn')).map((i) => i.id)]
    .filter(Boolean).map(String);
  const subjectsAll = (b.subject || []).map((s) => s.term).filter(Boolean);
  return {
    title: b.title || 'Untitled journal',
    publisher: b.publisher?.name || '',
    country: b.publisher?.country || '',
    issns: [...new Set(issns)],
    hasApc: Boolean(b.apc?.has_apc),
    apcUsd: b.apc?.has_apc ? (usd ? usd.price : null) : 0,
    apcText: b.apc?.has_apc
      ? apcMax.map((a) => `${a.price.toLocaleString()} ${a.currency}`).join(' / ') || 'APC applies'
      : 'No APC — free to publish',
    hasWaiver: Boolean(b.waiver?.has_waiver),
    weeks: b.publication_time_weeks || null,
    subjects: subjectsAll.slice(0, 3),
    subjectsAll,
    keywords: (b.keywords || []).map(String).slice(0, 12),
    license: (b.license || []).map((l) => l.type).join(', '),
    url: (b.ref?.journal) || '',
    citedness: null,
    hIndex: null,
    worksCount: null,
    inDoaj: true,
  };
}

async function doaj(query) {
  const res = await fetch(`https://doaj.org/api/search/journals/${encodeURIComponent(query)}?pageSize=50`);
  if (!res.ok) throw new Error('DOAJ could not be reached — check your connection.');
  const data = await res.json();
  return (data.results || []).map(journalFrom);
}

/**
 * The search words as fields: "infants feeding growth" becomes
 * (pediatrics OR child OR infant …) AND (nutrition OR feeding OR growth …).
 * Words that belong to no known field are left out. Null when none fit.
 */
export function fieldQuery(words) {
  const groups = [...new Set(words.flatMap(groupsOf))];
  if (!groups.length) return null;
  return groups.map((g) => `(${SAME_FIELD[g].join(' OR ')})`).join(' AND ');
}

const quote = (w) => w.replace(/[^\p{L}\p{N}-]/gu, '');

/**
 * Journals for the given words. DOAJ needs every word to appear, so a long list
 * ("infants feeding growth risk orphanage") finds nothing. So the words are also
 * searched as fields (see fieldQuery), and, when that still finds few, any of the
 * words in a journal's title or keywords. Journals are then ranked by how many of
 * the words their title, subjects and keywords cover, and those that cover none
 * are dropped when enough others do.
 */
const HEALTH_FIELD = /medic|pediatr|paediatr|child health|nutrition|food|diet|nurs|health|hygiene|public aspects|gyn|obstet|infect|disease|pharm|epidemiol|dent|surgery|physiolog|patholog|growth|neonat|matern/i;
const OTHER_FIELD = /educat|psycholog|school|teach|theolog|islam|religio|linguist|literature|law|econom|politic|philosoph|histor/i;

/** A journal whose subjects are all outside health, in a field like education or religion. */
export function offField(journal) {
  const subjects = journal?.subjectsAll?.length ? journal.subjectsAll : journal?.subjects || [];
  const text = [journal?.title || '', ...subjects].join(' | ');
  return subjects.some((s) => OTHER_FIELD.test(s)) && !HEALTH_FIELD.test(text);
}

export async function searchJournals(keywords) {
  const words = keywords.trim().split(/\s+/).map(quote).filter(Boolean).slice(0, 6);
  const seen = new Set();
  let journals = [];
  const add = (list) => {
    for (const j of list) {
      const key = j.title.toLowerCase();
      if (!seen.has(key)) { seen.add(key); journals.push(j); }
    }
  };
  add(await doaj(words.join(' ')));
  const fields = words.length > 1 || !journals.length ? fieldQuery(words) : null;
  if (fields && journals.length < 25) add(await doaj(fields));
  if (journals.length < 5 && words.length > 1) {
    const any = `(${words.join(' OR ')})`;
    add(await doaj(`bibjson.title:${any} OR bibjson.keywords:${any}`));
  }
  // A health search gets health journals: one that only publishes education, psychology,
  // religion or the like is left out (live 1.0.85: "Child Education Journal" for an infant feeding paper).
  if (!words.some((w) => OTHER_FIELD.test(w))) journals = journals.filter((j) => !offField(j));
  for (const j of journals) j.match = wordsMatch(words, j);
  const covering = journals.filter((j) => j.match > 0);
  if (covering.length >= 5) journals = covering;
  journals = journals.sort((a, b) => b.match - a.match).slice(0, 60);
  await enrichWithOpenAlex(journals);
  return journals;
}

/** Citation signals from OpenAlex, looked up by each journal's ISSN. */
async function enrichWithOpenAlex(journals) {
  const all = [...new Set(journals.flatMap((j) => j.issns))];
  const byIssn = new Map();
  try {
    for (let i = 0; i < all.length; i += 50) {
      const res = await fetch(
        `https://api.openalex.org/sources?filter=issn:${all.slice(i, i + 50).join('|')}&per-page=100&select=display_name,issn_l,issn,summary_stats,works_count`,
      );
      if (!res.ok) break; // quality signals are a bonus, never a blocker
      const data = await res.json();
      for (const source of data.results || []) {
        for (const issn of [source.issn_l, ...(source.issn || [])].filter(Boolean)) {
          byIssn.set(issn.replace('-', '').toUpperCase(), source);
        }
      }
    }
  } catch { /* offline or rate-limited: DOAJ data still stands */ }
  for (const journal of journals) {
    const match = journal.issns
      .map((issn) => byIssn.get(String(issn).replace('-', '').toUpperCase()))
      .find(Boolean);
    if (match) {
      journal.citedness = match.summary_stats?.['2yr_mean_citedness'] ?? null;
      journal.hIndex = match.summary_stats?.h_index ?? null;
      journal.worksCount = match.works_count ?? null;
    }
  }
}

/** True when OpenAlex gave this journal any citation figures. */
export const hasCitationData = (journal) => journal.citedness != null || journal.hIndex != null;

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
      return list.sort((a, b) => b.score - a.score || price(a) - price(b));
    case 'match':
    default:
      return list.sort((a, b) => (b.match ?? 0) - (a.match ?? 0) || b.score - a.score || price(a) - price(b));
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
