// Literature sources, all free and keyless from the browser:
// Semantic Scholar (every field), PubMed (medicine), Crossref (DOI
// lookup). Everything normalises to one paper shape for the citation
// engine and the library.

import { plainText } from './plainText.js';
import { timeLimit } from './timelimit.js';
import { fingerprint, keepAnswer, keptAnswer } from './steady.js';

// A request that never answers is stopped after this long, so no check waits for ever (review 1.0.55).
export const REQUEST_MS = 20000;
// One reference's second look is a quick question; a service slower than this counts as not answering.
const SECOND_LOOK_MS = 10000;
/** fetch with a time limit: a service that does not answer in time counts as unread. */
export function timedFetch(url, ms = REQUEST_MS, init = {}) {
  const signal = timeLimit(ms);
  return fetch(url, signal ? { ...init, signal } : init);
}

const splitName = (name = '') => {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return { family: parts[0], given: '' };
  // PubMed style "Eltayeb QA" — trailing initials.
  if (/^[A-Z]{1,3}$/.test(parts[parts.length - 1])) {
    return { family: parts.slice(0, -1).join(' '), given: parts[parts.length - 1].split('').join(' ') };
  }
  return { family: parts[parts.length - 1], given: parts.slice(0, -1).join(' ') };
};

const S2_FIELDS = 'title,authors,year,venue,abstract,externalIds,citationCount,publicationTypes,url';

function fromSemanticScholar(p) {
  return {
    id: p.paperId,
    title: plainText(p.title),
    authors: (p.authors || []).map((a) => splitName(a.name)),
    year: p.year || null,
    journal: plainText(p.venue || ''),
    volume: '', issue: '', pages: '',
    doi: p.externalIds?.DOI || '',
    pmid: p.externalIds?.PubMed || '',
    abstract: p.abstract || '',
    citations: p.citationCount ?? null,
    types: p.publicationTypes || [],
    url: p.url || (p.externalIds?.DOI ? `https://doi.org/${p.externalIds.DOI}` : ''),
    source: 'Semantic Scholar',
  };
}

export async function searchSemanticScholar(query, limit = 20) {
  const res = await fetch(
    `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(query)}&limit=${limit}&fields=${S2_FIELDS}`,
  );
  if (res.status === 429) throw new Error('Semantic Scholar is rate-limiting right now — wait a few seconds and try again, or switch to PubMed.');
  if (!res.ok) throw new Error(`Semantic Scholar search failed (${res.status}).`);
  const data = await res.json();
  return (data.data || []).map(fromSemanticScholar);
}

/**
 * Citation-network expansion (the ResearchRabbit move): from one seed
 * paper, the papers Semantic Scholar recommends around it — the
 * studies keyword search misses. Works from an S2 id, a DOI or a PMID.
 */
export async function relatedPapers(paper, limit = 10) {
  const seed = paper.source === 'Semantic Scholar'
    ? paper.id
    : paper.doi
      ? `DOI:${paper.doi}`
      : paper.pmid
        ? `PMID:${paper.pmid}`
        : null;
  if (!seed) throw new Error('This paper has no DOI or PubMed ID, so its citation network cannot be traced.');
  const res = await fetch(
    `https://api.semanticscholar.org/recommendations/v1/papers/forpaper/${encodeURIComponent(seed)}?fields=${S2_FIELDS}&limit=${limit}`,
  );
  if (res.status === 429) throw new Error('Semantic Scholar is rate-limiting right now — wait a few seconds and try again.');
  if (!res.ok) throw new Error(`Could not trace related papers (${res.status}).`);
  const data = await res.json();
  return (data.recommendedPapers || []).map(fromSemanticScholar);
}

const EUTILS = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** NCBI allows three calls a second without a key and answers a fourth with no CORS header, which shows as "Failed to fetch". */
async function ncbi(url, tries = 3) {
  for (let i = 0; ; i += 1) {
    try {
      const res = await timedFetch(url);
      if (res.status === 429 && i < tries - 1) { await wait(1200 * (i + 1)); continue; }
      return res;
    } catch (e) {
      if (i >= tries - 1) throw e;
      await wait(1200 * (i + 1));
    }
  }
}

// Words that carry no search meaning. PubMed joins every word with AND, so a question typed
// as a sentence ("What is the best antibiotic for pneumonia in children under five?") finds
// nothing, while its content words find over a thousand papers (Dr Qusay's retest, 2026-12-16).
const FILLER = new Set(('what which who whom whose when where why how is are was were be been being do does did '
  + 'can could should would will shall may might must the a an of in on at to for with by from as and or than '
  + 'that this these those there their its it best better most more less any some about into under over '
  + 'versus vs compared compare role use using used i we you my our please tell me give show').split(' '));

/** The content words of a question, for databases that need every word to match. */
export function plainTerms(query = '') {
  return String(query).toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, ' ').split(/\s+/)
    .filter((w) => w && !FILLER.has(w)).join(' ');
}

