// Two corrections in one place, then a read-back of both documents.
//
// 1. libraries/child-core-v2: my repair wrote `loaded` and `embedFieldAt` as null rather
//    than removing them, because a masked write of a null value stores null. They were
//    not on the document before, so they are removed here by naming them in the mask with
//    no field in the write.
// 2. libraries/child-core-v1: the fields the pointer flip deleted are put back. The
//    pre-flip document was captured verbatim by diag run 50673246645 (job 156361891804)
//    at 2026-12-20 20:02Z: papers 3235, total 79070, library child-core-v1, embedded
//    75835, passages 75835, complete true, topics [pneumonia-ari, nutrition-growth,
//    imnci], at 2026-12-13T21:45:57.977Z, embedModel gemini-embedding-001, embedFieldAt
//    2026-12-20T19:46:44.076Z, embedField embedding, loaded 79070.
//
// Restored values and their sources:
//   library, at      exactly as recorded
//   topics           the loader's own constant, scripts/library/topic.mjs
//   papers           counted now from the `papers` collection
//   passages, embedded, loaded   84,827, the exact count the flip proved (run 50747176623)
//   complete         true: the corpus is fully written and restored
//   embedFieldAt     the flip time, from the document's own embedFlippedAt
// `total` is NOT written: parts-chain.mjs:43 reads it with `embedded` to decide
// `complete`, so it means "how many passages the load set out to write" - a number only
// the load run owns. `complete` is written directly, so nothing needs it.
import { call, commit, fromFs } from './gcp.mjs';
import { TOPICS } from './topic.mjs';

const V1 = 'child-core-v1';
const V2 = 'child-core-v2';
const PASSAGES = 84827;
const LOADED_AT = new Date('2026-12-13T21:45:57.977Z');
const PAGE = 300;
const show = (label, f) => console.log(`${label} ${JSON.stringify(Object.fromEntries(Object.entries(f || {}).map(([k, v]) => [k, fromFs(v)])))}`);
const read = async (lib) => (await call('GET', `/documents/libraries/${lib}`)).j?.fields || {};

async function count(collection) {
  let total = 0;
  for (let offset = 0; ; offset += PAGE) {
    const r = await call('POST', '/documents:runQuery', {
      structuredQuery: { from: [{ collectionId: collection }], select: { fields: [{ fieldPath: '__name__' }] }, limit: PAGE, offset },
    });
    if (!r.ok) throw new Error(`count ${collection}: ${r.status} ${r.msg}`);
    const rows = (Array.isArray(r.j) ? r.j : []).filter((x) => x.document);
    total += rows.length;
    if (rows.length < PAGE) break;
  }
  return total;
}

// 1. child-core-v2: drop the two null fields.
show('V2 BEFORE', await read(V2));
const d2 = await commit([{ path: `libraries/${V2}`, data: {} }], { mask: ['loaded', 'embedFieldAt'] });
if (!d2.ok) { console.log(`V2 DELETE FAILED ${d2.status} ${d2.msg}`); process.exit(1); }
const v2 = await read(V2);
show('V2 AFTER', v2);
const v2want = { papers: 1067, passages: 26781, embedded: 8550, complete: false, at: '2026-12-20T19:38:33.443Z', library: 'child-core-v2', collection: 'passages-v2', papersCollection: 'papers-v2', licenceMode: 'all', workers: 5, corpusWritten: true };
const v2bad = Object.entries(v2want).filter(([k, v]) => String(fromFs(v2[k])) !== String(v));
const v2extra = ['loaded', 'embedFieldAt'].filter((k) => k in v2);
console.log(`V2 CHECK wrong=${JSON.stringify(v2bad)} extra=${JSON.stringify(v2extra)}`);

// 2. child-core-v1: put back what the flip deleted.
const before = await read(V1);
show('V1 BEFORE', before);
const papers = await count('papers');
const flipped = fromFs(before.embedFlippedAt || null);
const data = {
  library: V1, papers, passages: PASSAGES, embedded: PASSAGES, loaded: PASSAGES,
  complete: true, topics: TOPICS, at: LOADED_AT,
  embedFieldAt: flipped ? new Date(flipped) : new Date(),
};
const mask = Object.keys(data);
console.log(`V1 WRITING ${JSON.stringify(mask)} papers=${papers}`);
const w = await commit([{ path: `libraries/${V1}`, data }], { mask });
if (!w.ok) { console.log(`V1 RESTORE FAILED ${w.status} ${w.msg}`); process.exit(1); }
const v1 = await read(V1);
show('V1 AFTER', v1);
const kept = ['embedField', 'embedModel', 'embedDims', 'embedFlippedAt'];
const lost = kept.filter((k) => !(k in v1));
const missing = mask.filter((k) => !(k in v1));
const wrong = Object.entries({ library: V1, papers, passages: PASSAGES, embedded: PASSAGES, loaded: PASSAGES, complete: true }).filter(([k, v]) => String(fromFs(v1[k])) !== String(v));
console.log(`V1 CHECK lostPointer=${JSON.stringify(lost)} missing=${JSON.stringify(missing)} wrong=${JSON.stringify(wrong)}`);
const ok = !lost.length && !missing.length && !wrong.length && !v2bad.length && !v2extra.length;
console.log(ok ? 'BOTH DOCUMENTS VERIFIED' : 'VERIFY FAILED');
process.exit(ok ? 0 : 1);
