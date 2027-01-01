// Library v2: catalogue (OpenAlex with a key, else Europe PMC), full text (Europe PMC
// JATS XML), passages, keyword index and reports. Runs in GitHub Actions (the data
// services are reachable there).
//   OUT=out/library node scripts/library/harvest.mjs
//
// v2 (owner, 17 Dec 2026) replaces the v1 shares:
//  - no shares, no arrival-order cut: this step keeps every paper that passes the
//    rules; merge.mjs applies each topic's cap by rank.
//  - a budget block is required before the first candidate is read, and the job
//    stops itself at the job-minutes cap.
//  - agent/library-stop.json is re-read before every batch; when it appears the
//    job keeps what it has, writes a ledger line and exits 0.
//  - a ledger line after every batch: papers, minutes, cost, timestamp.
//  - every paper and passage carries `licence` and `servable` (LICENCE_MODE).
//
// Env: OPENALEX_KEY (optional), LIMIT (optional, papers, for a dry run),
//      TOPIC_ONLY, SHARD=i/n, HARVEST_MINUTES, BUDGET (the plan job's JSON),
//      LIBRARY_LICENCE_MODE=all|open, LIBRARY_ID, LEDGER_COMMIT=1.
import { mkdirSync, writeFileSync, createWriteStream, readFileSync } from 'node:fs';
import { gzipSync, createGzip } from 'node:zlib';
import { finished } from 'node:stream/promises';
import { readArticle } from '../../agent-functions/core/jats.js';
import { licenceCode, licencePolicy, licenceMode, servableFor, pendingLicence } from '../../agent-functions/core/licence.js';
import { toPassages } from '../../agent-functions/core/passages.js';
import { buildIndex, serialize, serializeIndex } from '../../agent-functions/core/bm25.js';
import { LIBRARY, QUERIES, TOPICS, ON_TOPIC_BY, CHILD, IMNCI_TITLE, topicByTitle } from './topic.mjs';
import { budgetFromEnv } from './v2/budget.mjs';
import { checkStop, Stopped } from './v2/stop.mjs';
import { recordBatch } from './v2/ledger.mjs';
import { evidenceType, hits } from './v2/rank.mjs';

const OUT = process.env.OUT || 'out/library';
// the same script serves the 'add' step (papers named one by one), which has its own budget entry
const PHASE = process.env.HARVEST_PHASE || (process.env.ADD_FILE ? 'add' : 'harvest');
const BUDGET = budgetFromEnv(PHASE);
const LICENCE = licenceMode(process.env.LIBRARY_LICENCE_MODE);
const LIMIT = Number(process.env.LIMIT) || Infinity;
const TOPIC_ONLY = process.env.TOPIC_ONLY || '';
// Bulk mode (phase 1, owner 24 Dec 2026): one raw Europe PMC query instead of the topic
// queries. The query itself names the child population in the title, so the topic filter
// is not applied; each paper is filed by topicByTitle. Shard it with SHARD=i/n.
const BULK = process.env.BULK_QUERY || '';
const BULK_MAX = Number(process.env.BULK_MAX) || 100000;
// ABSTRACTS=1 with BULK_QUERY (phase 2, Dr Qusay 1 Jan 2027: "abstracts of all the rest"):
// the list is read in the full form, which carries the abstract, licence, publication
// types and corrections, and each paper becomes its abstract's passages. No article XML.
const ABSTRACTS = Boolean(BULK) && process.env.ABSTRACTS === '1';
if (BULK && TOPIC_ONLY) { console.log('BULK_QUERY and TOPIC_ONLY are two different harvests: set one.'); process.exit(1); }
const [SHARD_I, SHARD_N] = String(process.env.SHARD || '0/1').split('/').map(Number);
const MINUTES = Math.min(Number(process.env.HARVEST_MINUTES) || Infinity, Number(BUDGET.jobMinutes) || Infinity);
const HDEADLINE = Date.now() + (Number.isFinite(MINUTES) ? MINUTES : 100000) * 60000;
const ADD = process.env.ADD_FILE ? JSON.parse(readFileSync(process.env.ADD_FILE, 'utf8')).papers : null;
if (SHARD_N > Number(BUDGET.shards)) { console.log(`SHARD ${SHARD_I}/${SHARD_N} asks for more shards than the budget allows (${BUDGET.shards}).`); process.exit(1); }
if (TOPIC_ONLY && !TOPICS.includes(TOPIC_ONLY)) { console.log(`Unknown topic ${TOPIC_ONLY}`); process.exit(1); }
mkdirSync(OUT, { recursive: true });
const UA = 'EasyResearchAssistant-library-build/2.0 (+https://easy-medical-research.web.app)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Two stop conditions reach the catalogue phase: the kill switch and the
// job-minutes deadline. Both are honoured here, at the top of every catalogue
// page, and not only in the paper loop. The search loops can sit for most of an
// hour on a slow or throttled source (run 59, 19 Dec: two shards spent 49 and 55
// minutes in the catalogue, and three others ran 62 minutes past a 40-minute
// budget there), and a condition that one loop honours lets a job that should
// stop carry on searching. Either stop keeps what the job has, records why, and
// lets the run finish as a normal stop.
let stoppedInCatalogue = '';
let stoppedInCatalogueBy = '';
function stopNow() {
  try { checkStop(); } catch (e) {
    if (e instanceof Stopped) { stoppedInCatalogue = e.reason; stoppedInCatalogueBy = 'kill switch'; return true; }
    throw e;
  }
  if (Date.now() >= HDEADLINE) {
    stoppedInCatalogue = `job minutes reached in the catalogue (cap ${Number.isFinite(MINUTES) ? `${MINUTES} min` : 'none'})`;
    stoppedInCatalogueBy = 'deadline';
    return true;
  }
  return false;
}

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
const report = { library: LIBRARY, licenceMode: LICENCE, topicOnly: TOPIC_ONLY || null, bulk: BULK || null, shard: `${SHARD_I}/${SHARD_N}`, started: new Date().toISOString(), queries: [], counts: {} };
const count = (k, n = 1) => { report.counts[k] = (report.counts[k] || 0) + n; };

