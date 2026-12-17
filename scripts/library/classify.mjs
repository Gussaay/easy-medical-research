// Source type and date for every library paper (the honesty plan, 2026-12-13):
// sourceClass (GUIDELINE, POLICY, SYSTEMATIC_REVIEW, PRIMARY_STUDY, OTHER) and
// effectiveDate with dateSource (version, publication, publication_year, ingest).
// Reads Europe PMC publication types and first publication date, applies the
// owner's list in agent/sources-allowlist.json, and writes them into
// papers.json, which the agent's function and the tests read. Every passage
// takes its paper's type and date. Prints counts only.
//   OUT=out/library node scripts/library/classify.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { classifySource, effectiveDate } from '../../agent-functions/core/honesty.js';
import { licenceMode, servableFor, pendingLicence } from '../../agent-functions/core/licence.js';
import { budgetFromEnv } from './v2/budget.mjs';
import { checkStop, Stopped } from './v2/stop.mjs';
import { recordBatch } from './v2/ledger.mjs';

const OUT = process.env.OUT || 'out/library';
// v2: a budget block, the kill switch before each batch, a ledger line per batch,
// and the licence flags stamped on every paper (mode from LIBRARY_LICENCE_MODE).
const BUDGET = budgetFromEnv('classify');
const MODE = licenceMode(process.env.LIBRARY_LICENCE_MODE);
const LIBRARY = process.env.LIBRARY_ID || 'core';
let batchPapers = 0;
const UA = 'EasyResearchAssistant/1.0 (library build; https://easy-medical-research.web.app)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, tries = 2) {
  for (let i = 0; i < tries; i += 1) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
      if (r.status === 429 || r.status >= 500) { console.log(`europe pmc ${r.status}`); await sleep(1500 * 2 ** i); continue; }
      if (!r.ok) throw new Error(`${r.status}`);
      return await r.json();
    } catch (e) {
      if (i === tries - 1) throw e;
      await sleep(1000 * 2 ** i);
    }
  }
  return null;
}

const file = `${OUT}/papers.json`;
const lib = JSON.parse(readFileSync(file, 'utf8'));
const allow = JSON.parse(readFileSync(process.env.ALLOWLIST || 'agent/sources-allowlist.json', 'utf8'));
const papers = lib.papers;

// Europe PMC facts, 40 papers a request (as in harvest.mjs)
const facts = new Map();
const need = papers.filter((p) => !p.register && p.pmcid && (!p.pubTypes || !p.publicationDate));
let failed = 0;
// Europe PMC can slow down for hours; after this many minutes the rest are
// classified from their article type, title and year alone (counted below).
const STOP = Date.now() + Number(process.env.CLASSIFY_MINUTES || 12) * 60000;
for (let i = 0; i < need.length; i += 40) {
  try { checkStop(); } catch (e) {
    if (e instanceof Stopped) { console.log(`stopped: ${e.reason}; keeping what is classified`); break; }
    throw e;
  }
  if (i >= Number(BUDGET.maxPapers)) { console.log(`cap reached: maxPapers ${BUDGET.maxPapers}`); break; }
  if (Date.now() > STOP) { failed += need.length - i; console.log(`time limit: ${need.length - i} papers left to type and title only`); break; }
  if ((i / 40) % 10 === 0) console.log(`europe pmc ${i}/${need.length}`);
  const batch = need.slice(i, i + 40);
  const query = batch.map((p) => `PMCID:${p.pmcid}`).join(' OR ');
  try {
    const j = await get(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(`(${query})`)}&resultType=core&format=json&pageSize=100`);
    for (const r of j?.resultList?.result || []) {
      const id = String(r.pmcid || '').toUpperCase();
      facts.set(id, { pubTypes: [r.pubTypeList?.pubType || []].flat(), publicationDate: r.firstPublicationDate || r.electronicPublicationDate || null });
    }
  } catch (e) { failed += batch.length; if (failed === batch.length) console.log(`europe pmc error: ${e?.name || 'error'} ${String(e?.message || '').slice(0, 60)}`); }
  batchPapers += batch.length;
  recordBatch({ phase: 'classify', model: 'europepmc', units: batchPapers, unit: 'papers', cap: Number(BUDGET.maxPapers), capUnit: 'papers', stopReason: '', library: LIBRARY });
  batchPapers = 0;
  await sleep(150);
}

const counts = { sourceClass: {}, dateSource: {}, fromEuropePmc: 0, europePmcFailed: failed };
for (const p of papers) {
  // register entries (register.mjs) carry their own type and version date
  if (p.register) { counts.sourceClass[p.sourceClass] = (counts.sourceClass[p.sourceClass] || 0) + 1; counts.dateSource[p.dateSource] = (counts.dateSource[p.dateSource] || 0) + 1; continue; }
  const f = facts.get(String(p.pmcid || '').toUpperCase());
  if (f) { counts.fromEuropePmc += 1; p.pubTypes = f.pubTypes; if (f.publicationDate) p.publicationDate = f.publicationDate; }
  const entry = allow.sources.find((a) => (a.id && a.id === p.id) || (a.doi && String(a.doi).toLowerCase() === String(p.doi || '').toLowerCase())
    || (a.publisher && a.publisher === p.publisher) || (a.series && a.series === p.series));
  p.sourceClass = classifySource(p, allow.sources);
  p.servable = servableFor(p.licence || 'unknown', MODE);
  const d = effectiveDate(p);
  p.effectiveDate = d.date;
  p.dateSource = d.source;
  p.superseded = Boolean(entry?.superseded);
  p.inForceOverride = Boolean(entry?.inForce);
  counts.sourceClass[p.sourceClass] = (counts.sourceClass[p.sourceClass] || 0) + 1;
  counts.dateSource[p.dateSource] = (counts.dateSource[p.dateSource] || 0) + 1;
}

// The corpus version names exactly this library: its papers and their classes.
const h = createHash('sha256');
for (const p of [...papers].sort((a, b) => (a.id < b.id ? -1 : 1))) h.update(`${p.id}|${p.passages}|${p.sourceClass}|${p.effectiveDate}\n`);
lib.corpusVersion = `${lib.library}-${h.digest('hex').slice(0, 12)}`;
lib.allowlistVersion = allow.version;
writeFileSync(file, JSON.stringify(lib));
console.log(JSON.stringify({ papers: papers.length, corpusVersion: lib.corpusVersion, allowlist: allow.version, licenceMode: MODE, pendingLicence: pendingLicence(papers.map((p) => p.licence || 'unknown')).total, ...counts }));
