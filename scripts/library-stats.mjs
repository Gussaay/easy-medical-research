// Builds the library status document for Admin > Library (see src/lib/libraryStats.js).
//
// Reads the deployed library bundle (papers.json + passages.jsonl.gz) and the local
// index manifest (localvec.json): files, no Firestore reads. With WRITE=1 and a
// service account it then reads libraries/{library} (1 read, the live record, to
// compare) and writes libraryStats/{library} (1 write). Nothing else is touched.
//
//   BUNDLE=out/library INDEX=out/localindex/localvec.json RA=ra LIBRARY_ID=child-core-v1 \
//   WRITE=1 node scripts/library-stats.mjs
import { readFileSync, existsSync, writeFileSync, createReadStream } from 'node:fs';
import { createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { summarizeLibrary } from '../src/lib/libraryStats.js';

const BUNDLE = process.env.BUNDLE || 'out/library';
const INDEX = process.env.INDEX || 'out/localindex/localvec.json';
const RA = process.env.RA || '.'; // a checkout of the research-agent branch, for the library's own topic and evidence rules
const LIBRARY = process.env.LIBRARY_ID || 'child-core-v1';
const WRITE = process.env.WRITE === '1';

const lib = JSON.parse(readFileSync(`${BUNDLE}/papers.json`, 'utf8'));
const papers = lib.papers || [];
// Streamed line by line, keeping only what the counts need: at phase 1 size (1.1M
// passages) the unzipped file is far past V8's ~512 MB string limit, and the text
// alone would not fit in memory either.
const passages = [];
const lines = createInterface({ input: createReadStream(`${BUNDLE}/passages.jsonl.gz`).pipe(createGunzip()), crlfDelay: Infinity });
for await (const line of lines) {
  if (!line) continue;
  const r = JSON.parse(line);
  passages.push({
    paperId: r.paperId, sectionType: r.sectionType, section: r.sectionType ? undefined : r.section, servable: r.servable, topic: r.topic,
    words: Number(r.words) || String(r.text || '').split(/\s+/).filter(Boolean).length,
  });
}
const index = existsSync(INDEX) ? JSON.parse(readFileSync(INDEX, 'utf8')) : null;
console.log(`bundle: ${papers.length} papers, ${passages.length} passages; index manifest: ${index ? `${index.count} vectors` : 'none'}`);

// The same topic and evidence rules the library was loaded with, when the checkout has them.
const helpers = {};
const mod = (p) => import(pathToFileURL(resolve(RA, p)).href);
try { helpers.topicsOf = (await mod('scripts/library/v2/schema.mjs')).topicsOf; } catch (e) { console.log(`topicsOf: stored topic only (${String(e.message).slice(0, 80)})`); }
try { helpers.evidenceType = (await mod('scripts/library/v2/rank.mjs')).evidenceType; } catch (e) { console.log(`evidenceType: stored value only (${String(e.message).slice(0, 80)})`); }

let live = null;
let gcp = null;
if (WRITE) {
  if (!process.env.FIREBASE_SA) { console.log('WRITE=1 but no FIREBASE_SA: stopping, nothing written'); process.exit(1); }
  gcp = await mod('scripts/library/gcp.mjs');
  const r = await gcp.call('GET', `/documents/libraries/${LIBRARY}`); // 1 read
  if (r.ok) {
    const f = Object.fromEntries(Object.entries(r.j.fields || {}).map(([k, v]) => [k, gcp.fromFs(v)]));
    live = { papers: f.papers ?? null, passages: f.passages ?? null, embedded: f.embedded ?? null, complete: f.complete ?? null, at: f.at ?? null, licenceMode: f.licenceMode ?? null };
  } else console.log(`libraries/${LIBRARY}: ${r.status} ${r.msg}`);
}

const stats = summarizeLibrary({
  library: LIBRARY, papers, passages, helpers, index, live,
  source: { corpusVersion: lib.corpusVersion || null, bundleRun: process.env.BUNDLE_RUN || null, indexRun: process.env.INDEX_RUN || null },
});
// QUIET=1 (CI in the public repo): totals only, never the breakdowns or the file.
if (process.env.QUIET === '1') console.log(`TOTALS papers ${stats.totals.papers}, passages ${stats.totals.passages}, vectors ${stats.totals.vectors}`);
else { writeFileSync('library-stats.json', JSON.stringify(stats, null, 1)); console.log(`STATS ${JSON.stringify(stats)}`); }

if (WRITE) {
  // A whole-document write of this one stats document, on purpose: it is rebuilt each time.
  const w = await gcp.commit([{ path: `libraryStats/${LIBRARY}`, data: stats }], { mask: 'all' }); // 1 write
  console.log(w.ok ? `written libraryStats/${LIBRARY} (1 read, 1 write)` : `write failed: ${w.status} ${w.msg}`);
  if (!w.ok) process.exit(1);
} else console.log('dry run: nothing written to Firestore (0 reads, 0 writes)');