// 1. Catalogue ------------------------------------------------------------------
// OpenAlex when an OPENALEX_KEY is set (it now needs a free key for real use);
// otherwise Europe PMC's own search, which needs no key and already carries
// the licence, retraction flags and abstract.
const SELECT = 'id,doi,title,publication_year,ids,type,cited_by_count,is_retracted,language,primary_location,relevance_score';
const FILTER = 'has_pmcid:true,is_retracted:false,publication_year:2000-2026,type:article|review,language:en';
const byKey = new Map(); // pmcid -> candidate
const QUERY_LIST = BULK ? [[BULK, BULK_MAX, 'paed-core']] : QUERIES;
const topicOf = new Map(QUERY_LIST.map(([q, , t]) => [q, t]));
const doiToPmc = new Map();
const meta = new Map(); // pmcid -> Europe PMC record facts
const epmcFacts = (r) => ({
  licence: r.license || '', isOpenAccess: r.isOpenAccess === 'Y', inEPMC: r.inEPMC === 'Y',
  pubTypes: [r.pubTypeList?.pubType || []].flat(), journal: r.journalInfo?.journal?.title || r.journalTitle || '',
  abstract: r.abstractText || '', title: r.title || '', pmid: r.pmid || null, doi: r.doi || null, year: Number(r.pubYear) || null,
  commentCorrection: r.commentCorrectionList || null, pubTypeRaw: r.pubTypeList || null,
});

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
    if (stopNow()) break;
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
    if (stopNow()) break;
    const query = `(${q}) AND ${EPMC_FILTER}`;
    // bulk: the list in the light form (ids, title, year), fast; licence and abstract come
    // later in the 40-at-a-time pass, for this shard's papers only
    const t0 = Date.now();
    const j = await get(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(query)}&resultType=${BULK && !ABSTRACTS ? 'lite' : 'core'}&format=json&pageSize=${Math.min(BULK ? 1000 : 500, max)}&cursorMark=${encodeURIComponent(cursor)}`);
    if (BULK) console.log(`catalogue page: ${j?.resultList?.result?.length || 0} rows in ${((Date.now() - t0) / 1000).toFixed(1)} s, ${got} so far`);
    const rows = j?.resultList?.result || [];
    if (!rows.length) break;
    for (const r of rows) {
      got += 1;
      const pmc = normPmc(r.pmcid);
      if (!pmc) continue;
      const pubTypes = [r.pubTypeList?.pubType || r.pubType || []].flat().join(' ').toLowerCase();
      add({ id: r.doi ? `https://doi.org/${normDoi(r.doi)}` : `PMID:${r.pmid || ''}`, pmc, doi: normDoi(r.doi), title: r.title, year: Number(r.pubYear) || null, type: /review/.test(pubTypes) ? 'review' : 'article', cites: r.citedByCount }, q, got);
      // bulk: the query itself asks for LICENSE "cc by" or "cc0", so the list row stands in
      // for the licence pass (which took minutes a call); the article's own licence, read
      // from its XML below, still wins when it is known
      if (!meta.has(pmc)) meta.set(pmc, BULK && !ABSTRACTS ? { ...epmcFacts(r), licence: 'cc by', bulkLicence: true, pubTypes: [r.pubType || ''].filter(Boolean), journal: r.journalTitle || '' } : epmcFacts(r));
      if (got >= max) break;
    }
    cursor = j.nextCursorMark && j.nextCursorMark !== cursor ? j.nextCursorMark : null;
    await sleep(150);
  }
  return got;
}

