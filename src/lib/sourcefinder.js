// Finds sources for the sentences that need one, by itself: the papers already saved in the
// project first, then the child health library (searched by meaning), then PubMed and the others.
// Each paper comes with the passage that says what the sentence says, and the best one leads.
// What was found is kept on the device, so a sentence is searched once.
import { claimQuery } from './fixes.js';
import { supportSentences } from './cite.js';
import { getStore, setStore } from './store.js';
import { wordsKey } from './onecheck.js';

export const findsKey = (projectId) => `sourceFinds:${projectId}`;

const STOP = new Set('the and for with from that this were was are has have had been their than which among into also more less such these those using used study studies children child infants infant patients years months between after before during about other there where when while within without however found shown reported'.split(' '));
const stems = (t) => new Set(String(t || '').toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/[\s-]+/).filter((w) => w.length > 3 && !STOP.has(w)).map((w) => w.slice(0, 6)));

/** How much of the sentence a passage speaks of, 0 to 1. */
export function overlap(claim, passage) {
  const want = [...stems(claim)];
  if (!want.length) return 0;
  const have = stems(passage);
  return want.filter((w) => have.has(w)).length / want.length;
}

/** The sentences of a passage that say it, best first, or the passage's own opening when none stands out. */
export function bestPassage(text, claim) {
  const flat = String(text || '').replace(/\s+/g, ' ').trim();
  if (!flat) return '';
  const [best] = supportSentences(flat, claim, 1);
  return best || '';
}

export const CLOSE = 0.45;
export const NEAR = 0.25;
/** 'close' | 'near' | 'weak': how the passage reads against the sentence. Never "it supports it": the author reads it. */
export const matchLevel = (score) => (score >= CLOSE ? 'close' : score >= NEAR ? 'near' : 'weak');

const doiOf = (p) => String(p?.doi || '').toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, '');
const titleKey = (p) => String(p?.title || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 70);

/** One list from every place asked: each paper once, with its passage, the best match first. */
export function rankSources(claim, { saved = [], library = [], web = [] } = {}, max = 5) {
  const rows = [
    ...saved.map((p) => ({ p, from: 'saved', text: p.abstract })),
    ...library.map((p) => ({ p, from: 'library', text: p.libraryQuote })),
    ...web.map((p) => ({ p, from: 'web', text: p.abstract })),
  ].map(({ p, from, text }) => {
    const passage = bestPassage(text, claim) || (from === 'library' ? String(text || '').replace(/\s+/g, ' ').trim().slice(0, 420) : '');
    const score = overlap(claim, passage);
    // The library is searched by meaning, so its passage counts even when it uses other words.
    return { ...p, from, passage, score: from === 'library' ? Math.max(score, NEAR) + 0.05 : score, abstract: String(p.abstract || '').slice(0, 3000), libraryQuote: undefined, raw: undefined };
  });
  const seen = new Set();
  return rows.sort((a, b) => b.score - a.score)
    .filter((r) => (r.from !== 'saved' || r.score >= NEAR))
    .filter((r) => { const ks = [doiOf(r), titleKey(r)].filter(Boolean); if (!ks.length || ks.some((k) => seen.has(k))) return false; ks.forEach((k) => seen.add(k)); return true; })
    .slice(0, max);
}

/** The saved finds of a project: { sentenceKey: { at, papers } }. */
export const savedFinds = (projectId) => getStore(findsKey(projectId), {}) || {};

const slim = (p) => ({
  id: p.id, title: p.title, authors: (p.authors || []).slice(0, 8), year: p.year, journal: p.journal, volume: p.volume, issue: p.issue, pages: p.pages,
  doi: p.doi, pmid: p.pmid, url: p.url, source: p.source, from: p.from, passage: p.passage, score: p.score, abstract: p.abstract,
});

/** Searches for one sentence. ask: { library(sentence), web(query) } so tests need no network. */
export async function findSources(claim, { saved = [], ask, query = '' }) {
  const [lib, web] = await Promise.allSettled([query ? Promise.resolve([]) : ask.library(claim), ask.web(query || claimQuery(claim))]);
  const found = rankSources(claim, {
    saved: query ? [] : saved, library: lib.status === 'fulfilled' ? lib.value : [], web: web.status === 'fulfilled' ? web.value : [],
  }).map(slim);
  if (!found.length && web.status === 'rejected') throw web.reason;
  return found;
}

/** Searches sentence after sentence, two at a time, keeping each result as it comes. */
export async function findForAll(projectId, sentences, { ask, saved = [], stop = () => false, onStep = () => {} }) {
  const todo = sentences.filter((s) => !savedFinds(projectId)[wordsKey(s)]);
  let next = 0;
  let done = 0;
  const failed = {};
  const worker = async () => {
    while (next < todo.length && !stop()) {
      const s = todo[next]; next += 1;
      try {
        const papers = await findSources(s, { ask, saved });
        setStore(findsKey(projectId), { ...savedFinds(projectId), [wordsKey(s)]: { at: Date.now(), papers } });
      } catch (e) { failed[wordsKey(s)] = e?.message || String(e); }
      done += 1;
      onStep({ done, total: todo.length, failed: { ...failed } });
    }
  };
  onStep({ done: 0, total: todo.length, failed });
  await Promise.all([worker(), worker()]);
  return failed;
}

/** Keeps what a search with the author's own words found, in place of the automatic one. */
export function keepFind(projectId, sentence, papers) {
  setStore(findsKey(projectId), { ...savedFinds(projectId), [wordsKey(sentence)]: { at: Date.now(), papers } });
}
