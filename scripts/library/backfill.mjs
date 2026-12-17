// The backfill: one PATCH per record, the frozen schema, nothing else touched.
//
// Reads the library (papers, passages, vectors) and the three passes that ran
// before it (authors, status, journals), and writes every schema field onto
// papers/{pmcid} and passages/{id} with an update mask, so a document keeps its
// text, its vector and its section exactly as they are. Only the fields the mask
// names are written; the app serves what it served before.
//
// Rules it keeps:
//   - a budget block is required (maxWrites), the stop file is re-read before
//     every batch, and reaching the cap is a normal stop, not a failure;
//   - one ledger line per batch, committed, so the spend can be read from the
//     repo;
//   - a batch that fails is retried twice, then recorded and skipped, and the
//     run reports how many documents were attempted, written and left;
//   - DRY_RUN=1 writes nothing and prints the counts.
//   OUT=out/library BUDGET=... FIREBASE_SA=... node scripts/library/backfill.mjs
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { call, fsValue, PROJECT, docId } from './gcp.mjs';
import { budgetFromEnv } from './v2/budget.mjs';
import { checkStop, Stopped } from './v2/stop.mjs';
import { recordBatch } from './v2/ledger.mjs';
import { passageFields, paperFields, PASSAGE_FIELDS, PAPER_FIELDS } from './v2/schema.mjs';
import { licenceMode } from '../../agent-functions/core/licence.js';

const OUT = process.env.OUT || 'out/library';
const BUDGET = budgetFromEnv('backfill');
const MAX = Number(BUDGET.maxWrites);
const BATCH = Number(process.env.BATCH || 500);
const DRY = String(process.env.DRY_RUN || '') === '1';
const LIBRARY = process.env.LIBRARY_ID || 'child-core-v2';
const mode = licenceMode(process.env.LIBRARY_LICENCE_MODE || 'all');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (p, fallback = {}) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : fallback);

const papers = JSON.parse(readFileSync(`${OUT}/papers.json`, 'utf8')).papers;
const rows = gunzipSync(readFileSync(`${OUT}/passages.jsonl.gz`)).toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const ids = readJson(`${OUT}/embeddings.ids.json`, []);
const at = new Set(ids);
const authors = readJson(`${OUT}/authors.json`);
const statuses = readJson(`${OUT}/status.json`);
const journals = readJson(`${OUT}/journals.json`);
const byId = new Map(papers.map((p) => [p.id, p]));

console.log(`backfill: ${papers.length} papers, ${rows.length} passages, ${at.size} with a vector`);
console.log(`backfill: authors ${Object.keys(authors).length}, status ${Object.keys(statuses).length}, journals ${Object.keys(journals).length}, mode ${mode}, cap ${MAX} writes${DRY ? ', DRY RUN' : ''}`);

/** One PATCH with an update mask: only these fields are written. */
const patch = (docs) => call('POST', '/documents:commit', {
  writes: docs.map((d) => ({
    update: { name: `projects/${PROJECT}/databases/(default)/documents/${d.path}`, fields: Object.fromEntries(Object.entries(d.data).map(([k, v]) => [k, fsValue(v)])) },
    updateMask: { fieldPaths: Object.keys(d.data) },
  })),
});
// Preflight: read one paper and one passage as they are now, so the log shows
// what the mask must not touch (text, section, embedding) before anything is written.
const preflight = async () => {
  const out = {};
  for (const path of [`papers/${papers[0]?.id}`, `passages/${docId(rows[0]?.id || '')}`]) {
    if (/undefined$/.test(path)) continue;
    const r = await call('GET', `/documents/${path.replace('/', '/')}`);
    if (!r.ok) { out[path] = `read failed ${r.status} ${String(r.msg || '').slice(0, 80)}`; continue; }
    const f = r.j.fields || {};
    out[path] = { fields: Object.keys(f).sort(), textChars: String(f.text?.stringValue || '').length, hasEmbedding: Boolean(f.embedding) };
  }
  return out;
};

const work = [];
for (const p of papers) {
  const j = journals[p.id] || null;
  work.push({ path: `papers/${p.id}`, data: paperFields(p, { mode, authors: authors[p.id] || '', status: statuses[p.id] || null, journal: j }), kind: 'paper' });
}
for (const r of rows) {
  const p = byId.get(r.paperId) || {};
  const j = journals[r.paperId] || null;
  work.push({ path: `passages/${docId(r.id)}`, data: passageFields(p, r, { mode, hasVector: at.has(r.id), authors: authors[r.paperId] || '', status: statuses[r.paperId] || null, journal: j }), kind: 'passage' });
}