let useOpenAlex = Boolean(process.env.OPENALEX_KEY);
report.catalogue = useOpenAlex ? 'openalex' : 'europepmc';
for (const [q, max] of ADD ? [] : QUERY_LIST.filter(([, , t]) => !TOPIC_ONLY || t === TOPIC_ONLY)) {
  let got = 0;
  if (useOpenAlex) {
    try { got = await fromOpenAlex(q, max); } catch (e) {
      console.log(`OpenAlex refused (${String(e.message).slice(0, 4)}); using Europe PMC for the rest`);
      useOpenAlex = false; report.catalogue = 'openalex+europepmc';
    }
  }
  if (!useOpenAlex) got = await fromEuropePmc(q, max);
  report.queries.push({ q, rows: got });
  if (stoppedInCatalogue) { console.log(`stopping the catalogue: ${stoppedInCatalogueBy} - ${stoppedInCatalogue}`); break; }
  console.log(`catalogue "${q}": ${got}`);
}
let candidates = [...byKey.values()];
// Papers the owner's sources call for, named one by one (no search, no cap)
if (ADD) {
  candidates = ADD.map((a) => ({ pmcid: normPmc(a.pmcid), openalex: null, aliases: new Set(), dois: new Set(a.doi ? [normDoi(a.doi)] : []), pmcids: new Set([normPmc(a.pmcid)]), title: '', year: null, type: 'article', cites: 0, queries: new Set(['named']), score: 1, topic: a.topic, named: true }));
  for (const c of candidates) if (!TOPICS.includes(c.topic)) { console.log(`Unknown topic for ${c.pmcid}`); process.exit(1); }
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
  if (BULK) { c.topic = topicByTitle(c.title); c.onTopic = true; continue; }
  if (!c.named && IMNCI_TITLE.test(c.title)) c.topic = 'imnci';
  const abs = meta.get(c.pmcid)?.abstract || '';
  const re = ON_TOPIC_BY[c.topic];
  const topicHits = (abs.match(new RegExp(re.source, 'gi')) || []).length;
  c.onTopic = c.named || re.test(c.title) || topicHits >= 3;
}
candidates = candidates.filter((c) => { if (!c.onTopic) { count('off-topic title'); return false; } return true; });
candidates.sort((a, b) => b.rankScore - a.rankScore);
// One part of a split topic: every SHARD_N-th paper by its PMC number.
if (SHARD_N > 1) candidates = candidates.filter((c) => Number(c.pmcid.slice(3)) % SHARD_N === SHARD_I);
report.counts['candidates for this job'] = candidates.length;

