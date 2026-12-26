// Finds sources for the sentences that need one, by itself: the papers already saved in the
// project first, then the child health library (searched by meaning), then PubMed and the others.
// Each paper comes with the passage that says what the sentence says, and the best one leads.
// What was found is kept on the device, so a sentence is searched once.
import { claimQuery } from './fixes.js';
import { tellingStems, tellingWords } from './stems.js';
import { supportSentences } from './cite.js';
import { getStore, setStore } from './store.js';
import { wordsKey } from './onecheck.js';

export const findsKey = (projectId) => `sourceFinds:${projectId}`;

const figures = (t) => new Set((String(t || '').match(/\d+(?:\.\d+)?(?=\s?(?:%|percent|per cent))/g) || []).map(Number));

/** The sentences of a passage that say it, best first, or '' when none stands out. */
export function bestPassage(text, claim) {
  const flat = String(text || '').replace(/\s+/g, ' ').trim();
  if (!flat) return '';
  const [best] = supportSentences(flat, claim, 1);
  return best || '';
}

export const CLOSE = 0.6;
export const NEAR = 0.3;
/** 'close' | 'near' | 'weak': how the passage reads against the sentence. Never "it supports it": the author reads it. */
export const matchLevel = (score) => (score >= CLOSE ? 'close' : score >= NEAR ? 'near' : 'weak');

/**
 * How near a paper's words are to a sentence, 0 to 1; 0 when it is about something else. Only telling
 * words count, the words two texts must share grow with the sentence, and the paper itself has to be on
 * the subject: one telling word of the sentence stands in its title.
 */
export function nearness(claim, passage, title = '', bySense = false) {
  const want = [...tellingStems(claim)];
  if (!want.length || !passage) return 0;
  const have = tellingStems(passage);
  const inTitle = tellingStems(title);
  const hits = want.filter((w) => have.has(w)).length;
  const titled = want.filter((w) => inTitle.has(w)).length;
  const least = Math.min(want.length, 2);
  // The library is searched by meaning, so a word of the title may stand for one of the passage.
  if (bySense ? want.filter((w) => have.has(w) || inTitle.has(w)).length < least || !hits : hits < least) return 0;
  if (title && !titled) return 0;
  const share = hits / want.length;
  const f = figures(claim);
  const sameFigure = [...figures(passage)].some((n) => f.has(n));
  const score = share + Math.min(titled, 2) * 0.08 + (sameFigure ? 0.2 : 0);
  if (score < (bySense ? 0.25 : NEAR)) return 0;
  // "Says much the same" is only said of three telling words or more, or of the very figure.
  return Math.min(hits >= 3 || (sameFigure && hits >= 2) ? 1 : CLOSE - 0.01, Math.max(score, NEAR));
}

const doiOf = (p) => String(p?.doi || '').toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, '');
const titleKey = (p) => String(p?.title || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 70);

/** One list from every place asked: each paper once, with its passage, the best match first. A paper on something else, or newer than `until`, is never in it. */
export function rankSources(claim, { saved = [], library = [], web = [] } = {}, max = 5, until = 0) {
  const rows = [
    ...saved.map((p) => ({ p, from: 'saved', text: p.abstract })),
    ...library.map((p) => ({ p, from: 'library', text: p.libraryQuote })),
    ...web.map((p) => ({ p, from: 'web', text: p.abstract })),
  ].filter(({ p }) => p && !p.retracted && notAfter(p, until)).map(({ p, from, text }) => {
    const passage = bestPassage(text, claim) || (from === 'library' ? String(text || '').replace(/\s+/g, ' ').trim().slice(0, 420) : '');
    const score = nearness(claim, passage, p.title, from === 'library');
    return { ...p, from, passage, score: score && Math.min(1, score + (from === 'web' ? 0 : 0.02)), abstract: String(p.abstract || '').slice(0, 3000), libraryQuote: undefined, raw: undefined };
  }).filter((r) => r.score > 0);
  const seen = new Set();
  return rows.sort((a, b) => b.score - a.score)
    .filter((r) => { const ks = [doiOf(r), titleKey(r)].filter(Boolean); if (!ks.length || ks.some((k) => seen.has(k))) return false; ks.forEach((k) => seen.add(k)); return true; })
    .slice(0, max);
}

/** Whether a paper was out by a year. One whose year is not known cannot be shown to be, so it is left out. */
export const notAfter = (p, until) => !until || (Number(p?.year) > 0 && Number(p.year) <= until);

