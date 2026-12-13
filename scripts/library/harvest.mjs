// Build library v1: catalogue (OpenAlex with a key, else Europe PMC), licence check (Europe PMC),
// full text (Europe PMC JATS XML), passages, keyword index and reports.
// Runs in GitHub Actions (the data services are reachable there).
//   OUT=out/library node scripts/library/harvest.mjs
// Env: OPENALEX_KEY (optional), LIMIT (optional, papers, for a dry run),
//      SHARES=off   keep every paper that passes the rules (owner's choice, 2026-12-13),
//      TOPIC_ONLY   run one topic's searches (the workflow runs the topics side by side),
//      SHARD=i/n    take every n-th candidate, so a big topic can be split across jobs,
//      HARVEST_MINUTES  stop taking new papers after this long and save what is kept.
//      ADD_FILE     take only the papers this file names (agent/library-additions.json),
//                   under the same licence and full-text rules; add.mjs joins them to a library.
// With TOPIC_ONLY the keyword index is left to merge.mjs, which joins the parts.
import { mkdirSync, writeFileSync, createWriteStream, readFileSync } from 'node:fs';
import { gzipSync, createGzip } from 'node:zlib';
import { finished } from 'node:stream/promises';
import { readArticle } from '../../agent-functions/core/jats.js';
import { licenceCode, licencePolicy } from '../../agent-functions/core/licence.js';
import { toPassages } from '../../agent-functions/core/passages.js';
import { buildIndex, serialize } from '../../agent-functions/core/bm25.js';
import { LIBRARY, QUERIES, TARGET_PAPERS, TOPIC_TARGETS, ON_TOPIC_BY, CHILD, IMNCI_TITLE } from './topic.mjs';

const OUT = process.env.OUT || 'out/library';
const NO_SHARES = String(process.env.SHARES || '').toLowerCase() === 'off';
const LIMIT = Number(process.env.LIMIT) || (NO_SHARES ? Infinity : TARGET_PAPERS);
const TOPIC_ONLY = process.env.TOPIC_ONLY || '';
const [SHARD_I, SHARD_N] = String(process.env.SHARD || '0/1').split('/').map(Number);
const HDEADLINE = Date.now() + (Number(process.env.HARVEST_MINUTES) || 100000) * 60000;
const ADD = process.env.ADD_FILE ? JSON.parse(readFileSync(process.env.ADD_FILE, 'utf8')).papers : null;
if (TOPIC_ONLY && !TOPIC_TARGETS[TOPIC_ONLY]) { console.log(`Unknown topic ${TOPIC_ONLY}`); process.exit(1); }
mkdirSync(OUT, { recursive: true });
const UA = 'EasyResearchAssistant-library-build/1.0 (+https://easy-medical-research.web.app)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, as = 'json', tries = 5) {
  for (let i = 0; i < tries; i += 1) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': UA, accept: as === 'json' ? 'application/json' : 'application/xml' } });
      if (r.status === 404) return null;
      if (r.status === 429 || r.status >= 500) { await sleep(1500 * 2 ** i); continue; }
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return as === 'json' ? await r.json() : await r.text();
    } catch (e) {
      if (i === tries - 1) throw e;
      await sleep(1000 * 2 ** i);
    }
  }
  return null;
}

const normDoi = (d) => String(d || '').toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, '').trim() || null;
const normPmc = (p) => { const m = String(p || '').match(/PMC?(\d+)/i) || String(p || '').match(/(\d+)$/); return m ? `PMC${m[1]}` : null; };
const report = { library: LIBRARY, topicOnly: TOPIC_ONLY || null, shard: `${SHARD_I}/${SHARD_N}`, started: new Date().toISOString(), queries: [], counts: {} };
const count = (k, n = 1) => { report.counts[k] = (report.counts[k] || 0) + n; };

// 1. Catalogue ------------------------------------------------------------------
// OpenAlex when an OPENALEX_KEY is set (it now needs a free key for real use);
// otherwise Europe PMC's own search, which needs no key and already carries
// the licence, retraction flags and abstract.
const SELECT = 'id,doi,title,publication_year,ids,type,cited_by_count,is_retracted,language,primary_location,relevance_score';
const FILTER = 'has_pmcid:true,is_retracted:false,publication_year:2000-2026,type:article|review,language:en';
const byKey = new Map(); // pmcid -> candidate
const topicOf = new Map(QUERIES.map(([q, , t]) => [q, t]));
const doiToPmc = new Map();
const meta = new Map(); // pmcid -> Europe PMC record facts
const epmcFacts = (r) => ({ licence: r.license || '', isOpenAccess: r.isOpenAccess === 'Y', inEPMC: r.inEPMC === 'Y', pubTypes: [r.pubTypeList?.pubType || []].flat(), journal: r.journalInfo?.journal?.title || r.journalTitle || '', abstract: r.abstractText || '', title: r.title || '' });

