// A database that does not answer shows the browser's own words ("Failed to fetch",
// "Load failed", "NetworkError…"), seen on the live Literature page, 16 Dec 2026.
// This turns them into a sentence that says what happened and what to do.

const NETWORK = /failed to fetch|load failed|networkerror|network request failed|fetch failed|err_|timed? ?out|429|too many requests|503|502/i;

export function isNetworkError(e) {
  return NETWORK.test(String(e?.message || e || ''));
}

/** Plain words for a search that did not answer. other names a source to try instead. */
export function searchError(e, source, other, arabic = false) {
  if (!isNetworkError(e)) return String(e?.message || e || '');
  if (arabic) return `لم يستجب ${source} هذه المرة. جرّب مرة أخرى بعد دقيقة${other ? `، أو ابحث في ${other}` : ''}.`;
  return `${source} did not answer this time. Try again in a minute${other ? `, or search ${other} instead` : ''}.`;
}
