// Experimental, opt-in one-hop lexical lane. Uses existing BM25 postings only.
// An entity match is a retrieval hint, NOT evidence of a medical claim.
import { search } from './bm25.js';
import { terms, foldArabic } from './text.js';
import { keywordTerms } from './query.js';

const MULTI = /\b(?:two|both|multiple|different|independent|separate)\s+(?:\w+\s+){0,2}(?:sources|studies|papers|trials|documents|articles)\b|\b(?:companion|linked|associated|corresponding)\s+(?:\w+\s+){0,2}(?:document|paper|study|trial|protocol|report|appendix)\b|\b(?:guideline|recommendation)s?\b.{0,120}\b(?:and|plus|alongside|compare|versus)\b.{0,80}\b(?:trial|stud(?:y|ies)|paper)s?\b|\b(?:trial|study|paper)s?\b.{0,120}\b(?:and|plus|alongside|compare|versus)\b.{0,80}\b(?:guideline|recommendation)s?\b|\b(?:protocol|registration)\b.{0,100}\b(?:and|with|versus)\b.{0,70}\b(?:result|finding)s?\b/i;
const LINKED = /\b(?:companion|linked|associated|corresponding)\s+(?:\w+\s+){0,2}(?:document|paper|study|trial|protocol|report|appendix)\b|\b(?:protocol|registration)\b.{0,100}\b(?:and|with|versus)\b.{0,70}\b(?:result|finding)s?\b/i;
const INDEPENDENT = /\b(?:independent|different|separate)\s+(?:\w+\s+){0,2}(?:studies|trials|sources|papers)\b/i;
const AR_MULTI = /مصدرين|مصدران|دراستين|دراستان|بحثين|بحثان|دراسات متعدده|مصادر متعدده|دراسات مستقله|دراسه مرتبطه|البروتوكول.{0,70}النتائج/;
const GENERIC = new Set('research record result results report clinical medical health data method methods figure table group trial protocol intervention sample analysis study participant enrollment documentation follow-up implementation measurement outcome observation synthetic investigation appendix'.split(' ').flatMap(terms));
const ID_PATTERN = /\b(?:NCT\d{8}|ISRCTN\d{8}|ACTRN\d{14}|ChiCTR\d{10})\b/gi;
const registryIds = (s) => new Set((String(s || '').match(ID_PATTERN) || []).map(x => x.toLowerCase()));
const paperOf = (id) => String(id).split('#')[0];
const srcText = (p, papers) => `${papers[p.paperId]?.title || ''} ${p.text || ''}`;
const allowed = (p) => p && !p.register && !p.superseded && !p.retracted && p.servable !== false && p.sourceClass !== 'OTHER';
export function bridgeIntent(question) {
  const q = String(question || '').slice(0, 3000);
  return MULTI.test(q) || AR_MULTI.test(foldArabic(q));
}
function df(index, term) {
  // BM25 prepares its map during the first keyword search. No new index.
  const i = index._term?.get(term);
  return i === undefined ? 0 : index.offsets[i+1] - index.offsets[i];
}
export function bridgeCandidates(question, index, seeds, papers, limit = 3, { gate = true } = {}) {
  // gate:false is only for the offline 'open' arm: the lane runs without the wording check.
  if (!index || (gate && !bridgeIntent(question)) || !seeds?.length || !index._term) return [];
  const atMost = Math.max(0, Math.min(3, Number(limit) || 0));
  if (!atMost) return [];
  const omit = new Set(keywordTerms(question));
  const seedPapers = new Set(seeds.map(p=>p.paperId));
  const maxDf = Math.max(4, Math.min(2000, Math.ceil(index.ids.length * .03)));
  const candidates = new Map();
  for (const [rank, p] of seeds.slice(0,5).entries()) {
    if (!allowed(papers[p.paperId])) continue;
    const title = papers[p.paperId]?.title || '';
    const titleTerms = new Set(terms(title));
    const text = srcText(p,papers).slice(0,2500);
    const registry = registryIds(text);
    for (const t of new Set(terms(text))) {
      if (omit.has(t) || GENERIC.has(t) || (!registry.has(t) && !/^[a-z]{5,35}$/.test(t))) continue;
      const frequency = df(index,t);
      if (frequency < 2 || frequency > maxDf) continue;
      const score=(registry.has(t)?100:0)+(titleTerms.has(t)?3:0)+Math.log(index.ids.length/frequency)-rank*.3;
      if ((candidates.get(t) ?? -Infinity)<score) candidates.set(t,score);
    }
  }
  const query = [...candidates].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,5).map(([t])=>t);
  if (!query.length) return [];
  const found=[]; const seenPapers=new Set(seedPapers);
  for (const hit of search(index, query, 40)) {
    const pid=paperOf(hit.id);
    if (seenPapers.has(pid) || !allowed(papers[pid])) continue;
    seenPapers.add(pid); found.push(hit.id);
    if (found.length>=atMost) break;
  }
  return found;
}
export function linkedCompanion(question, candidate, seeds, papers) {
  if (!LINKED.test(question) || INDEPENDENT.test(question) || !candidate || !allowed(papers[candidate.paperId])) return false;
  const targetFacet = /\b(?:companion|appendix|protocol|registration|methods?|implementation|workflow|verification|report|results?|findings?)\b/i;
  if (!targetFacet.test(`${papers[candidate.paperId]?.title || ''} ${candidate.section || ''}`)) return false;
  const ids=registryIds(srcText(candidate,papers));
  return ids.size > 0 && seeds.some(p=>p.paperId!==candidate.paperId && allowed(papers[p.paperId]) && [...registryIds(srcText(p,papers))].some(id=>ids.has(id)));
}
