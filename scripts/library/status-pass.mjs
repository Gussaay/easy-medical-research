// The status pass (v2): one Europe PMC record per paper, read for retraction,
// expression of concern, preprint and publication status, with the date and the
// source of every verdict. It writes out/library/status.json and nothing else:
// the backfill folds these fields into its one pass, so no document is written
// twice.
//
// `retracted: true` means the source flagged it. Its absence means "not
// flagged", and status.json is the record of what was checked and when.
//
//   OUT=out/library BUDGET=... node scripts/library/status-pass.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { budgetFromEnv } from './v2/budget.mjs';
import { checkStop, Stopped } from './v2/stop.mjs';
import { recordBatch } from './v2/ledger.mjs';
import { fetchStatusRecords } from './v2/status.mjs';

const OUT = process.env.OUT || 'out/library';
const BUDGET = budgetFromEnv('status');
const LIBRARY = process.env.LIBRARY_ID || 'child-core-v2';
const papers = JSON.parse(readFileSync(`${OUT}/papers.json`, 'utf8')).papers;
const path = `${OUT}/status.json`;
const done = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
const need = papers.filter((p) => !p.register && !done[p.id]).slice(0, Number(BUDGET.maxPapers));
console.log(`status: ${need.length} to check, ${Object.keys(done).length} already checked`);

let checked = 0;
let stopReason = '';
for (let i = 0; i < need.length; i += 40) {
  try { checkStop(); } catch (e) {
    if (e instanceof Stopped) { stopReason = `kill switch: ${e.reason}`; break; }
    throw e;
  }
  const batch = need.slice(i, i + 40).map((p) => ({ id: p.id, doi: p.doi, pmid: p.pmid, pmcid: p.pmcid, title: p.title }));
  const got = await fetchStatusRecords(batch);
  for (const [id, v] of got) { done[id] = v; checked += 1; }
  writeFileSync(path, JSON.stringify(done));
  recordBatch({ phase: 'status', model: 'europepmc', units: batch.length, unit: 'papers', cap: Number(BUDGET.maxPapers), capUnit: 'papers', stopReason: '', library: LIBRARY });
  if (i % 400 === 0) console.log(`${i}/${need.length} (${checked} answered)`);
}
writeFileSync(path, JSON.stringify(done));
const all = Object.values(done);
const counts = {
  checked: all.length,
  retracted: all.filter((x) => x.retracted).length,
  expressionOfConcern: all.filter((x) => x.expressionOfConcern).length,
  preprint: all.filter((x) => x.preprint).length,
  published: all.filter((x) => x.peerReview === 'published').length,
  unknown: all.filter((x) => x.peerReview === 'unknown').length,
  unchecked: papers.filter((p) => !p.register && !done[p.id]).length,
};
recordBatch({ phase: 'status', model: 'europepmc', units: 0, unit: 'papers', cap: Number(BUDGET.maxPapers), capUnit: 'papers', stopReason: stopReason || 'complete', library: LIBRARY });
writeFileSync(`${OUT}/status-summary.json`, JSON.stringify({ ...counts, at: new Date().toISOString(), stopReason: stopReason || 'complete' }, null, 1));
console.log(JSON.stringify({ ...counts, stopReason: stopReason || 'complete' }, null, 1));
