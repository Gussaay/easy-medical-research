// Count the EmbeddingGemma vectors in a library, and move the pointer only when the
// count is exactly the corpus size. No checkpoint, no writing: this is the check and
// the one commit, and nothing else.
//
// One walk, three counters. Total documents, documents carrying embedModel, and
// documents carrying the embeddedGemma flag are three tallies over the same rows, so
// the pass reads each document once rather than once per question.
//
//   LIBRARY_ID=child-core-v1 COLLECTION=passages FIREBASE_SA=... node scripts/library/flip-gemma.mjs
//   ... --flip   moves libraries/{library}.embedField to embeddingGemma when, and only when,
//                the count of documents whose embedModel is embeddinggemma-300m equals EXPECTED.
import { call, commit } from './gcp.mjs';
import { recordBatch } from './v2/ledger.mjs';

const LIBRARY = process.env.LIBRARY_ID || 'child-core-v1';
const COLL = process.env.COLLECTION || 'passages';
const MODEL = 'embeddinggemma-300m';
const DIMS = 768;
const EXPECTED = Number(process.env.EXPECTED || 84827);
const PAGE = Number(process.env.PAGE || 300);
const FLIP = process.argv.includes('--flip');

// One pass over the collection, three counters. Offset paging, because it is the paging
// shape this endpoint accepts: a startAt cursor on a referenceValue is refused with a 400.
async function tally(collection) {
  let total = 0;
  let carryingModel = 0;
  let embeddedGemmaFlag = 0;
  let pages = 0;
  for (let offset = 0; ; offset += PAGE) {
    const q = {
      from: [{ collectionId: collection }],
      select: { fields: [{ fieldPath: '__name__' }, { fieldPath: 'embedModel' }, { fieldPath: 'embeddedGemma' }] },
      limit: PAGE,
      offset,
    };
    let r = await call('POST', '/documents:runQuery', { structuredQuery: q });
    for (let attempt = 1; !r.ok && attempt <= 2; attempt += 1) {
      await new Promise((res) => setTimeout(res, 400 * attempt));
      r = await call('POST', '/documents:runQuery', { structuredQuery: q });
    }
    if (!r.ok) return { error: `${r.status} ${r.msg}`, total, carryingModel, embeddedGemmaFlag, pages };
    const rows = (Array.isArray(r.j) ? r.j : []).filter((x) => x.document);
    if (!rows.length) break;
    pages += 1;
    for (const { document: d } of rows) {
      total += 1;
      const f = d.fields || {};
      if (f.embedModel?.stringValue === MODEL) carryingModel += 1;
      if (f.embeddedGemma?.booleanValue === true) embeddedGemmaFlag += 1;
    }
    if (pages % 50 === 0) console.log(`PAGE ${JSON.stringify({ pages, offset, total, carryingModel })}`);
    if (rows.length < PAGE) break;
  }
  return { total, carryingModel, embeddedGemmaFlag, pages };
}

const t = await tally(COLL);
if (t.error) {
  console.log(`COUNT FAILED ${JSON.stringify({ library: LIBRARY, collection: COLL, why: t.error, countedSoFar: t.total, pages: t.pages })}`);
  process.exit(1);
}
// The numbers come first and whatever they are: a refusal must be diagnosable from the
// log alone, without a second run.
console.log(`COUNT ${JSON.stringify({ library: LIBRARY, collection: COLL, expected: EXPECTED, passages: t.total, carryingModel: t.carryingModel, embeddedGemmaFlag: t.embeddedGemmaFlag, pages: t.pages })}`);

if (!FLIP) { console.log('no --flip: count only'); process.exit(0); }

if (t.carryingModel !== EXPECTED || t.total !== EXPECTED) {
  console.log(`refusing to flip: ${t.carryingModel} of ${t.total} passages in ${COLL} carry ${MODEL}; expected ${EXPECTED} of ${EXPECTED}`);
  process.exit(1);
}
// The mask names the four fields this write sets, and nothing else. A whole-document
// write here would delete every field the library document already carries - the counts,
// the topics, the load record - and Firestore would answer 200 while it did it. That is
// exactly what happened on 21 Dec: the flip replaced the document with these four fields
// and the other twelve went.
const r = await commit([{
  path: `libraries/${LIBRARY}`,
  data: { embedField: 'embeddingGemma', embedModel: MODEL, embedDims: DIMS, embedFlippedAt: new Date() },
}], { mask: ['embedField', 'embedModel', 'embedDims', 'embedFlippedAt'] });
if (!r.ok) { console.log(`flip failed: ${r.status} ${r.msg}`); process.exit(1); }
try {
  recordBatch({
    phase: 'flip', model: 'firestore', units: 1, unit: 'pointer', cap: 1, capUnit: 'pointer', stopReason: 'complete', library: LIBRARY,
    note: `libraries/${LIBRARY}.embedField = embeddingGemma, embedModel ${MODEL}, ${t.carryingModel} of ${t.total} passages carry it`,
  });
} catch (e) { console.log(`ledger note failed (not fatal): ${e.message}`); }
console.log(`FLIP ${JSON.stringify({ flipped: true, library: LIBRARY, embedField: 'embeddingGemma', embedModel: MODEL, embedDims: DIMS, counted: t.carryingModel, passages: t.total })}`);
