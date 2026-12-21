// Library v2: the library reaches Firestore batch by batch, not at the end of a run.
//
// Two things are written, and both are idempotent:
//
//  1. the corpus: every paper and every passage the merge produced, with no vector
//     and `embedded: false`. Written once, on the first run that sees them. This is
//     what makes the collection the record of the library rather than a copy of the
//     part of it that happens to be embedded: a rebuild from live state recovers the
//     whole corpus, not just the vectors (owner, 20 Dec 2026: embed as soon as the
//     harvest produces something, and upload as soon as the embed produces
//     something).
//  2. the vectors: for every passage the checkpoints hold, a write that carries the
//     embedding and sets `embedded: true`.
//
// The licence decision is made here, at write time, and travels with the document:
// a partial library must never serve a source whose licence was not cleared when it
// was written, and a later change to a source's licence has to be reconcilable by
// re-writing the document rather than by discovering the change at read time. Every
// document carries the licence code, the servable verdict, the mode in force and
// when it was written.
//
// Idempotent by construction: a document id is the passage id, and every batch asks
// Firestore what is already there before writing. A repeated run writes nothing
// twice; a run that died mid-batch is repaired by the next one.
//
//   OUT=out/library FIREBASE_SA=... COLLECTION=passages-v2 node scripts/library/load-batch.mjs
import { readFileSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { call, commit, docId, fsValue, PROJECT } from './gcp.mjs';
import { LIBRARY, TOPICS } from './topic.mjs';
import { recordBatch } from './v2/ledger.mjs';
import { verifyKept, guardLine } from './v2/writelock.mjs';

const OUT = process.env.OUT || 'out/library';
const LICENCE_MODE = process.env.LIBRARY_LICENCE_MODE || 'all';
const COLL = process.env.COLLECTION || 'passages-v2';
const PCOLL = process.env.PAPERS_COLLECTION || 'papers-v2';
const DIMS = 768;
const BATCH = 200; // writes in one commit; Firestore allows 500
const CHECK = 300; // document names in one batchGet
const MAX = Number(process.env.MAX_WRITES || 80000); // a stop for a bug, not a budget
const log = (...a) => console.log(...a);

const papers = new Map(JSON.parse(readFileSync(`${OUT}/papers.json`, 'utf8')).papers.map((p) => [p.id, p]));
const rows = gunzipSync(readFileSync(`${OUT}/passages.jsonl.gz`)).toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const idsPath = `${OUT}/embeddings.ids.json`;
const ids = existsSync(idsPath) ? JSON.parse(readFileSync(idsPath, 'utf8')) : [];
const vecs = existsSync(`${OUT}/embeddings.f32`) ? new Float32Array(readFileSync(`${OUT}/embeddings.f32`).buffer.slice(0)) : new Float32Array(0);
const at = new Map(ids.map((id, i) => [id, i]));
const workers = existsSync(`${OUT}/progress.json`) ? Number(JSON.parse(readFileSync(`${OUT}/progress.json`, 'utf8')).workers?.length || 0) : 0;

/**
 * Which of these document paths already exist, and which of them already carry a
 * vector. The mask matters: a batchGet without one returns whole documents, and
 * whole documents here are a passage's text and a 768-number vector, so asking
 * about 27,000 passages would drag the library over the wire to answer a yes or no.
 */
async function existing(paths, mask = ['library']) {
  const have = new Set();
  for (let i = 0; i < paths.length; i += CHECK) {
    const part = paths.slice(i, i + CHECK);
    const names = part.map((p) => `projects/${PROJECT}/databases/(default)/documents/${p}`);
    const r = await call('POST', '/documents:batchGet', { documents: names, mask: { fieldPaths: mask } });
    if (!r.ok) throw new Error(`batchGet ${r.status} ${r.msg}`);
    for (const row of Array.isArray(r.j) ? r.j : []) {
      if (!row.found?.name) continue;
      const path = row.found.name.split('/documents/')[1];
      if (mask.includes('embedded')) {
        const f = row.found.fields || {};
        if (f.embedded?.booleanValue === true) have.add(path);
      } else have.add(path);
    }
  }
  return have;
}

async function writeAll(docs, unit) {
  let written = 0;
  let guarded = false;
  for (let i = 0; i < docs.length; i += BATCH) {
    if (written >= MAX) { log(`stop at MAX_WRITES ${MAX}`); break; }
    const chunk = docs.slice(i, i + BATCH);
    const r = await commit(chunk, { mask: 'all' });
    if (!r.ok) { log(`commit failed at ${i}: ${r.status} ${r.msg}`); process.exitCode = 1; break; }
    written += chunk.length;
    // One document read back after the first batch: the check that would have caught the
    // maskless write on 21 Dec, when every run was green and the text was gone.
    if (!guarded) {
      const g = await verifyKept(chunk[0].path, ['pid', 'paperId', 'text', 'servable'], call);
      console.log(guardLine(g));
      if (!g.ok) { console.log('stopping: the write lost fields, so the rest of the corpus would too'); process.exitCode = 1; break; }
      guarded = true;
    }
    recordBatch({ phase: 'loadbatch', model: 'firestore', units: chunk.length, unit, cap: MAX, capUnit: 'writes', stopReason: '', library: LIBRARY });
    if (written % 2000 < BATCH) log(`wrote ${written}/${docs.length} ${unit}`);
  }
  return written;
}

// The vector indexes, once. Writing needs none of them; a query needs all of them.
const VECTOR = { fieldPath: 'embedding', vectorConfig: { dimension: DIMS, flat: {} } };
const IX = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/collectionGroups/${COLL}/indexes`;
for (const fields of [
  [VECTOR],
  [{ fieldPath: 'topic', order: 'ASCENDING' }, VECTOR],
  [{ fieldPath: 'servable', order: 'ASCENDING' }, VECTOR],
  [{ fieldPath: 'topic', order: 'ASCENDING' }, { fieldPath: 'servable', order: 'ASCENDING' }, VECTOR],
]) {
  const r = await call('POST', IX, { queryScope: 'COLLECTION', fields });
  log(`vector index ${fields.map((f) => f.fieldPath).join('+')}: ${r.ok ? 'creating' : r.status === 409 ? 'already there' : `${r.status} ${r.msg}`}`);
}

const libDoc = await call('GET', `/documents/libraries/${LIBRARY}`);
const lib = libDoc.ok ? Object.fromEntries(Object.entries(libDoc.j.fields || {}).map(([k, v]) => [k, v.stringValue ?? v.integerValue ?? v.booleanValue ?? v.timestampValue])) : {};
const corpusWritten = String(lib.corpusWritten) === 'true' || lib.corpusWritten === true;

// 1. The corpus: every paper, every passage, no vectors.
let corpusWrites = 0;
if (!corpusWritten) {
  const paperPaths = [...papers.keys()].map((p) => `${PCOLL}/${p}`);
  const havePapers = await existing(paperPaths);
  const paperDocs = [...papers.entries()].filter(([p]) => !havePapers.has(`${PCOLL}/${p}`)).map(([p, rec]) => ({
    path: `${PCOLL}/${p}`,
    data: { ...rec, library: LIBRARY, collection: COLL, servable: rec.servable !== false, licenceMode: LICENCE_MODE, writtenAt: new Date() },
  }));
  corpusWrites += await writeAll(paperDocs, 'papers');
  const passagePaths = rows.map((r) => `${COLL}/${docId(r.id)}`);
  const havePassages = await existing(passagePaths);
  const passageDocs = rows.map((r, i) => ({ r, i })).filter(({ r }) => !havePassages.has(`${COLL}/${docId(r.id)}`)).map(({ r, i }) => ({
    path: `${COLL}/${docId(r.id)}`,
    data: {
      pid: r.id, paperId: r.paperId, library: LIBRARY, seq: i, topic: r.topic, section: r.section, sectionType: r.sectionType,
      text: r.text, words: r.words, licence: r.licence, servable: r.servable !== false, translate: r.translate !== false,
      licenceMode: LICENCE_MODE, writtenAt: new Date(), embedded: false,
    },
  }));
  corpusWrites += await writeAll(passageDocs, 'passages');
  log(`corpus: ${paperDocs.length} papers and ${passageDocs.length} passages were missing.`);
}

// 2. The vectors, for every passage the checkpoints hold.
const embeddedRows = ids.map((id) => rows.findIndex((r) => r.id === id)).filter((i) => i >= 0);
const embeddedPaths = embeddedRows.map((i) => `${COLL}/${docId(rows[i].id)}`);
// A document that exists may still have no vector: the corpus write creates it with
// embedded: false. So the vector write is decided by the field, not by existence,
// and only the passages that do not have it yet are written.
const already = embeddedPaths.length ? await existing(embeddedPaths, ['embedded']) : new Set();
let vectorWrites = 0;
const vectorDocs = [];
for (const i of embeddedRows) {
  if (already.has(`${COLL}/${docId(rows[i].id)}`)) continue;
  const r = rows[i];
  const k = at.get(r.id);
  vectorDocs.push({
    path: `${COLL}/${docId(r.id)}`,
    data: {
      pid: r.id, paperId: r.paperId, library: LIBRARY, seq: i, topic: r.topic, section: r.section, sectionType: r.sectionType,
      text: r.text, words: r.words, licence: r.licence, servable: r.servable !== false, translate: r.translate !== false,
      licenceMode: LICENCE_MODE, writtenAt: new Date(), embedded: true,
      embedding: vecs.subarray(k * DIMS, (k + 1) * DIMS),
    },
  });
}
vectorWrites = await writeAll(vectorDocs, 'vectors');

// 3. What Firestore actually holds, counted there rather than inferred from what we
//    meant to write. A count aggregation needs no document reads and no index beyond
//    the single-field one Firestore keeps by default, and the numbers go into the
//    ledger line so they survive the job.
async function countWhere(collection, field, value) {
  // A count has two ways to be wrong: the request, and the reading of the answer.
  // The aggregation is documents:runAggregationQuery with a
  // structuredAggregationQuery wrapper; `aggregateFields` comes back as an array of
  // field objects on the REST API, and reading it as a plain object yields nothing.
  // If the aggregation cannot answer, the fallback pages the collection selecting
  // only __name__ and counts the rows: slower, but it depends on nothing but the
  // plain query API that we know answers 200. Whichever path produced the number is
  // recorded with it, and so is the raw status and body when neither works.
  const base = { from: [{ collectionId: collection }] };
  if (field) base.where = { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: fsValue(value) } };

  const agg = await call('POST', '/documents:runAggregationQuery', {
    structuredAggregationQuery: { structuredQuery: base, aggregations: [{ count: {} }] },
  });
  let aggWhy = '';
  if (agg.ok) {
    const row = (Array.isArray(agg.j) ? agg.j : [])[0] || {};
    const af = row?.result?.aggregateFields;
    const c = Array.isArray(af) ? (af[0]?.count ?? af[0]) : (af?.count ?? af);
    const n = Number(c?.integerValue ?? c?.doubleValue ?? NaN);
    if (Number.isFinite(n)) return { n, path: 'aggregation', status: agg.status };
    aggWhy = `aggregation answered ${agg.status} but carried no count: ${JSON.stringify(agg.j).slice(0, 160)}`;
  } else {
    aggWhy = `aggregation answered ${agg.status}: ${JSON.stringify(agg.j).slice(0, 160)}`;
  }
  log(`count on ${collection}${field ? ` where ${field}=${value}` : ''}: ${aggWhy}; falling back to paged names.`);

  let total = 0, offset = 0, pages = 0, lastStatus = 0;
  const PAGE = 300;
  for (;;) {
    const r = await call('POST', '/documents:runQuery', {
      structuredQuery: { ...base, select: { fields: [{ fieldPath: '__name__' }] }, limit: PAGE, offset },
    });
    lastStatus = r.status;
    if (!r.ok) return { n: null, path: 'paged', status: r.status, why: aggWhy, msg: (r.msg || '').slice(0, 200) };
    const docs = (Array.isArray(r.j) ? r.j : []).filter((x) => x.document);
    total += docs.length;
    pages += 1;
    if (docs.length < PAGE || pages >= 300) break;
    offset += PAGE;
  }
  return { n: total, path: 'paged', status: lastStatus, pages, why: aggWhy };
}
const held = {
  passages: await countWhere(COLL),
  embedded: await countWhere(COLL, 'embedded', true),
  papers: await countWhere(PCOLL),
};
const num = (x) => (x && Number.isFinite(x.n) ? x.n : null);
log(`Firestore holds ${num(held.passages)} passages (${num(held.embedded)} with a vector) and ${num(held.papers)} papers in ${COLL} / ${PCOLL}`
  + ` [paths: ${held.passages.path}, ${held.embedded.path}, ${held.papers.path}]`);

// 4. The library's own record.
const complete = ids.length >= rows.length;
await commit([{
  path: `libraries/${LIBRARY}`,
  data: {
    library: LIBRARY, collection: COLL, papersCollection: PCOLL, topics: TOPICS,
    papers: papers.size, passages: rows.length, embedded: ids.length, complete,
    corpusWritten: true, workers: workers || 0, licenceMode: LICENCE_MODE, at: new Date(),
  },
}], { mask: 'all' });
const stopReason = corpusWrites + vectorWrites >= MAX ? `cap reached: MAX_WRITES ${MAX}` : '';
recordBatch({
  phase: 'loadbatch', model: 'firestore', units: 0, unit: 'writes', cap: MAX, capUnit: 'writes',
  stopReason: stopReason || 'complete', library: LIBRARY,
  note: `read back from ${COLL}: ${num(held.passages)} passages (${held.passages.path}${held.passages.pages ? `, ${held.passages.pages} pages` : ''}), `
    + `${num(held.embedded)} of them with a vector (${held.embedded.path}); ${PCOLL}: ${num(held.papers)} papers (${held.papers.path})`
    + (held.passages.n === null || held.papers.n === null ? ` | why: ${(held.passages.why || held.papers.why || '').slice(0, 220)}` : ''),
});
log(JSON.stringify({ papers: papers.size, passages: rows.length, embedded: ids.length, complete, corpusWrites, vectorWrites, held, stopReason: stopReason || 'complete' }));
