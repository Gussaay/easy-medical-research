// Phase 1 (owner, 24 Dec 2026: "Start phase 1"): put the bulk harvest's shards together
// into one part, so merge-add can add it to the live library in a single pass (one status
// check, one keyword index). Shards split the list by PMC number, so they should not
// overlap; a paper that turns up twice anyway (same id or DOI) is kept once. No network.
//
//   PARTS_DIR=out/parts OUT=out/combined node scripts/library/phase1-combine.mjs
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync, createWriteStream } from 'node:fs';
import { gunzipSync, createGzip } from 'node:zlib';
import { finished } from 'node:stream/promises';
import { join } from 'node:path';
import { parseJsonl } from '../../agent-functions/core/jsonl.js';

const PARTS = process.env.PARTS_DIR || 'out/parts';
const OUT = process.env.OUT || 'out/combined';
mkdirSync(OUT, { recursive: true });
const dirs = readdirSync(PARTS).map((d) => join(PARTS, d)).filter((d) => existsSync(join(d, 'papers.json'))).sort();
if (!dirs.length) { console.log(`no parts under ${PARTS}`); process.exit(1); }

const ids = new Set();
const dois = new Set();
const papers = [];
const reports = [];
let dup = 0;
let rowsOut = 0;
const gz = createGzip();
const file = createWriteStream(join(OUT, 'passages.jsonl.gz'));
gz.pipe(file);
for (const d of dirs) {
  const ps = JSON.parse(readFileSync(join(d, 'papers.json'), 'utf8')).papers || [];
  const keep = new Set();
  for (const p of ps) {
    if (ids.has(p.id) || (p.doi && dois.has(p.doi))) { dup += 1; continue; }
    ids.add(p.id);
    if (p.doi) dois.add(p.doi);
    keep.add(p.id);
    papers.push(p);
  }
  let n = 0;
  if (existsSync(join(d, 'passages.jsonl.gz'))) {
    for (const r of parseJsonl(gunzipSync(readFileSync(join(d, 'passages.jsonl.gz'))))) {
      if (!keep.has(r.paperId)) continue;
      n += 1;
      if (!gz.write(`${JSON.stringify(r)}\n`)) await new Promise((ok) => gz.once('drain', ok));
    }
  }
  rowsOut += n;
  const rep = existsSync(join(d, 'report.json')) ? JSON.parse(readFileSync(join(d, 'report.json'), 'utf8')) : {};
  reports.push({ part: d, papers: keep.size, passages: n, shard: rep.shard, stoppedBy: rep.stoppedBy || null, counts: rep.counts || {} });
  console.log(`${d}: ${keep.size} papers, ${n} passages${rep.stoppedBy ? `, stopped by ${rep.stoppedBy}` : ''}`);
}
gz.end();
await finished(file);
writeFileSync(join(OUT, 'papers.json'), JSON.stringify({ library: 'child-core-v1', built: new Date().toISOString(), papers }));
const summary = {
  parts: dirs.length, papers: papers.length, passages: rowsOut, duplicatesAcrossParts: dup,
  byTopic: papers.reduce((a, p) => ({ ...a, [p.topic]: (a[p.topic] || 0) + 1 }), {}),
  licences: papers.reduce((a, p) => ({ ...a, [p.licence]: (a[p.licence] || 0) + 1 }), {}),
  stoppedParts: reports.filter((r) => r.stoppedBy).length,
};
writeFileSync(join(OUT, 'report.json'), JSON.stringify({ ...summary, reports }, null, 1));
console.log(`COMBINED ${JSON.stringify(summary)}`);