const isSentence = (query) => !/[[\]()"]/.test(query) && plainTerms(query) !== String(query).toLowerCase().trim();

async function pubmedIds(term, limit, offset = 0) {
  for (let n = 1; ; n += 1) {
    const search = await ncbi(
      `${EUTILS}/esearch.fcgi?db=pubmed&term=${encodeURIComponent(term)}&retmax=${limit}&retmode=json&sort=relevance${offset ? `&retstart=${offset}` : ''}`,
    );
    if (!search.ok) throw new Error(`PubMed search failed (${search.status}).`);
    const result = (await search.json())?.esearchresult || {};
    // When PubMed's search server is busy it answers 200 with an ERROR and no list.
    // That is not "nothing found", so try once more and then say so plainly.
    if (result.ERROR || !Array.isArray(result.idlist)) {
      if (n < 2) { await wait(1500); continue; }
      throw new Error('PubMed\'s search server did not answer just now. Try again in a minute.');
    }
    return {ids:result.idlist,total:result.count==null?null:Number(result.count)};
  }
}

// NCBI turns away a web address with hundreds of ids in it (a browser shows it as
// "Failed to fetch"), so the records come in groups of 200.
export const PUBMED_BATCH = 200;
export function inBatches(list, size = PUBMED_BATCH) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** One more try after a short pause, for free databases that turn a busy browser away now and then. */
export async function tryTwice(run, pause = 1500) {
  try { return await run(); } catch { await wait(pause); return run(); }
}

export async function searchPubMedPage(query, limit = 20, offset = 0) {
  let actual = query;
  let page = await pubmedIds(actual, limit, offset);
  if (!offset && !page.ids.length && isSentence(query) && plainTerms(query)) { await wait(400); actual = plainTerms(query); page = await pubmedIds(actual, limit); }
  const {ids,total}=page;
  if (!ids.length) return {papers:[],next:null,total,query:actual};
  const summary = {};
  const abstracts = {};
  for (const group of inBatches(ids)) {
    await wait(400);
    const summaryRes = await ncbi(`${EUTILS}/esummary.fcgi?db=pubmed&id=${group.join(',')}&retmode=json`);
    if (!summaryRes.ok) throw new Error(`PubMed could not send the records (${summaryRes.status}). Try again in a minute.`);
    Object.assign(summary, (await summaryRes.json())?.result || {});
    await wait(400);
    const fetchRes = await ncbi(`${EUTILS}/efetch.fcgi?db=pubmed&id=${group.join(',')}&retmode=xml`).catch(() => null);
    if (fetchRes && fetchRes.ok) Object.assign(abstracts, parsePubMedAbstracts(await fetchRes.text()));
  }
  const papers = ids.map((id) => {
    const s = summary[id] || {};
    const doi = (s.articleids || []).find((x) => x.idtype === 'doi')?.value || '';
    const pmcid=(s.articleids||[]).find(x=>x.idtype==='pmc')?.value||'';
    return {
      id: `pmid-${id}`,
      title: plainText(s.title).replace(/\.$/, ''),
      authors: (s.authors || []).map((a) => splitName(a.name)),
      year: s.pubdate ? Number(s.pubdate.slice(0, 4)) : null,
      journal: plainText(s.fulljournalname || s.source || ''),
      volume: s.volume || '',
      issue: s.issue || '',
      pages: s.pages || '',
      doi,
      pmid: id,
      pmcid:/^PMC\d+$/i.test(pmcid)?pmcid:'',
      abstract: abstracts[id] || '',
      citations: null,
      types: s.pubtype || [],
      retracted: Array.isArray(s.pubtype) && s.pubtype.length ? s.pubtype.some(t=>/^(retracted publication|retraction of publication)$/i.test(t)) : null,
      url: `https://pubmed.ncbi.nlm.nih.gov/${id}/`,
      source: 'PubMed',
    };
  });
  const nextOffset=offset+ids.length;
  return {papers,next:ids.length&&(total==null?ids.length===limit:nextOffset<total)?nextOffset:null,total,query:actual};
}
export async function searchPubMed(query, limit = 20) {
  return (await searchPubMedPage(query,limit)).papers;
}

function parsePubMedAbstracts(xml) {
  const out = {};
  try {
    const doc = new DOMParser().parseFromString(xml, 'text/xml');
    doc.querySelectorAll('PubmedArticle').forEach((article) => {
      const pmid = article.querySelector('PMID')?.textContent;
      const parts = [...article.querySelectorAll('AbstractText')].map((el) => {
        const label = el.getAttribute('Label');
        return label ? `${label}: ${el.textContent}` : el.textContent;
      });
      if (pmid) out[pmid] = parts.join(' ');
    });
  } catch { /* abstracts are a bonus; metadata already loaded */ }
  return out;
}

/** One paper by DOI (Crossref) or PMID (PubMed), for the citation studio. */
export async function lookupIdentifier(raw) {
  const text = raw.trim();
  const doiMatch = text.match(/10\.\d{4,9}\/\S+/);
  if (doiMatch) {
    const doi = doiMatch[0].replace(/[.,;)\]]+$/, '');
    const res = await fetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`);
    if (!res.ok) throw new Error(`Crossref could not find that DOI (${res.status}). Check it and try again.`);
    const m = (await res.json()).message;
    return {
      id: `doi-${doi}`,
      title: plainText(m.title?.[0]).replace(/\.$/, ''),
      authors: (m.author || []).map((a) => ({ family: a.family || a.name || '', given: a.given || '' })),
      year: m.issued?.['date-parts']?.[0]?.[0] || m.published?.['date-parts']?.[0]?.[0] || null,
      journal: plainText(m['container-title']?.[0] || ''),
      volume: m.volume || '',
      issue: m.issue || '',
      pages: m.page || '',
      doi,
      pmid: '',
      abstract: (m.abstract || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
      citations: m['is-referenced-by-count'] ?? null,
      types: m.type ? [m.type] : [],
      url: `https://doi.org/${doi}`,
      source: 'Crossref',
    };
  }
  const pmidMatch = text.match(/\b(\d{6,9})\b/);
  if (pmidMatch) {
    const [paper] = await searchPubMed(`${pmidMatch[1]}[pmid]`, 1);
    if (paper) return paper;
    throw new Error('PubMed could not find that ID.');
  }
  throw new Error('Paste a DOI (10.xxxx/…) or a PubMed ID (numbers only).');
}

/**
 * Retraction + legal open-access copy, from OpenAlex (CC0, keyless
 * for personal use). One call per batch of DOIs. Fails soft: a paper
 * we cannot check simply keeps no flag — never a false alarm.
 */
