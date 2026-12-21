// Bring the papers v1 never had into the collection the app searches.
//
// The two libraries are not nested: 362 papers (8,742 passages) exist in v2 and not
// in v1, and 2,583 the other way. This writes only the 362 and their passages, so no
// existing document moves and no passage id changes: the vectors already computed are
// keyed by passage id, and a rebuild that renumbered them would orphan every one.
//
// Nothing is embedded here. A new passage arrives with no vector; the Gemma embed of
// the union fills it. Until then it is reachable by keyword only, which is the same
// state 204 passages in the collection are already in.
//
//   V1_DIR=out/v1 V2_DIR=out/v2 node scripts/library/union-merge.mjs          (dry run)
//   V1_DIR=out/v1 V2_DIR=out/v2 WRITE=1 node scripts/library/union-merge.mjs  (writes)
import { readFileSync, existsSync, createWriteStream, mkdirSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync, createGzip } from 'node:zlib';
import { finished } from 'node:stream/promises';
import { buildIndex, serialize } from '../../agent-functions/core/bm25.js';
import { call } from './gcp.mjs';

const V1 = process.env.V1_DIR || 'out/v1';
const V2 = process.env.V2_DIR || 'out/v2';
const OUT = process.env.OUT || 'out/library';
const LIBRARY = process.env.LIBRARY_ID || 'child-core-v1';
const COLL = 'passages';
const PCOLL = 'papers';
const WRITE = process.env.WRITE === '1';
const BATCH = 200;

const readBundle = (dir) => ({
  papers: JSON.parse(readFileSync(`${dir}/papers.json`, 'utf8')).papers,
  rows: gunzipSync(readFileSync(`${dir}/passages.jsonl.gz`)).toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)),
});

const v1 = readBundle(V1);
const v2 = readBundle(V2);
const have = new Set(v1.papers.map((p) => p.id));
const fresh = v2.papers.filter((p) => !have.has(p.id));

// No paper may arrive twice under two identifiers: the same study shown twice in a
// person's results is the failure this check exists for.
const norm = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const byDoi = new Map(v1.papers.filter((p) => p.doi).map((p) => [String(p.doi).toLowerCase(), p.id]));
const byPmid = new Map(v1.papers.filter((p) => p.pmid).map((p) => [String(p.pmid), p.id]));
const byTitle = new Map(v1.papers.map((p) => [norm(p.title), p.id]));
const dupes = [];
for (const p of fresh) {
  if (p.doi && byDoi.has(String(p.doi).toLowerCase())) dupes.push([p.id, 'doi', byDoi.get(String(p.doi).toLowerCase())]);
  if (p.pmid && byPmid.has(String(p.pmid))) dupes.push([p.id, 'pmid', byPmid.get(String(p.pmid))]);
  if (byTitle.has(norm(p.title))) dupes.push([p.id, 'title', byTitle.get(norm(p.title))]);
}
console.log(`v1: ${v1.papers.length} papers, ${v1.rows.length} passages`);
console.log(`v2: ${v2.papers.length} papers, ${v2.rows.length} passages`);
console.log(`fresh papers: ${fresh.length}; duplicate hits: ${dupes.length}`);
for (const d of dupes.slice(0, 20)) console.log(`  DUPLICATE ${d[0]} matches ${d[2]} by ${d[1]}`);
if (dupes.length) { console.log('STOP: a paper would arrive twice under two identifiers.'); process.exit(1); }

const freshIds = new Set(fresh.map((p) => p.id));
const newRows = v2.rows.filter((r) => freshIds.has(r.paperId));
const covered = new Set(newRows.map((r) => r.paperId));
console.log(`fresh passages: ${newRows.length} over ${covered.size} of ${fresh.length} papers`);
if (covered.size !== fresh.length) { console.log('STOP: some fresh papers have no passages.'); process.exit(1); }