// 2. Licence, retraction and source facts from Europe PMC -------------------------
const unknown = candidates.filter((c) => !meta.has(c.pmcid));
for (let i = 0; i < unknown.length; i += 40) {
  if (stopNow()) { console.log(`deadline in the licence pass: ${i} of ${unknown.length} looked up`); break; }
  if (i % 400 === 0) console.log(`licence pass: ${i} of ${unknown.length}`);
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
let batchPapers = 0;
let batchPassages = 0;
let stopped = stoppedInCatalogue || null;
let stoppedByKind = stoppedInCatalogueBy;

async function take(c) {
  const m = meta.get(c.pmcid);
  if (!m) { count('not in Europe PMC'); return null; }
  if (m.pubTypes.some((p) => /retract/i.test(p)) || /^retract/i.test(m.title)) { count('retracted or retraction notice'); return null; }
  const epmcCode = licenceCode(m.licence);
  licences[epmcCode] = (licences[epmcCode] || 0) + 1;
  const pol = licencePolicy(epmcCode, LICENCE);
  if (!pol.keep) { count(`licence excluded: ${epmcCode}`); return null; }
  if (ABSTRACTS) return takeAbstract(c, m, epmcCode, pol);
  const xml = await get(`https://www.ebi.ac.uk/europepmc/webservices/rest/${c.pmcid}/fullTextXML`, 'text');
  if (!xml) { count('no full text XML'); return null; }
  let art;
  try { art = readArticle(xml); } catch { count('full text not readable'); return null; }
  // the stricter of the two licence statements wins
  const xmlCode = licenceCode(art.licenceUrl, art.licenceText);
  const xmlKnown = !['unknown', 'other'].includes(xmlCode);
  const code = xmlKnown && (m.bulkLicence || !licencePolicy(xmlCode, LICENCE).keep || xmlCode === 'cc-by-nd') ? xmlCode : epmcCode;
  const policy = licencePolicy(code, LICENCE);
  if (!policy.keep) { count(`licence excluded by the article itself: ${code}`); return null; }
  const text = `${art.title} ${art.abstract.join(' ')}`;
  if (!CHILD.test(text) && !CHILD.test(m.journal)) { count('not about children'); return null; }
  if (!policy.abstractOnly && art.sections.reduce((n, s) => n + s.paragraphs.length, 0) < 3) { count('body text missing (scan only)'); return null; }
  const paper = { id: c.pmcid, abstract: art.abstract.length ? art.abstract : (m.abstract ? [m.abstract.replace(/<[^>]+>/g, '')] : []), sections: art.sections, abstractOnly: policy.abstractOnly };
  const { passages, quarantined: q } = toPassages(paper);
  if (!passages.length) { count('no usable passages'); return null; }
  const servable = servableFor(code, LICENCE);
  const rows = passages.map((p) => ({ ...p, topic: c.topic, licence: code, servable, translate: policy.translate }));
  const title = art.title || c.title;
  const abstractText = paper.abstract.join(' ');
  const topicRe = ON_TOPIC_BY[c.topic];
  const record = {
    id: c.pmcid, title, journal: art.journal || m.journal, year: art.year || c.year,
    doi: art.doi || [...c.dois][0] || null, pmid: art.pmid, pmcid: c.pmcid, url: `https://europepmc.org/article/PMC/${c.pmcid.slice(3)}`,
    licence: code, servable, abstractOnly: policy.abstractOnly, translate: policy.translate,
    type: art.articleType || c.type, pubTypes: m.pubTypes,
    // v2 ranking inputs, recorded here so merge ranks without reading anything else
    titleHits: hits(topicRe, title), abstractHits: hits(topicRe, abstractText),
    evidence: evidenceType(m.pubTypes, title), cites: c.cites,
    // v2 status: merge.mjs checks both against Europe PMC and updates them
    preprint: false, retracted: false, retractionNotice: null, status: 'unchecked',
    aliases: { openalex: [...c.aliases], doi: [...c.dois], pmcid: [...c.pmcids] }, queries: [...c.queries], passages: passages.length, topic: c.topic,
  };
  return { record, rows, quarantined: q };
}

// Phase 2: the abstract as the paper's passages, from the list row alone.
const stripTags = (t) => String(t || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
function takeAbstract(c, m, code, policy) {
  const corr = [].concat(m.commentCorrection?.commentCorrection || []);
  if (corr.some((x) => /^retract|retraction in|withdraw/i.test(String(x?.type || '')))) { count('retracted or retraction notice'); return null; }
  const abs = stripTags(m.abstract);
  const title = stripTags(m.title || c.title);
  if (!abs) { count('no abstract'); return null; }
  if (!CHILD.test(`${title} ${abs}`) && !CHILD.test(m.journal)) { count('not about children'); return null; }
  const paper = { id: c.pmcid, abstract: [abs], sections: [], abstractOnly: true };
  const { passages, quarantined: q } = toPassages(paper);
  if (!passages.length) { count('no usable passages'); return null; }
  const servable = servableFor(code, LICENCE);
  const rows = passages.map((p) => ({ ...p, topic: c.topic, licence: code, servable, translate: policy.translate }));
  const topicRe = ON_TOPIC_BY[c.topic];
  const record = {
    id: c.pmcid, title, journal: m.journal, year: m.year || c.year,
    doi: normDoi(m.doi) || [...c.dois][0] || null, pmid: m.pmid || null, pmcid: c.pmcid, url: `https://europepmc.org/article/PMC/${c.pmcid.slice(3)}`,
    licence: code, servable, abstractOnly: true, fromAbstract: true, translate: policy.translate,
    type: c.type, pubTypes: m.pubTypes,
    titleHits: hits(topicRe, title), abstractHits: hits(topicRe, abs),
    evidence: evidenceType(m.pubTypes, title), cites: c.cites,
    preprint: false, retracted: false, retractionNotice: null, status: 'unchecked',
    aliases: { openalex: [...c.aliases], doi: [...c.dois], pmcid: [...c.pmcids] }, queries: [...c.queries], passages: passages.length, topic: c.topic,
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

/** One ledger line and a stop check, after every batch of kept papers. */
function batchDone(reason = '') {
  const line = recordBatch({
    phase: 'harvest', model: 'europepmc', units: batchPapers, unit: 'papers',
    cap: Number(BUDGET.jobMinutes), capUnit: 'jobMinutes', stopReason: reason, library: LIBRARY,
  });
  report.ledger = report.ledger || [];
  report.ledger.push({ papers: batchPapers, passages: batchPassages, minutes: Number(((Date.now() - HDEADLINE) / 60000 + (Number.isFinite(MINUTES) ? MINUTES : 0)).toFixed(1)), stopReason: reason, committed: line.commit.committed });
  batchPapers = 0; batchPassages = 0;
}

const POOL = Math.max(1, Number(process.env.HARVEST_POOL) || 8);
let next = 0;
async function worker() {
  while (papers.length < LIMIT && next < candidates.length && Date.now() < HDEADLINE && !stopped) {
    try { checkStop(); } catch (e) {
      if (e instanceof Stopped) { stopped = e.reason; stoppedByKind = 'kill switch'; break; }
      throw e;
    }
    const c = candidates[next++];
    tried += 1;
    try {
      const got = await take(c);
      if (got && papers.length < LIMIT) {
        keep(got);
        batchPapers += 1; batchPassages += got.rows.length;
        // one ledger line per 25 papers, and the switch re-read before the next one
        if (batchPapers >= 25) batchDone('');
      }
    } catch (e) { count('fetch errors'); console.log('error', c.pmcid, String(e.message || e).slice(0, 120)); }
    if (tried % 100 === 0) console.log(`tried ${tried}, kept ${papers.length}, passages ${passageCount}`);
    await sleep(100);
  }
}
await Promise.all(Array.from({ length: POOL }, worker));
if (stopped) { count(stoppedByKind === 'deadline' ? 'stopped at the job-minutes cap' : 'stopped by the kill switch'); console.log(`${stoppedByKind}: ${stopped}; keeping ${papers.length} papers`); }
if (next < candidates.length && papers.length < LIMIT) { report.counts['left untried at the time limit'] = candidates.length - next; console.log(`time limit: ${candidates.length - next} candidates left untried`); }
if (batchPapers) batchDone(stopped ? (stoppedByKind || 'kill switch') : 'end of job');
passagesOut.end();
await finished(passagesFile);

// 4. Keyword index and reports ----------------------------------------------------
if (!TOPIC_ONLY && !BULK) writeFileSync(`${OUT}/bm25.json.gz`, gzipSync(serializeIndex(buildIndex(allForIndex))));
writeFileSync(`${OUT}/papers.json`, JSON.stringify({ library: LIBRARY, licenceMode: LICENCE, built: new Date().toISOString(), papers }, null, 0));
const pending = pendingLicence(Object.keys(licences));
Object.assign(report, {
  finished: new Date().toISOString(),
  papers: papers.length, byTopic: papers.reduce((a, p) => ({ ...a, [p.topic]: (a[p.topic] || 0) + 1 }), {}),
  caps: 'applied in merge.mjs by rank', passages: passageCount, candidatesTried: tried,
  budget: BUDGET, stoppedBy: stopped || null,
  quarantine: { passages: quarantined, rate: passageCount ? Number((quarantined / (quarantined + passageCount)).toFixed(4)) : 0, samples: quarantine.slice(0, 50) },
  licencesSeen: licences,
  licencesKept: papers.reduce((a, p) => ({ ...a, [p.licence]: (a[p.licence] || 0) + 1 }), {}),
  pendingLicence: pending,
  abstractOnly: papers.filter((p) => p.abstractOnly).length,
  dedup: { merged: report.counts['duplicates merged'] || 0, withAliases: papers.filter((p) => p.aliases.doi.length > 1 || p.aliases.pmcid.length > 1 || p.aliases.openalex.length > 1).length },
  years: papers.reduce((a, p) => ({ ...a, [p.year]: (a[p.year] || 0) + 1 }), {}),
  estimatedTokens: allForIndex.reduce((n, p) => n + Math.round(p.text.split(/\s+/).length * 1.33), 0),
});
writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 1));
console.log(JSON.stringify({
  papers: report.papers, byTopic: report.byTopic, passages: report.passages, quarantineRate: report.quarantine.rate,
  tokens: report.estimatedTokens, licenceMode: LICENCE, pendingLicence: pending.total, counts: report.counts,
}, null, 1));