export async function checkRetractionsAndAccess(papers) {
  const withDoi = papers.filter((p) => p.doi);
  const out = new Map();
  for (let i = 0; i < withDoi.length; i += 25) {
    const batch = withDoi.slice(i, i + 25);
    const filter = batch.map((p) => p.doi.toLowerCase()).join('|');
    try {
      const res = await fetch(
        `https://api.openalex.org/works?filter=doi:${encodeURIComponent(filter)}&select=doi,is_retracted,is_pulled,open_access,best_oa_location,type,cited_by_count,publication_year&per-page=25&include_pulled=true`,
      );
      if (!res.ok) continue;
      const data = await res.json();
      for (const work of data.results || []) {
        const doi = (work.doi || '').replace(/^https?:\/\/doi\.org\//i, '').toLowerCase();
        out.set(doi, {
          retracted: work.is_retracted === true || work.is_pulled === true ? true : work.is_retracted === false ? false : null,
          oaPdf: work.best_oa_location?.pdf_url || work.open_access?.oa_url || '',
          oaStatus: work.open_access?.oa_status || '',
          // What kind of work it is, how often it is cited, and its year (reference flags).
          workType: work.type || '',
          citedBy: Number.isFinite(work.cited_by_count) ? work.cited_by_count : null,
          year: work.publication_year || null,
        });
      }
    } catch { /* offline or rate-limited: no flags, no harm */ }
  }
  return out;
}

/**
 * Full text from Europe PMC's open-access subset (biomedical).
 * Returns plain text with section headings, or null when no lawful
 * open copy exists — the honest answer, never a pirated one.
 */
export async function europePmcOpenText(paper, ms = REQUEST_MS) {
  const pmid=String(paper.pmid||'').trim();
  const doi=String(paper.doi||'').replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,'').trim().toLowerCase();
  const pmcid=String(paper.pmcid||'').toUpperCase();
  const query = /^\d+$/.test(pmid) ? `EXT_ID:${pmid} AND SRC:MED`
    : /^10\.\d{4,9}\/[^\s"<>]+$/.test(doi) ? `DOI:"${doi}"`
    : /^PMC\d+$/.test(pmcid) ? `PMCID:${pmcid}` : null;
  if (!query) return {status:'unknown',text:''};
  const search = await timedFetch(
    `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(query)}&format=json&resultType=core`, ms,
  );
  if (!search.ok) throw Error('Europe PMC did not answer the access check.');
  const matches=(await search.json())?.resultList?.result||[];
  const hit=matches.find(r=>{
    const rd=String(r.doi||'').toLowerCase(), rp=String(r.pmid||r.id||''), rc=String(r.pmcid||'').toUpperCase();
    return !(doi&&rd&&doi!==rd)&&!(pmid&&r.pmid&&pmid!==r.pmid)&&!(pmcid&&rc&&pmcid!==rc)
      && ((pmid&&r.source==='MED'&&rp===pmid)||(doi&&rd===doi)||(pmcid&&rc===pmcid));
  });
  if(!hit)return {status:'unknown',text:''};
  if(hit.isOpenAccess!=='Y')return {status:hit.isOpenAccess==='N'?'not-open-indexed':'unknown',text:''};
  if(!/^PMC\d+$/i.test(hit.pmcid||''))return {status:'open-link-only',text:''};
  const res = await timedFetch(`https://www.ebi.ac.uk/europepmc/webservices/rest/${hit.pmcid}/fullTextXML`, ms);
  if (!res.ok) {if(res.status===404||res.status===403)return {status:'open-link-only',text:'',pmcid:hit.pmcid};throw Error('Europe PMC could not return the open text.');}
  const doc = new DOMParser().parseFromString(await res.text(), 'text/xml');
  const body=doc.querySelector('body');
  if(!body||doc.querySelector('parsererror'))return {status:'open-link-only',text:'',pmcid:hit.pmcid};
  const blocks=[...body.querySelectorAll('title,p')].filter(x=>!x.closest('fig,table-wrap,ref-list')).map(x=>x.textContent.trim()).filter(Boolean);
  const complete=blocks.join('\n\n');
  const text=complete.slice(0,90000);
  return text.length>0?{status:'open-text',text,truncated:complete.length>text.length,pmcid:hit.pmcid}:{status:'open-link-only',text:'',pmcid:hit.pmcid};
}
export async function europePmcFullText(paper, ms = REQUEST_MS) {
  const result=await europePmcOpenText(paper,ms);
  return result.status==='open-text'&&result.text.length>500?result.text:null;
}

/**
 * Multi-seed citation network (the Local Citation Network move):
 * walk references + citers of every seed paper, rank the papers
 * missing from your set by how many seeds they connect to
 * (co-citation strength), then by citation count.
 */
export async function citationNetwork(seeds, limit = 15) {
  const seedIds = new Set(seeds.map((p) => p.id));
  const seedDois = new Set(seeds.map((p) => (p.doi || '').toLowerCase()).filter(Boolean));
  const candidates = new Map();
  const fields = 'title,authors,year,venue,abstract,externalIds,citationCount,url';
  const walk = async (paper, direction) => {
    const seed = paper.source === 'Semantic Scholar' ? paper.id
      : paper.doi ? `DOI:${paper.doi}`
        : paper.pmid ? `PMID:${paper.pmid}` : null;
    if (!seed) return;
    try {
      const res = await fetch(
        `https://api.semanticscholar.org/graph/v1/paper/${encodeURIComponent(seed)}/${direction}?fields=${fields}&limit=100`,
      );
      if (!res.ok) return;
      const data = await res.json();
      for (const row of data.data || []) {
        const p = row.citedPaper || row.citingPaper;
        if (!p?.paperId || seedIds.has(p.paperId)) continue;
        const doi = (p.externalIds?.DOI || '').toLowerCase();
        if (doi && seedDois.has(doi)) continue;
        const existing = candidates.get(p.paperId);
        if (existing) existing.links += 1;
        else candidates.set(p.paperId, { paper: fromSemanticScholar(p), links: 1 });
      }
    } catch { /* one seed failing must not sink the network */ }
  };
  for (const seed of seeds.slice(0, 8)) {
    await walk(seed, 'references');
    await walk(seed, 'citations');
  }
  return [...candidates.values()]
    .sort((a, b) => b.links - a.links || (b.paper.citations || 0) - (a.paper.citations || 0))
    .slice(0, limit);
}

// --- Local evidence, trials, trends, citation contexts ---
export async function localEvidence(topic, countries = ['SD', 'EG']) {
  const filter = `authorships.institutions.country_code:${countries.join('|')}`;
  const url = `https://api.openalex.org/works?search=${encodeURIComponent(topic)}&filter=${filter}&per-page=25&sort=cited_by_count:desc&select=id,title,authorships,publication_year,primary_location,doi,cited_by_count,abstract_inverted_index`;
  const response = await fetch(url);
  if (!response.ok) throw new Error('OpenAlex search failed');
  const data = await response.json();
  return (data.results || []).map((work) => ({
    id: work.id,
    title: plainText(work.title) || 'Untitled',
    authors: (work.authorships || []).map((a) => {
      const name = a.author?.display_name || '';
      const parts = name.split(' ');
      return { family: parts.slice(-1)[0], given: parts.slice(0, -1).join(' ') };
    }),
    year: work.publication_year,
    journal: plainText(work.primary_location?.source?.display_name || ''),
    doi: (work.doi || '').replace('https://doi.org/', ''),
    citations: work.cited_by_count,
    abstract: '',
    source: 'OpenAlex (local authors)',
  }));
}

export async function searchTrials(query) {
  const url = `https://clinicaltrials.gov/api/v2/studies?query.term=${encodeURIComponent(query)}&pageSize=20&format=json`;
  const response = await fetch(url);
  if (!response.ok) throw new Error('ClinicalTrials.gov search failed');
  const data = await response.json();
  return (data.studies || []).map((study) => {
    const protocol = study.protocolSection || {};
    return {
      nctId: protocol.identificationModule?.nctId,
      title: protocol.identificationModule?.briefTitle,
      status: protocol.statusModule?.overallStatus,
      phase: (protocol.designModule?.phases || []).join(', '),
      conditions: (protocol.conditionsModule?.conditions || []).join(', '),
      sponsor: protocol.sponsorCollaboratorsModule?.leadSponsor?.name,
      startDate: protocol.statusModule?.startDateStruct?.date,
    };
  });
}

export async function topicTrend(topic) {
  const url = `https://api.openalex.org/works?search=${encodeURIComponent(topic)}&group_by=publication_year`;
  const response = await fetch(url);
  if (!response.ok) throw new Error('Trend lookup failed');
  const data = await response.json();
  return (data.group_by || [])
    .map((group) => ({ year: Number(group.key), count: group.count }))
    .filter((row) => row.year >= 2000 && row.year <= new Date().getFullYear())
    .sort((a, b) => a.year - b.year);
}

export async function citationContexts(doi) {
  const url = `https://api.semanticscholar.org/graph/v1/paper/DOI:${encodeURIComponent(doi)}/citations?fields=contexts,intents,title,year&limit=100`;
  const response = await fetch(url);
  if (!response.ok) throw new Error('Semantic Scholar lookup failed');
  const data = await response.json();
  const rows = [];
  for (const entry of data.data || []) {
    for (const context of entry.contexts || []) {
      rows.push({
        context,
        intents: entry.intents || [],
        citingTitle: entry.citingPaper?.title,
        year: entry.citingPaper?.year,
      });
    }
  }
  return rows;
}

/** Funding + collaborators for a topic (OpenAlex awards, CC0). */
export async function fundingFinder(topic) {
  const [awardsRes, worksRes] = await Promise.all([
    fetch(`https://api.openalex.org/awards?search=${encodeURIComponent(topic)}&per-page=10`),
    fetch(`https://api.openalex.org/works?search=${encodeURIComponent(topic)}&per-page=25&select=authorships,publication_year`),
  ]);
  const awards = awardsRes.ok ? (await awardsRes.json()).results || [] : [];
  const works = worksRes.ok ? (await worksRes.json()).results || [] : [];
  const authorCounts = new Map();
  for (const work of works) {
    for (const authorship of work.authorships || []) {
      const name = authorship.author?.display_name;
      const country = authorship.institutions?.[0]?.country_code;
      if (name) {
        const entry = authorCounts.get(name) || { name, country, papers: 0 };
        entry.papers += 1;
        authorCounts.set(name, entry);
      }
    }
  }
  return {
    awards: awards.map((a) => ({
      title: a.display_name || a.title || 'Award',
      funder: a.funder?.display_name || '',
      amount: a.amount ? `${a.amount} ${a.currency || ''}` : '',
      years: [a.start_year, a.end_year].filter(Boolean).join('–'),
    })),
    collaborators: [...authorCounts.values()].sort((a, b) => b.papers - a.papers).slice(0, 10),
  };
}

/** Preprint status + public peer reviews via Europe PMC. */
export async function preprintStatus(doi) {
  const query = encodeURIComponent(`DOI:"${doi}"`);
  const res = await fetch(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${query}&format=json&resultType=core`);
  if (!res.ok) return null;
  const data = await res.json();
  const result = data.resultList?.result?.[0];
  if (!result) return null;
  return {
    isPreprint: /preprint/i.test(result.pubType || '') || result.source === 'PPR',
    journal: plainText(result.journalInfo?.journal?.title || ''),
    publishedDoi: result.doi || '',
    reviews: result.hasReviews === 'Y' || Boolean(result.reviewCount),
    europePmcUrl: `https://europepmc.org/article/${result.source}/${result.id}`,
  };
}

/** OpenAlex: a third free index, wide coverage of journals outside PubMed. */
export async function searchOpenAlex(query, limit = 20, { since = 0, until = 0 } = {}) {
  const select = 'id,doi,title,publication_year,primary_location,authorships,cited_by_count,type,abstract_inverted_index,ids,is_retracted';
  const filters = [since ? `from_publication_date:${since}-01-01` : '', until ? `to_publication_date:${until}-12-31` : ''].filter(Boolean).join(',');
  const res = await timedFetch(`https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=${limit}&select=${select}${filters ? `&filter=${encodeURIComponent(filters)}` : ''}`);
  if (!res.ok) throw new Error(`OpenAlex search failed (${res.status}).`);
  const data = await res.json();
  return (data.results || []).map((w) => {
    const words = [];
    for (const [word, places] of Object.entries(w.abstract_inverted_index || {})) for (const at of places) words[at] = word;
    const doi = (w.doi || '').replace(/^https?:\/\/doi\.org\//, '');
    const pmid = (w.ids?.pmid || '').replace(/\D/g, '');
    return {
      id: `oa-${(w.id || '').split('/').pop()}`,
      title: plainText(w.title),
      authors: (w.authorships || []).map((a) => splitName(a.author?.display_name || '')),
      year: w.publication_year || null,
      journal: plainText(w.primary_location?.source?.display_name || ''),
      volume: '', issue: '', pages: '',
      doi,
      pmid,
      abstract: words.filter(Boolean).join(' '),
      citations: w.cited_by_count ?? null,
      types: [w.type].filter(Boolean),
      retracted: typeof w.is_retracted === 'boolean' ? w.is_retracted : null,
      url: doi ? `https://doi.org/${doi}` : w.id || '',
      source: 'OpenAlex',
    };
  });
}

/** Europe PMC, which covers PubMed and answers from any website. */
export async function searchEuropePmcPage(query, limit = 20, {sinceYear=0,until=0,cursor="*"}={}) {
  const q = sinceYear || until ? `(${query}) AND PUB_YEAR:[${sinceYear || 1900} TO ${until || 3000}]` : query;
  const res = await timedFetch(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(q)}&format=json&resultType=core&pageSize=${limit}&cursorMark=${encodeURIComponent(cursor)}`);
  if (!res.ok) throw new Error(`Europe PMC search failed (${res.status}).`);
  const data = await res.json();
  if(!Array.isArray(data.resultList?.result)&&data.hitCount!==0)throw Error("Europe PMC did not return a result list.");
  const papers = (data.resultList?.result||[]).map((r) => ({
    id: `epmc-${r.id}`,
    title: plainText(r.title).replace(/\.$/, ''),
    authors: (r.authorList?.author || []).map((a) => ({ family: a.lastName || a.collectiveName || '', given: (a.initials || '').split('').join(' ') })).filter((a) => a.family),
    year: r.pubYear ? Number(r.pubYear) : null,
    journal: plainText(r.journalInfo?.journal?.title || r.journalTitle || ''),
    volume: r.journalInfo?.volume || '',
    issue: r.journalInfo?.issue || '',
    pages: r.pageInfo || '',
    doi: r.doi || '',
    pmid: r.pmid || '',
    abstract: plainText(r.abstractText),
    citations: r.citedByCount ?? null,
    // The same publication types PubMed gives ("Randomized Controlled Trial", "Review"), so labels match.
    types: [].concat(r.pubTypeList?.pubType || []).filter((t) => typeof t === 'string'),
    url: r.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${r.pmid}/` : r.doi ? `https://doi.org/${r.doi}` : r.pmcid ? `https://europepmc.org/articles/${r.pmcid}` : '',
    source: 'Europe PMC',
    pmcid: /^PMC\d+$/i.test(r.pmcid||'')?r.pmcid:'',
    openAccess:r.isOpenAccess==='Y'?true:r.isOpenAccess==='N'?false:null,
    retracted:Array.isArray(r.pubTypeList?.pubType)?r.pubTypeList.pubType.some(t=>/^(retracted publication|retraction of publication)$/i.test(t)):null,
  }));
  const next=data.nextCursorMark;
  return {papers,next:papers.length&&next&&next!==cursor?next:null,total:data.hitCount==null?null:Number(data.hitCount),query};
}
export async function searchEuropePmc(query, limit = 20, sinceYear = 0, until = 0) {
  return (await searchEuropePmcPage(query,limit,{sinceYear,until})).papers;
}