// The bundle the app will carry: the union, with the keyword index over all of it.
const allRows = [...v1.rows, ...newRows];
const papersOut = [...v1.papers, ...fresh];
const bundle = { corpusVersion: LIBRARY, library: LIBRARY, built: new Date().toISOString(), papers: papersOut };
mkdirSync(OUT, { recursive: true });
const gz = createGzip();
const out = createWriteStream(`${OUT}/passages.jsonl.gz`);
gz.pipe(out);
for (const r of allRows) gz.write(`${JSON.stringify(r)}\n`);
gz.end();
await finished(out);
writeFileSync(`${OUT}/papers.json`, JSON.stringify(bundle));
writeFileSync(`${OUT}/bm25.json.gz`, gzipSync(serialize(buildIndex(allRows.map((r) => ({ id: r.id, section: r.section, text: r.text }))))));
console.log(`union bundle: ${papersOut.length} papers, ${allRows.length} passages`);

if (!WRITE) { console.log('dry run: nothing written to Firestore. Set WRITE=1 to write.'); process.exit(0); }

// 1. the paper documents, with the status they arrived with (unchecked, kept)
const paperWrites = fresh.map((p) => ({ path: `${PCOLL}/${p.id}`, data: { ...p, library: LIBRARY } }));
// 2. the passages, no vector: the union embed fills it
const rowWrites = newRows.map((r) => ({ path: `${COLL}/${String(r.id).replace(/[#/]/g, '_')}`, data: { pid: r.id, paperId: r.paperId, library: LIBRARY, topic: r.topic, section: r.section, sectionType: r.sectionType, text: r.text, words: r.words, licence: r.licence, servable: r.servable !== false, translate: r.translate } }));

const toFs = (v) => {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toFs) } };
  if (typeof v === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toFs(x)])) } };
  return { stringValue: String(v) };
};
const commit = async (chunk) => call('POST', '/documents:commit', { writes: chunk.map((w) => ({ update: { name: `projects/${process.env.FIREBASE_PROJECT || 'easy-medical-research'}/databases/(default)/documents/${w.path}`, fields: Object.fromEntries(Object.entries(w.data).filter(([, v]) => v !== undefined).map(([k, v]) => [k, toFs(v)])) } })) });

for (const [label, writes] of [['papers', paperWrites], ['passages', rowWrites]]) {
  let n = 0;
  for (let i = 0; i < writes.length; i += BATCH) {
    const chunk = writes.slice(i, i + BATCH);
    const r = await commit(chunk, { mask: 'all' });
    if (!r.ok) { console.log(`${label}: commit failed at ${i}: ${r.status} ${r.msg}`); process.exit(1); }
    n += chunk.length;
    if (n % 2000 < BATCH) console.log(`${label}: ${n}/${writes.length}`);
  }
  console.log(`${label}: wrote ${n}`);
}

// 3. the library document describes the library that is actually there
const before = await call('GET', `/documents/libraries/${LIBRARY}`);
const bf = (before.ok && before.j.fields) || {};
const patch = await call('PATCH', `/documents/libraries/${LIBRARY}?updateMask.fieldPaths=papers&updateMask.fieldPaths=passages&updateMask.fieldPaths=loaded&updateMask.fieldPaths=total&updateMask.fieldPaths=complete&updateMask.fieldPaths=mergedAt`, {
  fields: {
    papers: { integerValue: String(papersOut.length) },
    passages: { integerValue: String(allRows.length) },
    loaded: { integerValue: String(allRows.length) },
    total: { integerValue: String(allRows.length) },
    complete: { booleanValue: true },
    mergedAt: { timestampValue: new Date().toISOString() },
  },
});
console.log(`libraries/${LIBRARY}: papers ${bf.papers?.integerValue} -> ${papersOut.length}, passages ${bf.passages?.integerValue} -> ${allRows.length}, patch ${patch.ok ? 'ok' : `${patch.status} ${patch.msg}`}`);
console.log(JSON.stringify({ papers: papersOut.length, passages: allRows.length, addedPapers: fresh.length, addedPassages: newRows.length }));
