// The author pass: Europe PMC's author string for every journal paper, so a
// result can be cited with its authors instead of as a title stub.
//
// Reads papers.json, fetches in batches of 40 (81 requests for the 3,242 journal
// papers, free), and writes out/library/authors.json: id -> author string. It
// writes nothing to Firestore; the backfill folds the string into its one pass.
//
//   OUT=out/library BUDGET=... node scripts/library/authors.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { budgetFromEnv } from './v2/budget.mjs';
import { checkStop, Stopped } from './v2/stop.mjs';
import { recordBatch } from './v2/ledger.mjs';

const OUT = process.env.OUT || 'out/library';
const BUDGET = budgetFromEnv('authors');
const LIBRARY = process.env.LIBRARY_ID || 'child-core-v2';
const UA = 'EasyResearchAssistant-library-build/2.0 (+https://easy-medical-research.web.app)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const papers = JSON.parse(readFileSync(`${OUT}/papers.json`, 'utf8')).papers;
const path = `${OUT}/authors.json`;
const done = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
const need = papers.filter((p) => !p.register && (p.doi || p.pmid) && !done[p.id]).slice(0, Number(BUDGET.maxPapers));
console.log(`authors: ${need.length} to fetch, ${Object.keys(done).length} already there, ${papers.length} papers`);

let fetched = 0;
let failed = 0;
let batchCount = 0;
let stopReason = '';
for (let i = 0; i < need.length; i += 40) {
  try { checkStop(); } catch (e) {
    if (e instanceof Stopped) { stopReason = `kill switch: ${e.reason}`; break; }
    throw e;
  }
  const batch = need.slice(i, i + 40);
  // DOI first: a PMCID-only lookup returns nothing on this corpus while the DOI finds the record
  const query = batch.map((p) => (p.doi ? `DOI:"${p.doi}"` : `EXT_ID:${p.pmid}`)).join(' OR ');
  try {
    const r = await fetch(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(`(${query})`)}&resultType=core&format=json&pageSize=100`, {
      headers: { accept: 'application/json', 'user-agent': UA }, signal: AbortSignal.timeout(60000),
    });
    if (!r.ok) throw new Error(`${r.status}`);
    const j = await r.json();
    for (const rec of j?.resultList?.result || []) {
      const owner = batch.find((p) => (p.doi && String(rec.doi || '').toLowerCase() === String(p.doi).toLowerCase()) || (p.pmid && String(rec.pmid) === String(p.pmid)));
      const authors = String(rec.authorString || '').trim();
      if (owner && authors) { done[owner.id] = authors.slice(0, 300); fetched += 1; }
    }
    writeFileSync(path, JSON.stringify(done));
  } catch (e) {
    failed += batch.length;
    console.log(`batch ${i / 40 + 1}: ${String(e?.message || e).slice(0, 80)}`);
  }
  batchCount += batch.length;
  recordBatch({ phase: 'authors', model: 'europepmc', units: batchCount, unit: 'papers', cap: Number(BUDGET.maxPapers), capUnit: 'papers', stopReason: '', library: LIBRARY });
  batchCount = 0;
  if (i % 400 === 0) console.log(`${i}/${need.length}`);
  await sleep(150);
}
writeFileSync(path, JSON.stringify(done));
recordBatch({ phase: 'authors', model: 'europepmc', units: 0, unit: 'papers', cap: Number(BUDGET.maxPapers), capUnit: 'papers', stopReason: stopReason || 'complete', library: LIBRARY });
console.log(JSON.stringify({ fetched, withAuthors: Object.keys(done).length, failed, stopReason: stopReason || 'complete' }));