/**
 * Recent papers on a topic: PubMed first, then Europe PMC, then OpenAlex,
 * so one service being slow or blocked does not stop the search.
 * until: the last year a paper may be from, 0 for no limit.
 */
export async function searchRecent(topic, sinceYear, limit = 8, until = 0) {
  const errors = [];
  try {
    const out = await searchPubMed(sinceYear || until ? `(${topic}) AND ("${sinceYear || 1900}"[dp] : "${until || 3000}"[dp])` : topic, limit);
    if (out.length) return out;
  } catch (e) { errors.push(e); }
  try {
    const out = await searchEuropePmc(topic, limit, sinceYear, until);
    if (out.length) return out;
  } catch (e) { errors.push(e); }
  try {
    const out = (await searchOpenAlex(topic, limit * 2)).filter((p) => (!sinceYear || (p.year || 0) >= sinceYear) && (!until || (p.year && p.year <= until))).slice(0, limit);
    if (out.length || !errors.length) return out;
  } catch (e) { errors.push(e); }
  if (errors.length >= 3 || (errors.length && !navigator.onLine)) throw new Error('I could not reach PubMed, Europe PMC or OpenAlex. Check the internet connection and try again.');
  return [];
}

const abstractOf = (index) => {
  const words = [];
  for (const [word, places] of Object.entries(index || {})) for (const at of places) words[at] = word;
  return words.filter(Boolean).join(' ');
};

