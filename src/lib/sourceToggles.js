// Per-session source toggles for "Ask the evidence" (waiting list, 17 Dec):
// the researcher turns a database off for this session only. At least one
// stays on. Kept in sessionStorage, so a new session starts with all on.
export const ASK_SOURCES = [
  { id: 'pubmed', name: 'PubMed' },
  { id: 'scholar', name: 'Semantic Scholar' },
  { id: 'openalex', name: 'OpenAlex' },
  { id: 'europepmc', name: 'Europe PMC' },
];
const KEY = 'era:ask-sources';

export function readSources(storage = globalThis.sessionStorage) {
  try {
    const saved = JSON.parse(storage?.getItem(KEY) || 'null');
    const on = Array.isArray(saved) ? saved.filter((id) => ASK_SOURCES.some((s) => s.id === id)) : [];
    return on.length ? on : ASK_SOURCES.map((s) => s.id);
  } catch { return ASK_SOURCES.map((s) => s.id); }
}

/** Turn one source on or off; the last one on cannot be turned off. */
export function toggleSource(on = [], id) {
  if (on.includes(id)) return on.length > 1 ? on.filter((x) => x !== id) : on;
  return [...on, id];
}

export function saveSources(on, storage = globalThis.sessionStorage) {
  try { storage?.setItem(KEY, JSON.stringify(on)); } catch { /* private mode */ }
}