function add({ id, pmc, doi, title, year, type, cites }, q, rank) {
  if (!pmc) return;
  count('catalogue rows');
  // de-duplicate by DOI first, then by PMCID; keep every alias
  const key = (doi && doiToPmc.get(doi)) || pmc;
  const prev = byKey.get(key);
  const score = 1 / (rank + 20); // best rank in any query wins
  if (prev) {
    count('duplicates merged');
    if (id) prev.aliases.add(id); if (doi) prev.dois.add(doi); prev.pmcids.add(pmc);
    prev.queries.add(q); prev.score = Math.max(prev.score, score);
    return;
  }
  byKey.set(key, { pmcid: key, openalex: id && id.includes('openalex') ? id : null, aliases: new Set(id ? [id] : []), dois: new Set(doi ? [doi] : []), pmcids: new Set([pmc]), title: title || '', year, type, cites: cites || 0, queries: new Set([q]), score, topic: topicOf.get(q) });
  if (doi) doiToPmc.set(doi, key);
}

async function fromOpenAlex(q, max) {
  let cursor = '*';
  let got = 0;
  while (cursor && got < max) {
    const j = await get(`https://api.openalex.org/works?search=${encodeURIComponent(q)}&filter=${FILTER}&select=${SELECT}&per_page=200&cursor=${encodeURIComponent(cursor)}&api_key=${process.env.OPENALEX_KEY}`);
    if (!j?.results?.length) break;
    for (const w of j.results) {
      got += 1;
      add({ id: w.id, pmc: normPmc(w.ids?.pmcid), doi: normDoi(w.doi), title: w.title, year: w.publication_year, type: w.type, cites: w.cited_by_count }, q, got);
    }
    cursor = j.meta?.next_cursor;
    await sleep(120);
  }
  return got;
}

const EPMC_FILTER = 'OPEN_ACCESS:y AND HAS_FT:y AND IN_EPMC:y AND LANG:eng AND PUB_YEAR:[2000 TO 2026] AND NOT PUB_TYPE:"retraction of publication" AND NOT PUB_TYPE:"retracted publication"';
async function fromEuropePmc(q, max) {
  let cursor = '*';
  let got = 0;
  while (cursor && got < max) {
    const query = `(${q}) AND ${EPMC_FILTER}`;
    const j = await get(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(query)}&resultType=core&format=json&pageSize=${Math.min(500, max)}&cursorMark=${encodeURIComponent(cursor)}`);
    const rows = j?.resultList?.result || [];
    if (!rows.length) break;
    for (const r of rows) {
      got += 1;
      const pmc = normPmc(r.pmcid);
      if (!pmc) continue;
      const pubTypes = [r.pubTypeList?.pubType || []].flat().join(' ').toLowerCase();
      add({ id: r.doi ? `https://doi.org/${normDoi(r.doi)}` : `PMID:${r.pmid || ''}`, pmc, doi: normDoi(r.doi), title: r.title, year: Number(r.pubYear) || null, type: /review/.test(pubTypes) ? 'review' : 'article', cites: r.citedByCount }, q, got);
      if (!meta.has(pmc)) meta.set(pmc, epmcFacts(r));
      if (got >= max) break;
    }
    cursor = j.nextCursorMark && j.nextCursorMark !== cursor ? j.nextCursorMark : null;
    await sleep(150);
  }
  return got;
}

let useOpenAlex = Boolean(process.env.OPENALEX_KEY);
report.catalogue = useOpenAlex ? 'openalex' : 'europepmc';
for (const [q, max] of ADD ? [] : QUERIES.filter(([, , t]) => !TOPIC_ONLY || t === TOPIC_ONLY)) {
  let got = 0;
  if (useOpenAlex) {
    try { got = await fromOpenAlex(q, max); } catch (e) {
      console.log(`OpenAlex refused (${String(e.message).slice(0, 4)}); using Europe PMC for the rest`);
      useOpenAlex = false; report.catalogue = 'openalex+europepmc';
    }
  }
  if (!useOpenAlex) got = await fromEuropePmc(q, max);
  report.queries.push({ q, rows: got });
  console.log(`catalogue "${q}": ${got}`);
}
let candidates = [...byKey.values()];
// Papers the owner's sources call for, named one by one (no search, no topic share)
if (ADD) {
  candidates = ADD.map((a) => ({ pmcid: normPmc(a.pmcid), openalex: null, aliases: new Set(), dois: new Set(a.doi ? [normDoi(a.doi)] : []), pmcids: new Set([normPmc(a.pmcid)]), title: '', year: null, type: 'article', cites: 0, queries: new Set(['named']), score: 1, topic: a.topic, named: true }));
  for (const c of candidates) if (!TOPIC_TARGETS[c.topic]) { console.log(`Unknown topic for ${c.pmcid}`); process.exit(1); }
}
report.counts['unique candidates'] = candidates.length;