/**
 * What can lawfully be read of each paper in a reference list: the open
 * full text from Europe PMC where there is one, otherwise the abstract
 * from OpenAlex. refs: [{ number, raw, doi, title }]. Returns
 * { sources: [{ number, title, text, kind: 'full' | 'abstract', url }], missing: [numbers] }.
 */
export async function referenceTexts(refs, { onProgress = () => {}, limit = 150, fullTexts = 20, budgetMs = 4 * 60 * 1000 } = {}) {
  const list = refs.slice(0, limit);
  // A time budget for the whole list: past it, the rest is left unread and said so (review 1.0.55).
  const until = Date.now() + budgetMs;
  const late = () => Date.now() > until;
  // No one request may run past the budget, so the check ends close to it (review 1.0.55, 19:00 round:
  // it sat on "second look 6 of 69" for minutes).
  const left = (cap = REQUEST_MS) => Math.max(1000, Math.min(cap, until - Date.now()));
  let ranOut = false;
  const found = new Map();
  // 0. What an earlier check already read is used again, so the same reference list is never read
  // less the second time (testers on 1.0.68: 35 of 70, then 7 of 69, for the same paper). Each run
  // can only add to what was read; live services that answer slowly no longer lower the coverage.
  const keptBefore = new Map();
  for (const r of list) {
    const kept = await keptAnswer(refKey(r));
    if (!kept?.text) continue;
    try {
      const hit = JSON.parse(kept.text);
      if (hit?.text) { found.set(r.number, { ...hit, number: r.number }); keptBefore.set(r.number, hit.kind); }
    } catch { /* an unreadable entry is read again */ }
  }
  // OpenAlex turns the app away without a key at times (403/429). Once it does, its title search is
  // skipped, so it cannot use up the time the other services need (owner's test on 1.0.65: 7 of 69 read).
  let openAlexAway = false;
  // 1. Abstracts by DOI, 25 at a time.
  const withDoi = list.filter((r) => r.doi && !found.get(r.number)?.text);
  for (let i = 0; i < withDoi.length; i += 25) {
    if (late()) { ranOut = true; break; }
    if (openAlexAway) break;
    onProgress(`abstracts of the ${withDoi.length} with a DOI, ${Math.min(i + 25, withDoi.length)} done`);
    const batch = withDoi.slice(i, i + 25);
    const filter = batch.map((r) => String(r.doi).toLowerCase()).join('|');
    try {
      const res = await timedFetch(`https://api.openalex.org/works?filter=doi:${encodeURIComponent(filter)}&select=doi,title,ids,abstract_inverted_index&per-page=25`, left());
      if (!res.ok) { if ([401, 403, 429].includes(res.status)) openAlexAway = true; continue; }
      for (const w of (await res.json()).results || []) {
        const doi = (w.doi || '').replace(/^https?:\/\/doi\.org\//i, '').toLowerCase();
        const r = batch.find((x) => String(x.doi).toLowerCase() === doi);
        if (r) found.set(r.number, { number: r.number, title: w.title || '', doi, pmid: (w.ids?.pmid || '').replace(/\D/g, ''), text: abstractOf(w.abstract_inverted_index), kind: 'abstract', url: `https://doi.org/${doi}` });
      }
    } catch { openAlexAway = true; /* offline or turned away: these stay for the other services */ }
  }
  // 2. Every reference not read yet gets one look, four at a time: Europe PMC (answers
  // without a key) by DOI or title, then OpenAlex by title, then Crossref's abstract by DOI.
  // One after another, a slow service used up the 4 minutes on the first references and
  // the rest were never asked (owner's test on 1.0.65). In parallel each reference gets its turn.
  const unread = list.filter((r) => !found.has(r.number) || !found.get(r.number).text);
  // A service that keeps timing out is left for the rest of this check, so one slow service cannot hold it.
  const down = { epmc: 0, crossref: 0, openalex: openAlexAway ? 3 : 0 };
  const ask = async (name, fn) => {
    if (down[name] >= 3) return null;
    try { const hit = await fn(); down[name] = 0; return hit; } catch { down[name] += 1; return null; }
  };
  const byTitle = async (r) => {
    if (!r.title || r.title.length <= 20) return null;
    const res = await timedFetch(`https://api.openalex.org/works?search=${encodeURIComponent(r.title.slice(0, 200))}&per-page=1&select=doi,title,ids,abstract_inverted_index`, left(SECOND_LOOK_MS));
    if (!res.ok) { if ([401, 403, 429].includes(res.status)) down.openalex = 3; return null; }
    const w = (await res.json()).results?.[0];
    const same = w && String(w.title || '').toLowerCase().replace(/[^a-z]/g, '').slice(0, 40) === r.title.toLowerCase().replace(/[^a-z]/g, '').slice(0, 40);
    if (!same) return null;
    const doi = (w.doi || '').replace(/^https?:\/\/doi\.org\//i, '');
    const text = abstractOf(w.abstract_inverted_index);
    return { title: w.title, doi, pmid: (w.ids?.pmid || '').replace(/\D/g, ''), text, url: doi ? `https://doi.org/${doi}` : '', foundOnly: !text };
  };
  let looked = 0;
  const lookOnce = async (r) => {
    const keep = (hit) => {
      if (hit) found.set(r.number, { number: r.number, title: hit.title || r.title || '', doi: hit.doi || r.doi || '', pmid: hit.pmid || '', text: hit.text || '', kind: 'abstract', url: hit.doi ? `https://doi.org/${hit.doi}` : hit.url || '', via: hit.via });
    };
    let hit = await ask('epmc', () => europePmcAbstract(r, left(SECOND_LOOK_MS)));
    if (!hit && !r.doi) {
      const t = await ask('openalex', () => byTitle(r));
      if (t?.foundOnly) { if (!found.has(r.number)) keep(t); } else hit = t;
    }
    if (!hit && (r.doi || found.get(r.number)?.doi)) hit = await ask('crossref', () => crossrefAbstract(r.doi || found.get(r.number).doi, left(SECOND_LOOK_MS)));
    if (hit?.text) keep(hit);
  };
  const queue = [...unread];
  const worker = async () => {
    while (queue.length) {
      if (late() || (down.epmc >= 3 && down.crossref >= 3 && down.openalex >= 3)) { ranOut = true; return; }
      const r = queue.shift();
      looked += 1;
      onProgress(`second look at the ${unread.length} not read yet, ${looked} done`);
      await lookOnce(r);
      await wait(120);
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, unread.length) }, worker));
  // 3. Open full texts, where Europe PMC has them.
  const fullBefore = [...found.values()].filter((s) => s.kind === 'full').length;
  const candidates = [...found.values()].filter((s) => s.kind !== 'full' && (s.doi || s.pmid)).slice(0, Math.max(0, fullTexts - fullBefore));
  for (let i = 0; i < candidates.length; i += 1) {
    if (late()) { ranOut = true; break; }
    onProgress(`opening the ${candidates.length} open full texts, ${i + 1} done`);
    try {
      const full = await europePmcFullText({ doi: candidates[i].doi, pmid: candidates[i].pmid }, left());
      if (full) found.set(candidates[i].number, { ...candidates[i], text: `${candidates[i].text}\n${full}`, kind: 'full' });
    } catch { /* abstract only */ }
  }
  const sources = [...found.values()].filter((s) => s.text && s.text.split(/\s+/).length > 30);
  // Keep what was read this time for the next check of the same references.
  for (const s of sources) {
    const r = list.find((x) => x.number === s.number);
    if (r && keptBefore.get(s.number) !== s.kind) await keepAnswer(refKey(r), JSON.stringify(s), s.via || s.kind);
  }
  const status = refs.map((r, i) => {
    const got = sources.find((x) => x.number === r.number);
    if (got) return { number: r.number, state: got.kind === 'full' ? 'full' : 'abstract', why: '' };
    if (i >= list.length) return { number: r.number, state: 'not-read', why: 'past-limit' };
    if (ranOut && !found.get(r.number)) return { number: r.number, state: 'not-read', why: 'time' };
    return { number: r.number, ...unreadReason(r, found.get(r.number)) };
  });
  return { sources, status, missing: list.filter((r) => !sources.some((s) => s.number === r.number)).map((r) => r.number), total: refs.length, looked: list.length, ranOut };
}

