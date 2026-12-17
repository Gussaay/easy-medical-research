// Real journal styles through Citation.js + CSL (MIT): thousands of
// styles exist; we fetch the chosen style's XML from the CSL
// repository at runtime and register it, so the app stays light.
// Our hand-rolled five styles remain the instant default.
import { bibtex } from './citations.js';

// citation-js is heavy, so it loads lazily the first time a journal
// style is actually requested — the rest of the app stays light.
let engine = null;
async function loadEngine() {
  if (!engine) {
    const core = await import('@citation-js/core');
    await import('@citation-js/plugin-csl');
    await import('@citation-js/plugin-bibtex');
    engine = core;
  }
  return engine;
}

export const JOURNAL_STYLES = [
  { id: 'the-lancet', name: 'The Lancet' },
  { id: 'the-bmj', name: 'BMJ' },
  { id: 'jama', name: 'JAMA' },
  { id: 'the-new-england-journal-of-medicine', name: 'NEJM' },
  { id: 'nature', name: 'Nature' },
  { id: 'pediatrics', name: 'Pediatrics' },
  { id: 'archives-of-disease-in-childhood', name: 'Archives of Disease in Childhood' },
  { id: 'plos-medicine', name: 'PLOS Medicine' },
  { id: 'bmc-medicine', name: 'BMC Medicine' },
  { id: 'cochrane', name: 'Cochrane' },
  { id: 'american-medical-association', name: 'AMA (CSL)' },
  { id: 'vancouver', name: 'Vancouver (CSL)' },
  { id: 'apa', name: 'APA (CSL)' },
  { id: 'elsevier-harvard', name: 'Elsevier Harvard' },
  { id: 'chicago-author-date', name: 'Chicago (author–date, CSL)' },
  { id: 'chicago-note-bibliography', name: 'Chicago (notes and bibliography, CSL)' },
];

const registered = new Set(['apa', 'vancouver', 'harvard1']);

async function fetchStyleXml(styleId) {
  // Independent styles live at the repo root; journal styles are
  // usually "dependent" — a small file pointing at a parent style.
  const bases = [
    'https://cdn.jsdelivr.net/gh/citation-style-language/styles@master',
    'https://raw.githubusercontent.com/citation-style-language/styles/master',
  ];
  for (const base of bases) {
    for (const path of [`${styleId}.csl`, `dependent/${styleId}.csl`]) {
      try {
        const res = await fetch(`${base}/${path}`);
        if (!res.ok) continue;
        const xml = await res.text();
        if (!xml.includes('<style')) continue;
        const parent = xml.match(/independent-parent"\s+href="https?:\/\/www\.zotero\.org\/styles\/([a-z0-9-]+)"/)?.[1];
        if (parent && parent !== styleId) return fetchStyleXml(parent);
        return xml;
      } catch { /* try the next mirror */ }
    }
  }
  return null;
}

async function ensureStyle(styleId) {
  if (registered.has(styleId)) return;
  const { plugins } = await loadEngine();
  const xml = await fetchStyleXml(styleId);
  if (!xml) throw new Error(`Could not load the ${styleId} style — check your connection and try again.`);
  plugins.config.get('@csl').styles.add(styleId, xml);
  registered.add(styleId);
}

/** Format papers as a bibliography in a real CSL journal style. */
export async function cslBibliography(papers, styleId) {
  const { Cite } = await loadEngine();
  await ensureStyle(styleId);
  const cite = new Cite(papers.map(bibtex).join('\n\n'));
  return cite.format('bibliography', { format: 'text', style: styleId, lang: 'en-US' }).trim();
}
