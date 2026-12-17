// The journal pass: what the sources state about the journal each paper sits in.
//
// Two reads, both free and read-only:
//   1. Europe PMC's own record for the paper, for the journal's ISSNs, its
//      open-access flag and the PMID that proves PubMed indexing.
//   2. The SCImago SJR list, matched on ISSN only (every ISSN the journal
//      carries), for the SJR best quartile, SJR, H index, publisher, open
//      access and the source's own categories.
//
// Writes out/library/journals.json: paperId -> journal fields, and nothing to
// Firestore; the backfill folds them into its one pass. A journal with no ISSN
// match gets an empty quartile and a "unverified" source string, never a rank
// guessed from its title.
//
//   OUT=out/library BUDGET=... node scripts/library/journals.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { budgetFromEnv } from './v2/budget.mjs';
import { checkStop, Stopped } from './v2/stop.mjs';
import { recordBatch } from './v2/ledger.mjs';
import { parseScimago, journalFieldsFor, SCIMAGO_CSV, SCIMAGO_MIRROR } from './v2/journals.mjs';

const OUT = process.env.OUT || 'out/library';
const BUDGET = budgetFromEnv('journals');
const LIBRARY = process.env.LIBRARY_ID || 'child-core-v2';
const UA = 'EasyResearchAssistant-library-build/2.0 (+https://easy-medical-research.web.app)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const papers = JSON.parse(readFileSync(`${OUT}/papers.json`, 'utf8')).papers;
const metaPath = `${OUT}/journals-issn.json`;
const outPath = `${OUT}/journals.json`;
const meta = existsSync(metaPath) ? JSON.parse(readFileSync(metaPath, 'utf8')) : {};
const need = papers.filter((p) => !p.register && p.doi && !meta[p.id]).slice(0, Number(BUDGET.maxPapers));
console.log(`journals: ${need.length} to fetch, ${Object.keys(meta).length} already there, ${papers.length} papers`);

let batchCount = 0;
let stopReason = '';
for (let i = 0; i < need.length; i += 40) {
  try { checkStop(); } catch (e) {
    if (e instanceof Stopped) { stopReason = `kill switch: ${e.reason}`; break; }
    throw e;
  }
  const batch = need.slice(i, i + 40);
  const query = batch.map((p) => `DOI:"${p.doi}"`).join(' OR ');
  try {
    const r = await fetch(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(`(${query})`)}&resultType=core&format=json&pageSize=100`, {
      headers: { accept: 'application/json', 'user-agent': UA }, signal: AbortSignal.timeout(60000),
    });
    if (!r.ok) throw new Error(`${r.status}`);
    const j = await r.json();
    for (const rec of j?.resultList?.result || []) {
      const owner = batch.find((p) => p.doi && String(rec.doi || '').toLowerCase() === String(p.doi).toLowerCase());
      if (!owner) continue;
      const ji = rec.journalInfo || {};
      const jr = ji.journal || {};
      meta[owner.id] = {
        issns: [jr.issn, jr.essn].filter(Boolean), journal: jr.title || null,
        pmid: rec.pmid || null, isOpenAccess: rec.isOpenAccess === 'Y',
        publisher: ji.publisher || rec.publisher || null,
      };
    }
    writeFileSync(metaPath, JSON.stringify(meta));
  } catch (e) {
    console.log(`batch ${i / 40 + 1}: ${String(e?.message || e).slice(0, 80)}`);
  }
  batchCount += batch.length;
  recordBatch({ phase: 'journals', model: 'europepmc', units: batchCount, unit: 'papers', cap: Number(BUDGET.maxPapers), capUnit: 'papers', stopReason: '', library: LIBRARY });
  batchCount = 0;
  await sleep(150);
}
writeFileSync(metaPath, JSON.stringify(meta));

// The SCImago list. Fetched here, at run time, because the site refuses a plain
// download from some networks; the pipeline's own environment reaches it.
const fetchedAt = new Date().toISOString().slice(0, 10);
let csv = '';
let via = null;
const getCsv = async (url) => {
  const r = await fetch(url, { headers: { accept: 'text/csv,*/*', 'user-agent': UA }, signal: AbortSignal.timeout(120000) });
  if (!r.ok) throw new Error(`${r.status}`);
  return r.text();
};
try {
  // SCIMAGO_FILE lets a copy of the same file be used where the site refuses a
  // plain download; the source string still names the official CSV.
  if (process.env.SCIMAGO_FILE) { csv = readFileSync(process.env.SCIMAGO_FILE, 'utf8'); via = process.env.SCIMAGO_FILE; }
  else {
    try { csv = await getCsv(SCIMAGO_CSV); via = SCIMAGO_CSV; } catch (e1) {
      console.log(`scimago: official fetch failed (${String(e1?.message || e1).slice(0, 60)}); trying the published copy`);
      csv = await getCsv(SCIMAGO_MIRROR); via = SCIMAGO_MIRROR;
    }
  }
} catch (e) {
  console.log(`scimago: fetch failed (${String(e?.message || e).slice(0, 80)}); every quartile stays unverified`);
}
const scimago = parseScimago(csv);
// A copy is only trusted if it parses as the same list: a year in its header and
// a plausible row count. Anything else leaves every quartile unverified.
if (csv && (!scimago.listYear || scimago.rows < 1000)) {
  console.log('scimago: the file does not look like the journal list; every quartile stays unverified');
  scimago.byIssn.clear();
}
console.log(`scimago: ${scimago.rows} rows, list year ${scimago.listYear}, ${scimago.byIssn.size} ISSNs, via ${via || 'nothing'}`);

const out = {};
let matched = 0;
for (const p of papers) {
  const m = meta[p.id];
  if (!m) continue;
  const f = journalFieldsFor({ issns: m.issns, pmid: m.pmid }, scimago, { fetchedAt, via });
  if (f.journalQuartile) matched += 1;
  out[p.id] = f;
}
writeFileSync(outPath, JSON.stringify(out));
console.log(`journals: ${Object.keys(out).length} papers, ${matched} with a quartile, written to ${outPath}`);