let attempted = 0;
let written = 0;
let failed = 0;
const failures = [];
let stopReason = '';
const startedAt = new Date().toISOString();

if (DRY) {
  const sample = work.slice(0, 1).concat(work.find((w) => w.kind === 'passage') || []);
  console.log(`backfill: would write ${work.length} documents in ${Math.ceil(work.length / BATCH)} batches`);
  console.log(`backfill: passage field list (${PASSAGE_FIELDS.length}): ${PASSAGE_FIELDS.join(', ')}`);
  console.log(`backfill: paper field list (${PAPER_FIELDS.length}): ${PAPER_FIELDS.join(', ')}`);
  console.log(`backfill: sample ${JSON.stringify(sample.map((s) => ({ path: s.path, fields: Object.keys(s.data) })))}`);
  process.exit(0);
}

const before = DRY ? {} : await preflight();
if (!DRY) console.log(`backfill: before ${JSON.stringify(before)}`);

for (let i = 0; i < work.length && attempted < MAX; i += BATCH) {
  try { checkStop(); } catch (e) {
    if (e instanceof Stopped) { stopReason = `kill switch: ${e.reason}`; break; }
    throw e;
  }
  const slice = work.slice(i, Math.min(i + BATCH, work.length, i + (MAX - attempted)));
  attempted += slice.length;
  let done = false;
  for (let tryNo = 0; tryNo < 3 && !done; tryNo += 1) {
    const r = await patch(slice);
    if (r.ok) { written += slice.length; done = true; break; }
    if (tryNo === 2) {
      failed += slice.length;
      failures.push({ from: i, count: slice.length, status: r.status, message: String(r.msg || '').slice(0, 200) });
      console.log(`batch ${i / BATCH + 1}: failed after 3 tries (${r.status} ${String(r.msg || '').slice(0, 120)})`);
    } else await sleep(1000 * 2 ** tryNo);
  }
  // Firestore charges per document written, whatever it cost us in tries: the
  // ledger records the documents this batch actually wrote.
  recordBatch({ phase: 'backfill', model: 'firestore', units: done ? slice.length : 0, unit: 'writes', costUsd: (done ? slice.length : 0) * 0.09 / 100000, cap: MAX, capUnit: 'writes', stopReason: done ? '' : 'batch failed', library: LIBRARY });
  if ((i / BATCH) % 10 === 0) console.log(`backfill: ${written}/${work.length} written`);
  await sleep(50);
}

// After: read a few records back, so the report carries what the app will see.
const spotCheck = [];
if (!DRY) {
  const pick = [work[0], work[1], work.find((w) => w.kind === 'passage'), ...work.slice(-1)].filter(Boolean);
  for (const w of pick) {
    const r = await call('GET', `/documents/${w.path}`);
    if (!r.ok) { spotCheck.push({ path: w.path, error: `${r.status}` }); continue; }
    const f = r.j.fields || {};
    spotCheck.push({
      path: w.path,
      fields: Object.keys(f).sort(),
      textChars: String(f.text?.stringValue || '').length,
      hasEmbedding: Boolean(f.embedding),
      journalIssn: f.journalIssn?.stringValue || null,
      journalQuartile: f.journalQuartile?.stringValue || null,
      journalType: f.journalType?.stringValue || null,
      citation: String(f.citation?.stringValue || '').slice(0, 160),
      retracted: f.retracted?.booleanValue ?? null,
      servable: f.servable?.booleanValue ?? null,
    });
  }
  console.log(`backfill: spot check ${JSON.stringify(spotCheck)}`);
}

const report = { at: startedAt, before, spotCheck, finishedAt: new Date().toISOString(), papers: papers.length, passages: rows.length, documents: work.length, attempted, written, failed, failures, stopReason, projectedUsd: Math.round(work.length * 0.09 / 100000 * 1e6) / 1e6, chargedUsd: Math.round(written * 0.09 / 100000 * 1e6) / 1e6, mode, library: LIBRARY };
writeFileSync(`${OUT}/backfill-report.json`, JSON.stringify(report, null, 2));
console.log(`backfill: attempted ${attempted}, written ${written}, failed ${failed}${stopReason ? `, stopped: ${stopReason}` : ''}`);
console.log(`backfill: documents ${work.length}, charged at $0.09/100k = $${report.chargedUsd}`);
if (failures.length) console.log(`backfill: failures ${JSON.stringify(failures)}`);
