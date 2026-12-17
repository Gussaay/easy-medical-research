// Collections as the AI's sources for one chapter. Each thesis chapter can
// take one Library tag; the AI then reads only the papers with that tag when
// it checks the chapter, and @cite offers those papers first. The AI check is
// the same one "Find support for a sentence" uses (cite.js): it may say which
// paper backs a sentence only with the paper's own words, and a quote that is
// not in the abstract is dropped. It never writes new text or adds a source.
// Pure: no network and no storage here.
import { quoteIn } from './cite.js';
import { cleanTags } from './recordQuality.js';

/** The Library's tags, with how many papers carry each, most used first. */
export function libraryTags(library = []) {
  // "Anaemia" and "anaemia" are one collection, shown as first written.
  const counts = new Map();
  for (const p of library) {
    for (const t of cleanTags(p?.tags || [])) {
      const k = t.toLowerCase();
      const had = counts.get(k);
      counts.set(k, { tag: had?.tag || t, count: (had?.count || 0) + 1 });
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/** The papers in one collection (case-insensitive tag). */
export function papersFor(library = [], tag = '') {
  const want = String(tag || '').trim().toLowerCase();
  if (!want) return [];
  return library.filter((p) => cleanTags(p?.tags || []).some((t) => t.toLowerCase() === want));
}

const flat = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/** The collection as the AI reads it: numbered papers with title, year and abstract, within `max` characters. */
export function collectionContext(papers = [], max = 14000) {
  const usable = papers.filter((p) => p?.title);
  if (!usable.length) return '';
  const share = Math.max(300, Math.floor(max / usable.length) - 60);
  return usable.map((p, i) => {
    const abs = flat(p.abstract);
    return `[P${i + 1}] ${flat(p.title)} (${p.year || 'n.d.'})\n${abs ? (abs.length > share ? `${abs.slice(0, share).replace(/\s+\S*$/, '')} …` : abs) : '(no abstract saved)'}`;
  }).join('\n\n').slice(0, max);
}

/** The prompt: which sentences of the chapter do these papers back, with the exact words. */
export function collectionCheckPrompt(chapter, papers = []) {
  return `A medical student is writing the thesis chapter below. They chose these papers as the only sources for it.
For each sentence of the chapter that states a fact from the literature, say which paper backs it, copying the exact words from that paper's abstract. Use only the papers listed; do not name any other source, and do not write new text.
Reply with JSON only: {"supported":[{"sentence":"the chapter's sentence, copied exactly","paper":"P1","quote":"the abstract's exact words"}],"unsupported":["a chapter sentence that states a fact none of these papers backs, copied exactly"]}.

Chapter: ${flat(chapter?.title)}
${String(chapter?.body || '').slice(0, 9000)}

Papers:
${collectionContext(papers)}`;
}

/** The reply, keeping only what can be checked: the sentence is in the chapter and the quote is in that paper's abstract. */
export function collectionCheckFromReply(json, chapter, papers = []) {
  const body = flat(chapter?.body).toLowerCase();
  const inChapter = (s) => flat(s).length >= 15 && body.includes(flat(s).toLowerCase());
  const supported = [];
  let dropped = 0;
  for (const x of Array.isArray(json?.supported) ? json.supported : []) {
    const n = Number(String(x?.paper || '').replace(/\D/g, ''));
    const paper = papers[n - 1];
    const quote = paper ? quoteIn(paper.abstract, x?.quote) : '';
    if (paper && quote && inChapter(x?.sentence)) supported.push({ sentence: flat(x.sentence), paper, quote });
    else dropped += 1;
  }
  const unsupported = (Array.isArray(json?.unsupported) ? json.unsupported : []).filter((s) => typeof s === 'string' && inChapter(s)).map(flat);
  return { supported, unsupported, dropped };
}
