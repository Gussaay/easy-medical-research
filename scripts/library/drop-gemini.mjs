// Remove the retired Gemini vector field (`embedding`, gemini-embedding-001) from
// passages, in daily batches inside the Firestore free tier (owner, 21 Dec 2026).
//
// Order, as the owner set it:
//   1. no code path falls back to `embedding` (agent-functions/core/librarymode.js), deployed;
//   2. MODE=snapshot: copy both library documents before any write (2 reads);
//   3. MODE=drop: up to CAP documents a day (default 15,000), then one real search;
//   4. after the last batch, the vector indexes on `embedding` are removed (separately).
//
// Cost: no document reads to find the documents (their ids come from the deployed
// library bundle), one write per document, plus one read-back after the first batch.
// Each write names only `embedding` in its mask and carries no value for it, which
// deletes that one field and nothing else; `exists: true` means no document is created.
//
//   MODE=snapshot FIREBASE_SA=... node scripts/library/drop-gemini.mjs
//   MODE=drop START=0 CAP=15000 IDS=out/library/passages.jsonl.gz FIREBASE_SA=... node scripts/library/drop-gemini.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { call, PROJECT } from './gcp.mjs';

const MODE = process.env.MODE || 'snapshot';
const FIELD = 'embedding';
const HARD_CAP = 15000; // writes per day for this job, under the 20,000 free writes
const CAP = Math.min(Number(process.env.CAP || HARD_CAP), HARD_CAP);
const START = Math.max(0, Number(process.env.START || 0));
const BATCH = 500;
const ROOT = `projects/${PROJECT}/databases/(default)/documents`;
const docId = (id) => String(id).replace(/[#/]/g, '_');

if (MODE === 'snapshot') {
  mkdirSync('out/snapshot', { recursive: true });
  for (const id of ['child-core-v1', 'child-core-v2']) {
    const r = await call('GET', `/documents/libraries/${id}`);
    if (!r.ok) { console.log(`SNAPSHOT ${id} failed: ${r.status} ${r.msg}`); process.exit(1); }
    writeFileSync(`out/snapshot/${id}.json`, JSON.stringify(r.j, null, 2));
    const f = r.j.fields || {};
    console.log(`SNAPSHOT ${id} updateTime=${r.j.updateTime} fields=${Object.keys(f).sort().join(',')} embedField=${f.embedField?.stringValue ?? '-'} embedModel=${f.embedModel?.stringValue ?? '-'}`);
  }
  process.exit(0);
}

if (MODE !== 'drop') { console.log(`unknown MODE ${MODE}`); process.exit(1); }
const ids = gunzipSync(readFileSync(process.env.IDS || 'out/library/passages.jsonl.gz')).toString('utf8')
  .split('\n').filter(Boolean).map((l) => docId(JSON.parse(l).id));
const slice = ids.slice(START, START + CAP);
console.log(`DROP plan: ${ids.length} passages in the bundle; this run ${START}..${START + slice.length - 1} (${slice.length} writes)`);

let written = 0;
for (let i = 0; i < slice.length; i += BATCH) {
  const chunk = slice.slice(i, i + BATCH);
  const r = await call('POST', '/documents:commit', {
    writes: chunk.map((id) => ({
      update: { name: `${ROOT}/passages/${id}`, fields: {} },
      updateMask: { fieldPaths: [FIELD] },
      currentDocument: { exists: true },
    })),
  });
  if (!r.ok) { console.log(`commit failed at ${START + i}: ${r.status} ${r.msg}`); process.exitCode = 1; break; }
  written += chunk.length;
  if (i === 0) {
    // Read one document back: the text, the paper and the Gemma vector must still be
    // there, and only the Gemini field gone. Otherwise stop after one batch.
    const g = await call('POST', '/documents:batchGet', { documents: [`${ROOT}/passages/${chunk[0]}`], mask: { fieldPaths: ['pid', 'paperId', 'text', 'embedModel', FIELD] } });
    const f = (Array.isArray(g.j) ? g.j : []).find((x) => x.found)?.found?.fields || {};
    const ok = Boolean(f.pid && f.paperId && f.text && f.embedModel?.stringValue === 'embeddinggemma-300m' && !f[FIELD]);
    console.log(`GUARD ${JSON.stringify({ doc: chunk[0], pid: !!f.pid, paperId: !!f.paperId, text: !!f.text, embedModel: f.embedModel?.stringValue || null, geminiGone: !f[FIELD], ok })}`);
    if (!ok) { console.log('stopping: the first batch did not leave the document as expected'); process.exitCode = 1; break; }
  }
}
const next = START + written;
console.log(`DROP done ${JSON.stringify({ written, next, of: ids.length, finished: next >= ids.length })}`);