// Order: relevance in its best query, then citations and recency; reviews and trials a little ahead.
const now = new Date().getFullYear();
for (const c of candidates) {
  const t = c.title.toLowerCase();
  c.rankScore = c.score * 100
    + Math.log10(1 + c.cites) * 0.4
    + Math.max(0, 10 - (now - (c.year || 2000))) * 0.04
    + (/systematic review|meta-analys|randomi[sz]ed|trial|guideline/.test(t) ? 0.4 : 0)
    + (/sudan|africa|ethiopia|malawi|kenya|uganda|nigeria|bangladesh|pakistan|india|low- and middle|lmic/.test(t) ? 0.3 : 0)
    + (c.queries.size - 1) * 0.15;
  // on topic by title, or by an abstract that keeps coming back to the topic
  // A paper found by several topics' queries stays with the first topic that found it.
  if (!c.named && IMNCI_TITLE.test(c.title)) c.topic = 'imnci';
  const abs = meta.get(c.pmcid)?.abstract || '';
  const re = ON_TOPIC_BY[c.topic];
  const hits = (abs.match(new RegExp(re.source, 'gi')) || []).length;
  c.onTopic = c.named || re.test(c.title) || hits >= 3;
}
candidates = candidates.filter((c) => { if (!c.onTopic) { count('off-topic title'); return false; } return true; });
candidates.sort((a, b) => b.rankScore - a.rankScore);
// One part of a split topic: every SHARD_N-th paper by its PMC number.
if (SHARD_N > 1) candidates = candidates.filter((c) => Number(c.pmcid.slice(3)) % SHARD_N === SHARD_I);
report.counts['candidates for this job'] = candidates.length;

// 2. Licence and retraction from Europe PMC ------------------------------------
const unknown = candidates.filter((c) => !meta.has(c.pmcid));
for (let i = 0; i < unknown.length; i += 40) {
  const batch = unknown.slice(i, i + 40);
  const query = batch.map((c) => `PMCID:${c.pmcid}`).join(' OR ');
  const j = await get(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(`(${query})`)}&resultType=core&format=json&pageSize=100`);
  for (const r of j?.resultList?.result || []) {
    meta.set(normPmc(r.pmcid), epmcFacts(r));
  }
  await sleep(150);
}

// 3. Full text, passages ---------------------------------------------------------
const papers = [];
const passagesOut = createGzip();
const passagesFile = createWriteStream(`${OUT}/passages.jsonl.gz`);
passagesOut.pipe(passagesFile);
const quarantine = [];
const allForIndex = [];
const licences = {};
let passageCount = 0;
let quarantined = 0;
let tried = 0;

async function take(c) {
  const m = meta.get(c.pmcid);
  if (!m) { count('not in Europe PMC'); return null; }
  if (m.pubTypes.some((p) => /retract/i.test(p)) || /^retract/i.test(m.title)) { count('retracted or retraction notice'); return null; }
  const epmcCode = licenceCode(m.licence);
  licences[epmcCode] = (licences[epmcCode] || 0) + 1;
  const pol = licencePolicy(epmcCode);
  if (!pol.keep) { count(`licence excluded: ${epmcCode}`); return null; }
  const xml = await get(`https://www.ebi.ac.uk/europepmc/webservices/rest/${c.pmcid}/fullTextXML`, 'text');
  if (!xml) { count('no full text XML'); return null; }
  let art;
  try { art = readArticle(xml); } catch { count('full text not readable'); return null; }
  // the stricter of the two licence statements wins
  const xmlCode = licenceCode(art.licenceUrl, art.licenceText);
  const xmlKnown = !['unknown', 'other'].includes(xmlCode);
  const code = xmlKnown && (!licencePolicy(xmlCode).keep || xmlCode === 'cc-by-nd') ? xmlCode : epmcCode;
  const policy = licencePolicy(code);
  if (!policy.keep) { count(`licence excluded by the article itself: ${code}`); return null; }
  const text = `${art.title} ${art.abstract.join(' ')}`;
  if (!CHILD.test(text) && !CHILD.test(m.journal)) { count('not about children'); return null; }
  if (!policy.abstractOnly && art.sections.reduce((n, s) => n + s.paragraphs.length, 0) < 3) { count('body text missing (scan only)'); return null; }
  const paper = { id: c.pmcid, abstract: art.abstract.length ? art.abstract : (m.abstract ? [m.abstract.replace(/<[^>]+>/g, '')] : []), sections: art.sections, abstractOnly: policy.abstractOnly };
  const { passages, quarantined: q } = toPassages(paper);
  if (!passages.length) { count('no usable passages'); return null; }
  const rows = passages.map((p) => ({ ...p, topic: c.topic, licence: code, translate: policy.translate }));
  const record = {
    id: c.pmcid, title: art.title || c.title, journal: art.journal || m.journal, year: art.year || c.year,
    doi: art.doi || [...c.dois][0] || null, pmid: art.pmid, pmcid: c.pmcid, url: `https://europepmc.org/article/PMC/${c.pmcid.slice(3)}`,
    licence: code, abstractOnly: policy.abstractOnly, translate: policy.translate, type: art.articleType || c.type,
    aliases: { openalex: [...c.aliases], doi: [...c.dois], pmcid: [...c.pmcids] }, cites: c.cites, queries: [...c.queries], passages: passages.length, topic: c.topic,
  };
  return { record, rows, quarantined: q };
}