/** The searches for a sentence, the narrow one first: its telling words, then the first three of them. */
export function queriesFor(sentence) {
  const list = tellingWords(sentence);
  const all = [list.slice(0, 5), list.slice(0, 3), [...list].sort((a, b) => b.length - a.length).slice(0, 3)].map((l) => l.join(' ')).filter(Boolean);
  return [...new Set(all.length ? all : [claimQuery(sentence)])];
}

// A change to how papers are judged makes the older finds void: they are searched again.
const RULES = 2;
/** The saved finds of a project: { sentenceKey: { at, papers } }, those searched under the rules and the year of today. */
export function currentFinds(all, until = 0) {
  return Object.fromEntries(Object.entries(all || {}).filter(([, v]) => v?.v === RULES && (v.until || 0) === until));
}
export const savedFinds = (projectId, until = 0) => currentFinds(getStore(findsKey(projectId), {}), until);
const keep = (projectId, sentence, papers, until) => setStore(findsKey(projectId), { ...(getStore(findsKey(projectId), {}) || {}), [wordsKey(sentence)]: { at: Date.now(), v: RULES, until, papers } });

const slim = (p) => ({
  id: p.id, title: p.title, authors: (p.authors || []).slice(0, 8), year: p.year, journal: p.journal, volume: p.volume, issue: p.issue, pages: p.pages,
  doi: p.doi, pmid: p.pmid, url: p.url, source: p.source, from: p.from, passage: p.passage, score: p.score, abstract: p.abstract,
});

/** Searches for one sentence. ask: { library(sentence), web(query, until) } so tests need no network. */
export async function findSources(claim, { saved = [], ask, query = '', until = 0 }) {
  const queries = query ? [query] : queriesFor(claim);
  const [lib, first] = await Promise.allSettled([query ? Promise.resolve([]) : ask.library(claim), ask.web(queries[0], until)]);
  const library = lib.status === 'fulfilled' ? lib.value : [];
  let web = first.status === 'fulfilled' ? first.value : [];
  const rank = () => rankSources(claim, { saved: query ? [] : saved, library, web }, 5, until).map(slim);
  let found = rank();
  // Nothing on the point yet: wider words, one search after the other.
  for (const q of queries.slice(1)) {
    if (found.length || first.status === 'rejected') break;
    try { web = [...web, ...await ask.web(q, until)]; } catch { break; }
    found = rank();
  }
  if (!found.length && first.status === 'rejected') throw first.reason;
  return found;
}

/** Searches sentence after sentence, two at a time, keeping each result as it comes. */
export async function findForAll(projectId, sentences, { ask, saved = [], until = 0, stop = () => false, onStep = () => {} }) {
  const have = savedFinds(projectId, until);
  const todo = sentences.filter((s) => !have[wordsKey(s)]);
  let next = 0;
  let done = 0;
  const failed = {};
  const worker = async () => {
    while (next < todo.length && !stop()) {
      const s = todo[next]; next += 1;
      try { keep(projectId, s, await findSources(s, { ask, saved, until }), until); } catch (e) { failed[wordsKey(s)] = e?.message || String(e); }
      done += 1;
      onStep({ done, total: todo.length, failed: { ...failed } });
    }
  };
  onStep({ done: 0, total: todo.length, failed });
  await Promise.all([worker(), worker()]);
  return failed;
}

/** Keeps what a search with the author's own words found, in place of the automatic one. */
export const keepFind = keep;

/**
 * The year of the paper: the last one on its title page, or that of its newest reference where that is
 * later; this year when the title page has none, because the paper is then still being written.
 */
export function paperYear(text, references = [], now = new Date()) {
  const thisYear = now.getFullYear();
  const all = String(text || '');
  const stop = all.search(/^\s*(?:abstract|dedication|acknowledge?ments?|contents|table of contents|introduction|chapter\s+(?:one|1))\b/im);
  const front = all.slice(0, Math.min(stop > 0 ? stop : 700, 2500));
  const years = (s) => (String(s).match(/\b(?:19|20)\d\d\b/g) || []).map(Number).filter((y) => y >= 1980 && y <= thisYear);
  const page = years(front);
  if (!page.length) return thisYear;
  const cited = references.map((r) => Number(r?.year) || 0).filter((y) => y > 0 && y <= thisYear);
  return Math.max(...page, ...cited);
}
