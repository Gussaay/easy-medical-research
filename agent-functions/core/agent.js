// The research agent, end to end, with its outside parts passed in so the
// Cloud Function and the test runner share one path:
//   question -> vector search (top 20) + keyword search (top 20)
//   -> RRF fusion -> hard-term filter -> LLM rerank -> best 8 passages
//   -> answer with a citation and a quote on every sentence
//   -> quote check (0.9) and reference check -> what the app shows.
import { hardTerms } from './text.js';
import { keywordTerms, isArabic } from './query.js';
import { search } from './bm25.js';
import { rrf, hardTermFilter } from './fuse.js';
import { rerankPrompt, readRerank, answerPrompt, readJson } from './prompts.js';
import { checkAnswer } from './checks.js';

/**
 * deps: {
 *   vectorSearch(question, k) -> [{ id, text, section, paperId, translate, similarity }]
 *   index                     -> BM25 index (bm25.js)
 *   getPassages(ids)          -> Map(id -> passage)
 *   llm(prompt, purpose)      -> { text, inTokens, outTokens, model, provider }
 *   papers                    -> { [paperId]: { title, journal, year, doi, url, licence } }
 * }
 */
export async function retrieve(question, deps, { rerank = true, k = 20, keep = 8 } = {}) {
  const t0 = Date.now();
  const hard = hardTerms(question);
  const kwTerms = keywordTerms(question);
  const [vec, kw] = await Promise.all([deps.vectorSearch(question, k), Promise.resolve(deps.index ? search(deps.index, kwTerms, k) : [])]);
  const fused = rrf([vec.map((v) => v.id), kw.map((x) => x.id)]).slice(0, 30);
  const have = new Map(vec.map((v) => [v.id, v]));
  const need = fused.map((f) => f.id).filter((id) => !have.has(id));
  if (need.length) for (const [id, p] of await deps.getPassages(need)) have.set(id, p);
  const cands = fused.map((f) => ({ ...have.get(f.id), id: f.id, fused: f.score })).filter((c) => c.text);
  const { list, missing } = hardTermFilter(cands, hard, (c) => c.text);
  let top = list.slice(0, k);
  const usage = [];
  if (rerank && deps.llm && top.length > keep) {
    try {
      const r = await deps.llm(rerankPrompt(question, top, keep), 'rerank');
      usage.push(r);
      const order = readRerank(r.text, top.length);
      if (order.length) top = [...order.map((i) => top[i]), ...top.filter((_, i) => !order.includes(i))];
    } catch { /* keep the fused order */ }
  }
  const bestSim = vec.length ? Math.max(...vec.map((v) => v.similarity ?? 0)) : 0;
  return { passages: top.slice(0, keep), missing, hard, kwTerms, bestSim, keywordHits: kw.length, usage, ms: Date.now() - t0, debug: { vector: vec.map((v) => v.id), keyword: kw.map((x) => x.id) } };
}

export function labelled(passages, papers) {
  return passages.map((p, i) => {
    const paper = papers[p.paperId] || {};
    return { label: `P${i + 1}`, id: p.id, paperId: p.paperId, section: p.section, text: p.text, translate: p.translate !== false && paper.translate !== false, title: paper.title || '', year: paper.year };
  });
}

export async function answer(question, deps, opts = {}) {
  const found = await retrieve(question, deps, opts);
  const language = isArabic(question) ? 'Arabic' : 'English';
  const usage = [...found.usage];
  if (!found.passages.length || (opts.minSimilarity && found.bestSim < opts.minSimilarity && !found.keywordHits)) {
    return { question, language, noEvidence: true, sentences: [], references: [], dropped: [], gaps: '', found, usage };
  }
  const passages = labelled(found.passages, deps.papers);
  const r = await deps.llm(answerPrompt(question, passages, language, found.missing), 'answer');
  usage.push(r);
  const parsed = readJson(r.text);
  const checked = checkAnswer(parsed || { no_evidence: true }, passages, deps.papers);
  return { question, language, ...checked, unreadable: !parsed, passages, found, usage };
}