/** The key a reference's text is kept under: its DOI, or its words when it has none. */
export const refKey = (r = {}) => `ref:${fingerprint(r.doi ? String(r.doi).toLowerCase().trim() : String(r.raw || r.title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim())}`;

/** Why one reference could not be read: { state, why }. */
export function unreadReason(r, found = null) {
  const raw = `${r.raw || ''} ${r.title || ''}`;
  if (/https?:\/\/(?!doi\.org)/i.test(raw) && !r.doi) return { state: 'website', why: 'a web page, not a paper' };
  if (!r.doi && /\b(edition|ed\.|press|publishers?|handbook|textbook|manual|guidelines?|world health organi[sz]ation|ministry of health|unicef|isbn)\b/i.test(raw)) return { state: 'book', why: 'a book, report or guideline with no abstract online' };
  if (found && !found.text) return { state: 'no-abstract', why: 'found, but no abstract is published' };
  return { state: 'not-found', why: r.doi ? 'the DOI did not lead to a readable record' : 'no DOI, and the title was not found' };
}

/** An abstract from Europe PMC, by DOI or by exact title. */
async function europePmcAbstract(r, ms = REQUEST_MS) {
  const title = String(r.title || '').replace(/["\[\]]/g, ' ').trim();
  const query = r.doi ? `DOI:"${r.doi}"` : title.length > 20 ? `TITLE:"${title.slice(0, 200)}"` : '';
  if (!query) return null;
  const res = await timedFetch(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(query)}&format=json&resultType=core&pageSize=1`, ms);
  if (!res.ok) return null;
  const w = (await res.json())?.resultList?.result?.[0];
  if (!w?.abstractText) return null;
  const squashT = (t) => String(t || '').toLowerCase().replace(/[^a-z]/g, '').slice(0, 40);
  if (!r.doi && squashT(w.title) !== squashT(title)) return null;
  return { title: w.title, doi: w.doi || r.doi || '', pmid: w.pmid || '', text: String(w.abstractText).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(), via: 'europepmc' };
}

/** An abstract from Crossref, where the publisher deposited one. */
async function crossrefAbstract(doi, ms = REQUEST_MS) {
  const res = await timedFetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, ms);
  if (!res.ok) return null;
  const m = (await res.json())?.message;
  const text = String(m?.abstract || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  return { title: (m.title || [])[0] || '', doi, text, via: 'crossref' };
}

// ---------- bulk harvest for the literature pipeline ----------
// Each one pages through a database up to `max` records, calls
// onPage(countSoFar) as it goes, and returns the records found before
// an error together with that error, so one slow service never loses
// what was already found.

async function patient(url, tries = 5) {
  for (let i = 0; ; i += 1) {
    try {
      const res = await fetch(url);
      if ((res.status === 429 || res.status >= 500) && i < tries - 1) { await wait(2000 * (i + 1)); continue; }
      return res;
    } catch (e) {
      if (i >= tries - 1) throw e;
      await wait(2000 * (i + 1));
    }
  }
}

export async function harvestPubMed(query, max = 300, onPage = () => {}) {
  const out = [];
  try {
    const search = await ncbi(`${EUTILS}/esearch.fcgi?db=pubmed&term=${encodeURIComponent(query)}&retmax=${Math.min(max, 2000)}&retmode=json&sort=relevance`);
    if (!search.ok) throw new Error(`PubMed (${search.status})`);
    const found = await search.json();
    const ids = found?.esearchresult?.idlist || [];
    for (let i = 0; i < ids.length; i += 100) {
      const batch = ids.slice(i, i + 100);
      await wait(400);
      const summaryRes = await ncbi(`${EUTILS}/esummary.fcgi?db=pubmed&id=${batch.join(',')}&retmode=json`);
      if (!summaryRes.ok) throw new Error(`PubMed (${summaryRes.status})`);
      const summary = (await summaryRes.json())?.result || {};
      await wait(400);
      const fetchRes = await ncbi(`${EUTILS}/efetch.fcgi?db=pubmed&id=${batch.join(',')}&retmode=xml`).catch(() => null);
      const abstracts = fetchRes && fetchRes.ok ? parsePubMedAbstracts(await fetchRes.text()) : {};
      for (const id of batch) {
        const s = summary[id] || {};
        const ids2 = s.articleids || [];
        out.push({
          title: plainText(s.title).replace(/\.$/, ''),
          authors: (s.authors || []).map((a) => splitName(a.name)),
          year: s.pubdate ? Number(s.pubdate.slice(0, 4)) : null,
          journal: plainText(s.fulljournalname || s.source || ''),
          volume: s.volume || '', issue: s.issue || '', pages: s.pages || '',
          doi: ids2.find((x) => x.idtype === 'doi')?.value || '',
          pmid: id,
          pmcid: ids2.find((x) => x.idtype === 'pmc')?.value || '',
          abstract: abstracts[id] || '',
        });
      }
      onPage(out.length, Number(found?.esearchresult?.count) || ids.length);
    }
    return { records: out, total: Number(found?.esearchresult?.count) || out.length };
  } catch (error) {
    return { records: out, error: error.message || String(error) };
  }
}

export async function harvestEuropePmc(query, max = 300, onPage = () => {}) {
  const out = [];
  let cursor = '*';
  let total = 0;
  try {
    while (out.length < max) {
      const size = Math.min(100, max - out.length);
      const res = await patient(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(query)}&format=json&resultType=core&pageSize=${size}&cursorMark=${encodeURIComponent(cursor)}`);
      if (!res.ok) throw new Error(`Europe PMC (${res.status})`);
      const data = await res.json();
      total = data.hitCount || total;
      const list = data.resultList?.result || [];
      for (const r of list) {
        const pdf = (r.fullTextUrlList?.fullTextUrl || []).find((u) => u.documentStyle === 'pdf' && ['OA', 'Free'].includes(u.availabilityCode));
        out.push({
          title: plainText(r.title).replace(/\.$/, ''),
          authors: (r.authorList?.author || []).map((a) => ({ family: a.lastName || a.collectiveName || '', given: (a.initials || '').split('').join(' ') })).filter((a) => a.family),
          year: r.pubYear ? Number(r.pubYear) : null,
          journal: plainText(r.journalInfo?.journal?.title || r.journalTitle || ''),
          volume: r.journalInfo?.volume || '', issue: r.journalInfo?.issue || '', pages: r.pageInfo || '',
          doi: r.doi || '', pmid: r.pmid || '',
          pmcid: r.isOpenAccess === 'Y' ? r.pmcid || '' : '',
          oaPdf: pdf?.url || '',
          abstract: plainText(r.abstractText),
        });
      }
      onPage(out.length, total);
      if (!list.length || !data.nextCursorMark || data.nextCursorMark === cursor) break;
      cursor = data.nextCursorMark;
      await wait(250);
    }
    return { records: out, total };
  } catch (error) {
    return { records: out, error: error.message || String(error) };
  }
}

