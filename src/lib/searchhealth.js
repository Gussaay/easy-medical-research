// Admin > Search: is the library search working well? Adds up the daily counts the
// server writes (agentUsage/{day}, agent-functions/core/trace.js). Numbers only: no
// question text is ever stored.

const n = (x) => Number(x) || 0;

/** days: the agentUsage documents, any order -> totals and one row per day, oldest first. */
export function searchHealth(days = []) {
  const rows = [...days].filter((d) => d?.day).sort((a, b) => (a.day < b.day ? -1 : 1)).map((d) => ({
    day: d.day, searches: n(d.searches), empty: n(d.searchesEmpty),
  }));
  const sum = (k) => days.reduce((s, d) => s + n(d?.[k]), 0);
  const searches = sum('searches');
  const timed = sum('timed');
  const ran = timed - sum('searchCacheHits');
  const share = (x, of) => (of > 0 ? Math.round((x / of) * 100) : null);
  return {
    rows, searches, timed,
    empty: sum('searchesEmpty'), emptyShare: share(sum('searchesEmpty'), searches),
    meanMs: timed ? Math.round(sum('msTotal') / timed) : null,
    // the vector and the lookup are timed only when the search really ran
    embedMs: ran > 0 ? Math.round(sum('ms_embed') / ran) : null,
    retrieveMs: ran > 0 ? Math.round(sum('ms_retrieve') / ran) : null,
    slow: sum('latSlow'), slowShare: share(sum('latSlow'), timed),
    cached: sum('searchCacheHits'), cachedShare: share(sum('searchCacheHits'), timed),
    coldStarts: sum('coldStarts'), keywordOnly: sum('keywordOnly'),
  };
}

export const seconds = (ms) => (ms == null ? '–' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