function keep({ record, rows, quarantined: q }) {
  papers.push(record);
  for (const r of rows) {
    passagesOut.write(`${JSON.stringify(r)}\n`);
    allForIndex.push({ id: r.id, section: r.section, text: r.text });
  }
  passageCount += rows.length;
  quarantined += q.length;
  for (const x of q.slice(0, 3)) if (quarantine.length < 200) quarantine.push({ id: x.id, reason: x.reason, sample: x.text.slice(0, 200) });
}

const POOL = 8;
let next = 0;
// Each topic fills its own share; a dry run (LIMIT) scales the shares down.
// With SHARES=off every paper that passes the rules is kept.
const scale = Number.isFinite(LIMIT) ? Math.min(1, LIMIT / TARGET_PAPERS) : 1;
const share = Object.fromEntries(Object.entries(TOPIC_TARGETS).map(([t, n]) => [t, NO_SHARES ? Infinity : Math.max(1, Math.round(n * scale))]));
const kept = Object.fromEntries(Object.keys(TOPIC_TARGETS).map((t) => [t, 0]));
const pending = Object.fromEntries(Object.keys(TOPIC_TARGETS).map((t) => [t, 0]));
async function worker() {
  while (papers.length < LIMIT && next < candidates.length && Date.now() < HDEADLINE) {
    const c = candidates[next++];
    if (kept[c.topic] + pending[c.topic] >= share[c.topic]) continue;
    tried += 1;
    pending[c.topic] += 1;
    try { const got = await take(c); if (got && papers.length < LIMIT && kept[c.topic] < share[c.topic]) { keep(got); kept[c.topic] += 1; } } catch (e) { count('fetch errors'); console.log('error', c.pmcid, String(e.message || e).slice(0, 120)); }
    finally { pending[c.topic] -= 1; }
    if (tried % 100 === 0) console.log(`tried ${tried}, kept ${papers.length} ${JSON.stringify(kept)}, passages ${passageCount}`);
    await sleep(100);
  }
}
await Promise.all(Array.from({ length: POOL }, worker));
if (next < candidates.length && papers.length < LIMIT) { report.counts['left untried at the time limit'] = candidates.length - next; console.log(`time limit: ${candidates.length - next} candidates left untried`); }
passagesOut.end();
await finished(passagesFile);

// 4. Keyword index and reports ----------------------------------------------------
if (!TOPIC_ONLY) writeFileSync(`${OUT}/bm25.json.gz`, gzipSync(serialize(buildIndex(allForIndex))));
writeFileSync(`${OUT}/papers.json`, JSON.stringify({ library: LIBRARY, built: new Date().toISOString(), papers }, null, 0));
Object.assign(report, {
  finished: new Date().toISOString(),
  papers: papers.length, byTopic: kept, shares: NO_SHARES ? 'none' : share, passages: passageCount, candidatesTried: tried,
  quarantine: { passages: quarantined, rate: passageCount ? Number((quarantined / (quarantined + passageCount)).toFixed(4)) : 0, samples: quarantine.slice(0, 50) },
  licencesSeen: licences,
  licencesKept: papers.reduce((a, p) => ({ ...a, [p.licence]: (a[p.licence] || 0) + 1 }), {}),
  abstractOnly: papers.filter((p) => p.abstractOnly).length,
  dedup: { merged: report.counts['duplicates merged'] || 0, withAliases: papers.filter((p) => p.aliases.doi.length > 1 || p.aliases.pmcid.length > 1 || p.aliases.openalex.length > 1).length },
  years: papers.reduce((a, p) => ({ ...a, [p.year]: (a[p.year] || 0) + 1 }), {}),
  estimatedTokens: allForIndex.reduce((n, p) => n + Math.round(p.text.split(/\s+/).length * 1.33), 0),
});
writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 1));
console.log(JSON.stringify({ papers: report.papers, passages: report.passages, quarantineRate: report.quarantine.rate, tokens: report.estimatedTokens, counts: report.counts }, null, 1));