export async function harvestOpenAlex(query, max = 300, onPage = () => {}, { filter = '' } = {}) {
  const out = [];
  let cursor = '*';
  let total = 0;
  const select = 'id,doi,title,publication_year,primary_location,authorships,biblio,ids,abstract_inverted_index,open_access,best_oa_location';
  try {
    while (out.length < max) {
      const size = Math.min(200, max - out.length);
      const res = await patient(`https://api.openalex.org/works?search=${encodeURIComponent(query)}${filter ? `&filter=${filter}` : ''}&per-page=${size}&cursor=${encodeURIComponent(cursor)}&select=${select}`);
      if (!res.ok) throw new Error(`OpenAlex (${res.status})`);
      const data = await res.json();
      total = data.meta?.count || total;
      const list = data.results || [];
      for (const w of list) {
        out.push({
          title: plainText(w.title),
          authors: (w.authorships || []).map((a) => splitName(a.author?.display_name || '')),
          year: w.publication_year || null,
          journal: plainText(w.primary_location?.source?.display_name || ''),
          volume: w.biblio?.volume || '', issue: w.biblio?.issue || '',
          pages: [w.biblio?.first_page, w.biblio?.last_page].filter(Boolean).join('-'),
          doi: (w.doi || '').replace(/^https?:\/\/doi\.org\//, ''),
          pmid: (w.ids?.pmid || '').replace(/\D/g, ''),
          pmcid: (w.ids?.pmcid || '').split('/').pop().replace(/^(PMC)?/i, 'PMC').replace(/^PMC$/, ''),
          oaPdf: w.best_oa_location?.pdf_url || '',
          oaUrl: w.open_access?.is_oa ? w.best_oa_location?.landing_page_url || w.open_access?.oa_url || '' : '',
          abstract: abstractOf(w.abstract_inverted_index),
        });
      }
      onPage(out.length, total);
      if (!list.length || !data.meta?.next_cursor) break;
      cursor = data.meta.next_cursor;
      await wait(150);
    }
    return { records: out, total };
  } catch (error) {
    return { records: out, error: error.message || String(error) };
  }
}

export async function harvestSemanticScholar(query, max = 300, onPage = () => {}) {
  const out = [];
  let total = 0;
  try {
    // Semantic Scholar's keyword search gives at most 1,000 results.
    for (let offset = 0; out.length < Math.min(max, 1000); offset += 100) {
      const size = Math.min(100, max - out.length, 1000 - offset);
      if (size <= 0) break;
      const res = await patient(`https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(query)}&offset=${offset}&limit=${size}&fields=${S2_FIELDS},openAccessPdf`, 6);
      if (!res.ok) throw new Error(res.status === 429 ? 'Semantic Scholar is busy (too many requests)' : `Semantic Scholar (${res.status})`);
      const data = await res.json();
      total = data.total || total;
      const list = data.data || [];
      for (const p of list) out.push({ ...fromSemanticScholar(p), oaPdf: p.openAccessPdf?.url || '' });
      onPage(out.length, total);
      if (!list.length || data.next == null) break;
      await wait(1100);
    }
    return { records: out, total };
  } catch (error) {
    return { records: out, error: error.message || String(error) };
  }
}

/** Where a legal open copy of one paper is: OpenAlex's best open location, then Europe PMC. */
export async function openCopyOf(record) {
  const doi = String(record.doi || '').trim();
  if (doi) {
    try {
      const res = await patient(`https://api.openalex.org/works/doi:${encodeURIComponent(doi)}?select=open_access,best_oa_location,ids`, 3);
      if (res.ok) {
        const w = await res.json();
        const pmcid = (w.ids?.pmcid || '').split('/').pop();
        if (w.best_oa_location?.pdf_url) return { pdf: w.best_oa_location.pdf_url, page: w.best_oa_location.landing_page_url || '', pmcid };
        if (w.open_access?.is_oa) return { pdf: '', page: w.best_oa_location?.landing_page_url || w.open_access.oa_url || '', pmcid };
        if (pmcid) return { pdf: '', page: '', pmcid };
      }
    } catch { /* try Europe PMC */ }
  }
  const q = record.pmid ? `EXT_ID:${record.pmid} AND SRC:MED` : doi ? `DOI:"${doi}"` : '';
  if (!q) return null;
  try {
    const res = await patient(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(q)}&format=json&resultType=core`, 3);
    if (!res.ok) return null;
    const hit = (await res.json())?.resultList?.result?.[0];
    if (!hit) return null;
    const pdf = (hit.fullTextUrlList?.fullTextUrl || []).find((u) => u.documentStyle === 'pdf' && ['OA', 'Free'].includes(u.availabilityCode));
    if (pdf || hit.isOpenAccess === 'Y') return { pdf: pdf?.url || '', page: '', pmcid: hit.isOpenAccess === 'Y' ? hit.pmcid || '' : '' };
  } catch { /* none */ }
  return null;
}

/**
 * The sentences in later papers that cite this DOI (Semantic Scholar's
 * citation contexts), with the citing paper's title, year and DOI. Pages
 * through up to `max` citing papers; returns what it found before any error.
 */
export async function citingSentences(doi, max = 300, onPage = () => {}) {
  const out = [];
  let total = 0;
  try {
    for (let offset = 0; offset < max; offset += 100) {
      const res = await patient(`https://api.semanticscholar.org/graph/v1/paper/DOI:${encodeURIComponent(doi)}/citations?fields=contexts,intents,title,year,externalIds&offset=${offset}&limit=100`);
      if (res.status === 404) return { entries: [], total: 0, error: 'not-found' };
      if (!res.ok) throw new Error(`Semantic Scholar (${res.status})`);
      const data = await res.json();
      const list = data.data || [];
      total += list.length;
      for (const entry of list) {
        const c = entry.citingPaper || {};
        for (const text of entry.contexts || []) {
          out.push({ text, intents: entry.intents || [], citingId: c.paperId || '', citingTitle: c.title || '', citingYear: c.year || null, citingDoi: c.externalIds?.DOI || '', source: 'Semantic Scholar' });
        }
      }
      onPage(total, out.length);
      if (!data.next || list.length < 100) break;
      await wait(1100);
    }
    return { entries: out, total };
  } catch (error) {
    return { entries: out, total, error: error.message || String(error) };
  }
}
